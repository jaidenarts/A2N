defmodule A2N.CoverSizesTest do
  @moduledoc "La copertina a tre misure: miniatura per le righe, media, grande per il lettore."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2N.Library.{Queries, Track}
  alias A2NWeb.Present

  # Bastano byte diversi e riconoscibili: il server non apre le immagini
  defp jpeg(bytes), do: "data:image/jpeg;base64," <> Base.encode64(bytes)

  defp shape do
    %{
      "bpm" => 120,
      "first" => 0.1,
      "beat1" => 0,
      "sure" => true,
      "dur" => 60,
      "drops" => [[8, 16.1]],
      "main" => 0,
      "bars" => Base.encode64(<<1, 2, 3>>),
      "m" => 2,
      "wave" => Base.encode64(:binary.copy(<<7>>, 48)),
      "n" => 32
    }
  end

  defp body(conn, url), do: conn |> get(url) |> response(200)

  test "chi carica un brano salva le tre misure, la tinta e la struttura", %{conn: conn} do
    me = dj("Nico")
    conn = log_in(conn, me)
    {:ok, crate} = A2N.Library.create_crate("Prova", %{scope: :personal}, actor: me)
    {:ok, view, _} = live(conn, "/crate/#{crate.id}")
    data = %{name: "Brano.mp3", type: "audio/mpeg", content: "ID3audio"}
    key = "#{data.name}|#{byte_size(data.content)}"

    render_hook(view, "meta", %{
      "key" => key,
      "title" => "Brano",
      "analysis" => 1,
      "cover" => jpeg("media"),
      "thumb" => jpeg("piccola"),
      "tint" => [0.1, 2, 0.5]
    })

    render_hook(view, "meta_shape", %{
      "key" => key,
      "analysis" => 1,
      "shape" => shape(),
      "art" => jpeg("grande")
    })

    render_upload(file_input(view, "#crate-upload", :audio, [data]), data.name)

    assert [track] = Queries.mine(me)
    assert track.tint == [0.1, 2.0, 0.5]
    assert track.grid["bpm"] == 120
    # L'onda fine non si legge insieme alla lista: la chiede il lettore
    assert %Ash.NotLoaded{} = track.wave

    assert body(conn, Present.cover_url(track)) == "media"
    assert body(conn, Present.cover_url(track, :thumb)) == "piccola"
    assert body(conn, Present.cover_url(track, :art)) == "grande"

    assert length(Enum.uniq(for s <- [:media, :thumb, :art], do: Present.cover_url(track, s))) ==
             3

    assert %{} = known = MapSet.new([track.cover_key, track.thumb_key, track.art_key])
    assert MapSet.subset?(known, A2N.Workers.Orphans.known_keys())
  end

  test "un brano di prima usa la copertina che ha", %{conn: conn} do
    me = dj("Nico")
    :ok = A2N.Storage.put_binary("covers/vecchia.jpg", "vecchia", "image/jpeg")
    t = track(me, :shared, %{cover_key: "covers/vecchia.jpg"})
    assert Present.cover_url(t, :thumb) == Present.cover_url(t)
    assert body(log_in(conn, me), Present.cover_url(t, :art)) == "vecchia"
  end

  test "il lettore chiede la struttura; un brano vecchio si rifà e resta aggiornato per tutti", %{
    conn: conn
  } do
    me = dj("Nico")
    other = dj("Andrea")
    t = track(other, :shared, %{peaks: List.duplicate(40, 400)})
    {:ok, view, _} = conn |> log_in(me) |> live("/")

    render_hook(view, "wave", %{"id" => t.id})
    assert_reply(view, %{id: id, grid: nil, wave: nil, peaks: peaks})
    assert id == t.id and length(peaks) == 400

    render_hook(view, "source_url", %{"id" => t.id})
    assert_reply(view, %{url: "/files/" <> _})

    render_hook(view, "remake", %{
      "id" => t.id,
      "shape" => shape(),
      "tint" => [0.2, 1, 0.3],
      "thumb" => jpeg("p"),
      "art" => jpeg("g")
    })

    assert_reply(view, %{ok: true})

    assert %{tint: [0.2, 1.0, 0.3], thumb_key: "covers/" <> _, downloads_count: 0} =
             Ash.get!(Track, t.id, actor: other)

    render_hook(view, "wave", %{"id" => t.id})
    assert_reply(view, %{grid: %{"drops" => [[8, 16.1]]}, wave: wave})
    assert is_binary(wave)
  end

  test "una struttura sbagliata non tocca il brano, e un brano personale altrui non si rifà", %{
    conn: conn
  } do
    me = dj("Nico")
    other = dj("Andrea")
    mine = track(me, :shared)
    hidden = track(other, :personal)
    {:ok, view, _} = conn |> log_in(me) |> live("/")

    render_hook(view, "remake", %{"id" => mine.id, "shape" => %{"bpm" => 1}})
    assert_reply(view, %{ok: false})
    assert Ash.get!(Track, mine.id, actor: me).grid == nil

    render_hook(view, "remake", %{"id" => hidden.id, "shape" => shape()})
    assert_reply(view, %{ok: false})
    assert Ash.get!(Track, hidden.id, actor: other).grid == nil
  end

  test "il cestino svuotato toglie tutte le misure" do
    me = dj("Nico")
    keys = for n <- ~w(a b c), do: "covers/#{n}.jpg"
    for k <- keys, do: :ok = A2N.Storage.put_binary(k, k, "image/jpeg")
    [cover, thumb, art] = keys
    t = track(me, :shared, %{cover_key: cover, thumb_key: thumb, art_key: art})
    {:ok, _} = A2N.Library.trash_track(t, actor: me)
    A2N.Workers.Lifecycle.purge(DateTime.add(DateTime.utc_now(), 8, :day))
    for k <- keys, do: refute(File.exists?(A2N.Storage.local_path(k)))
  end
end
