defmodule A2NWeb.ExportCoverTest do
  @moduledoc "ZIP della serata e copertine: chi può scaricarli e cosa c'è dentro."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  # assert_reply è una macro: serve il require (lega urls e at qui sotto)
  require Phoenix.LiveViewTest
  alias A2N.{Library, Storage}

  # Un MP3 finto: un frame vuoto ripetuto (basta per i tag e per lo ZIP)
  @mp3 :binary.copy(<<0xFF, 0xFB, 0x90, 0x00>> <> :binary.copy(<<0>>, 413), 20)

  defp put_file(key, bin), do: :ok = Storage.put_binary(key, bin, "audio/mpeg")

  defp serata(user, tracks, scope \\ :shared) do
    {:ok, crate} = Library.create_crate("Sabato al Molo", %{scope: scope}, actor: user)
    for t <- tracks, do: {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: user)
    crate
  end

  test "lo ZIP della serata: brani numerati in ordine, BPM e tonalità nei tag, playlist e istruzioni",
       %{conn: conn} do
    nico = dj("Nico")
    a = track(nico, :shared, %{title: "Primo", artist: "Uno", bpm: 124, key: "8A"})
    b = track(nico, :shared, %{title: "Secondo", artist: "Due", bpm: 126, key: "9A"})
    put_file(a.file_key, @mp3)
    put_file(b.file_key, @mp3)
    crate = serata(nico, [a, b])

    conn = conn |> log_in(nico) |> get("/crate/#{crate.id}/export.zip")
    assert conn.status == 200
    assert get_resp_header(conn, "content-type") |> hd() =~ "application/zip"

    assert hd(get_resp_header(conn, "content-disposition")) =~
             A2N.Export.Zip.version(crate.name, [a, b])

    {:ok, files} = :zip.unzip(conn.resp_body, [:memory])
    names = Enum.map(files, fn {n, _} -> List.to_string(n) end)

    assert names == [
             "Sabato al Molo/01 - Uno - Primo.mp3",
             "Sabato al Molo/02 - Due - Secondo.mp3",
             "Sabato al Molo/Sabato al Molo.m3u8",
             "Sabato al Molo/Come importarla.txt"
           ]

    {_, first} = hd(files)
    assert <<"ID3", _::binary>> = first
    assert first =~ "TBPM"
    assert first =~ "TKEY"
    {_, m3u} = Enum.at(files, 2)
    assert m3u =~ "01 - Uno - Primo.mp3"
    assert m3u =~ "#EXTINF:-1,"

    # scaricare la serata conta come scaricare i brani
    assert {:ok, %{downloads_count: 1}} = Ash.get(Library.Track, a.id, actor: nico)
  end

  test "a ZIP concluso conserva download e protezioni cambiati dopo la lettura della scaletta", %{
    conn: conn
  } do
    nico = dj("Nico")
    andrea = dj("Andrea")
    t = track(nico, :shared)
    put_file(t.file_key, @mp3)
    crate = serata(nico, [t])

    conn =
      conn
      |> log_in(nico)
      |> register_before_send(fn conn ->
        # La scaletta è già stata letta ma lo ZIP è ancora da inviare.
        {:ok, downloaded} = Library.record_download(t.id, andrea)
        {:ok, _} = Library.toggle_set(downloaded, actor: andrea)
        :ok = Library.destroy_crate(crate, actor: nico)
        conn
      end)
      |> get("/crate/#{crate.id}/export.zip")

    assert conn.status == 200
    assert {:ok, _} = :zip.unzip(conn.resp_body, [:memory])

    assert %{downloads_count: 2, in_set: true, expires_at: nil} =
             Ash.get!(Library.Track, t.id, actor: nico)
  end

  test "non inizia lo ZIP né registra download se manca un file", %{conn: conn} do
    nico = dj("Nico")
    one = track(nico, :shared)
    put_file(one.file_key, @mp3)
    missing = track(nico, :shared, %{file_key: "audio/#{Ecto.UUID.generate()}.mp3"})
    crate = serata(nico, [one, missing])
    conn = conn |> log_in(nico) |> get("/crate/#{crate.id}/export.zip")
    assert response(conn, 409) =~ missing.title
    assert get_resp_header(conn, "content-disposition") == []
    assert {:ok, %{downloads_count: 0}} = Ash.get(Library.Track, one.id, actor: nico)
  end

  test "la dimensione fuori limite si rileva prima di leggere i file", %{conn: conn} do
    nico = dj("Nico")
    tracks = for _ <- 1..3, do: track(nico, :shared, %{size_bytes: 1_500_000_000})
    crate = serata(nico, tracks)
    conn = conn |> log_in(nico) |> get("/crate/#{crate.id}/export.zip")
    assert response(conn, 413) =~ "4 GiB"
    assert get_resp_header(conn, "content-disposition") == []
  end

  test "rifiuta la versione superata prima di contare un download", %{conn: conn} do
    nico = dj("Nico")
    a = track(nico, :shared)
    b = track(nico, :shared)
    crate = serata(nico, [a, b])
    version = A2N.Export.Zip.version(crate.name, [b, a])
    conn = conn |> log_in(nico) |> get("/crate/#{crate.id}/export.zip?v=#{version}")
    assert response(conn, 409) =~ "scaletta è cambiata"
    assert {:ok, %{downloads_count: 0}} = Ash.get(Library.Track, a.id, actor: nico)
  end

  test "lo ZIP di una serata vuota non c'è", %{conn: conn} do
    nico = dj("Nico")
    crate = serata(nico, [])
    assert conn |> log_in(nico) |> get("/crate/#{crate.id}/export.zip") |> response(404)
  end

  test "lo ZIP di una serata solo tua non lo scarica l'altro", %{conn: conn} do
    nico = dj("Nico")
    andrea = dj("Andrea")
    t = track(nico, :personal)
    put_file(t.file_key, @mp3)
    crate = serata(nico, [t], :personal)
    assert conn |> log_in(andrea) |> get("/crate/#{crate.id}/export.zip") |> response(404)
  end

  test "senza accesso niente ZIP né copertine", %{conn: conn} do
    assert conn |> get("/crate/#{Ecto.UUID.generate()}/export.zip") |> redirected_to() =~
             "/sign-in"

    assert build_conn() |> get("/cover/#{Ecto.UUID.generate()}") |> redirected_to() =~ "/sign-in"
  end

  test "indirizzi dei file in blocco: solo per i brani che l'utente può vedere", %{conn: conn} do
    nico = dj("Nico")
    andrea = dj("Andrea")
    visibile = track(nico, :shared)
    privato = track(nico, :personal)

    {:ok, view, _html} = Phoenix.LiveViewTest.live(log_in(conn, andrea), ~p"/")

    Phoenix.LiveViewTest.render_hook(view, "urls", %{
      "ids" => [visibile.id, privato.id, "non-un-id"]
    })

    Phoenix.LiveViewTest.assert_reply(view, %{urls: urls, at: at})

    assert Map.keys(urls) == [visibile.id]
    assert is_integer(at)

    # stesso indirizzo per tutta la finestra di 20 minuti (la pagina non cambia a ogni aggiornamento)
    assert urls[visibile.id] == A2N.Storage.url(visibile.file_key, stable: true)
  end

  test "la copertina ha un indirizzo fisso e resta in cache; quella di un brano privato dell'altro no",
       %{conn: conn} do
    nico = dj("Nico")
    andrea = dj("Andrea")
    jpg = <<0xFF, 0xD8, 0xFF, 0xE0>> <> :binary.copy(<<1>>, 100)
    :ok = Storage.put_binary("covers/prova-cover.jpg", jpg, "image/jpeg")
    shared = track(nico, :shared, %{cover_key: "covers/prova-cover.jpg"})
    mine = track(nico, :personal, %{cover_key: "covers/prova-cover.jpg"})

    assert A2NWeb.Present.cover_url(shared) =~ ~r{^/cover/#{shared.id}\?v=\d+$}

    res = conn |> log_in(andrea) |> get("/cover/#{shared.id}")
    assert res.status == 200
    assert res.resp_body == jpg
    assert get_resp_header(res, "cache-control") == ["private, max-age=31536000, immutable"]

    assert build_conn() |> log_in(andrea) |> get("/cover/#{mine.id}") |> response(404)
    assert build_conn() |> log_in(nico) |> get("/cover/#{mine.id}") |> response(200)
  end
end
