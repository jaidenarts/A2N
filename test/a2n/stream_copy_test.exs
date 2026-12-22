defmodule A2N.StreamCopyTest do
  @moduledoc "Copia per l'ascolto: senza il tag ID3 pesante in testa, il file caricato resta intatto."
  use A2NWeb.ConnCase, async: false
  use Oban.Testing, repo: A2N.Repo
  import A2N.Fixtures
  alias A2N.{Library, Storage}
  alias A2N.Workers.{Lifecycle, StreamCopy}

  # Frame MPEG-1 Layer III a 128 kbps (intestazione FF FB 90 00) seguito da zeri, ripetuto
  @frames :binary.copy(<<0xFF, 0xFB, 0x90, 0x00>> <> :binary.copy(<<0>>, 413), 40)

  # Tag ID3v2.3 di `size` byte di contenuto (dimensione "syncsafe": 7 bit per byte)
  defp id3(size) do
    <<a::7, b::7, c::7, d::7>> = <<size::28>>

    "ID3" <>
      <<3, 0, 0, 0::1, a::7, 0::1, b::7, 0::1, c::7, 0::1, d::7>> <> :binary.copy(<<0>>, size)
  end

  defp mp3_track(user, tag_size) do
    bin = id3(tag_size) <> @frames
    t = track(user, :shared, %{size_bytes: byte_size(bin)})
    :ok = Storage.put_binary(t.file_key, bin, "audio/mpeg")
    {t, bin}
  end

  test "il caricamento mette in coda la copia per l'ascolto" do
    t = track(dj("Nico"), :shared)
    assert_enqueued(worker: StreamCopy, args: %{"track_id" => t.id})
  end

  test "tag da 600 KB: copia dal primo frame, il lettore usa quella, il file caricato non cambia" do
    nico = dj("Nico")
    {t, bin} = mp3_track(nico, 600 * 1024)

    assert StreamCopy.id3_size(t.file_key) == {:ok, 600 * 1024 + 10}
    assert :ok = perform_job(StreamCopy, %{"track_id" => t.id})

    {:ok, t} = Ash.get(Library.Track, t.id, actor: nico)
    assert t.stream_key == String.replace_suffix(t.file_key, ".mp3", ".stream.mp3")
    assert File.read!(Storage.local_path(t.stream_key)) == @frames
    assert File.read!(Storage.local_path(t.file_key)) == bin
    assert Storage.play_key(t) == t.stream_key

    # L'indirizzo che il lettore riceve punta alla copia
    url =
      A2NWeb.Present.track_map(t, A2NWeb.Present.ctx(nico, [nico], MapSet.new()), url: true).url

    "/files/" <> token = url
    assert {:ok, %{k: key}} = Storage.verify_local_token(token)
    assert key == t.stream_key

    # Rifarlo non serve: c'è già
    assert :ok = perform_job(StreamCopy, %{"track_id" => t.id})
  end

  test "tag piccolo o assente: nessuna copia, si ascolta il file caricato" do
    nico = dj("Nico")
    {small, _} = mp3_track(nico, 100 * 1024)
    plain = track(nico, :shared, %{size_bytes: byte_size(@frames)})
    :ok = Storage.put_binary(plain.file_key, @frames, "audio/mpeg")

    for t <- [small, plain] do
      assert :ok = perform_job(StreamCopy, %{"track_id" => t.id})
      {:ok, t} = Ash.get(Library.Track, t.id, actor: nico)
      assert t.stream_key == nil
      assert Storage.play_key(t) == t.file_key
    end
  end

  test "dopo il tag non c'è un frame MPEG: file lasciato com'è" do
    nico = dj("Nico")
    bin = id3(600 * 1024) <> :binary.copy("x", 5000)
    t = track(nico, :shared, %{size_bytes: byte_size(bin)})
    :ok = Storage.put_binary(t.file_key, bin, "audio/mpeg")

    assert :ok = perform_job(StreamCopy, %{"track_id" => t.id})
    assert {:ok, %{stream_key: nil}} = Ash.get(Library.Track, t.id, actor: nico)
  end

  test "la pulizia notturna dei file orfani considera in uso la copia per l'ascolto" do
    nico = dj("Nico")
    {t, _} = mp3_track(nico, 600 * 1024)
    :ok = perform_job(StreamCopy, %{"track_id" => t.id})
    {:ok, t} = Ash.get(Library.Track, t.id, actor: nico)

    assert MapSet.member?(A2N.Workers.Orphans.known_keys(), t.stream_key)
  end

  test "gli utenti non possono impostare la copia a mano" do
    nico = dj("Nico")
    t = track(nico, :shared)

    assert {:error, %Ash.Error.Forbidden{}} =
             Ash.update(t, %{stream_key: "audio/altro.mp3"}, action: :set_stream, actor: nico)
  end

  test "svuotando il cestino si cancella anche la copia per l'ascolto" do
    nico = dj("Nico")
    {t, _} = mp3_track(nico, 600 * 1024)
    :ok = perform_job(StreamCopy, %{"track_id" => t.id})
    {:ok, t} = Ash.get(Library.Track, t.id, actor: nico)
    {:ok, _} = Library.trash_track(t, actor: nico)

    Lifecycle.purge(DateTime.add(DateTime.utc_now(), 30, :day))

    refute File.exists?(Storage.local_path(t.stream_key))
    refute File.exists?(Storage.local_path(t.file_key))
  end
end
