defmodule A2NWeb.ListeningTest do
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2NWeb.Present

  test "a listening point is at the start of the note and within the recording" do
    for {note, expected} <- [
          {"0:00", "0:00"},
          {"1:29 · Ascolta il cambio", "1:29"},
          {"1:30", nil},
          {"0:96", nil},
          {"Dopo 0:23", nil},
          {"0:02x", nil},
          {"", nil},
          {nil, nil}
        ] do
      assert Present.cue(%{note: note, duration_s: 90}) == expected
    end
  end

  test "a timed proposal keeps its note on acceptance and undo", %{conn: conn} do
    sender = dj("Andrea")
    listener = dj("Nico")
    t = track(sender, :propose, %{note: "0:17 · Senti la cassa", duration_s: 128, peaks: []})
    {:ok, view, _} = conn |> log_in(listener) |> live("/proposte")
    assert has_element?(view, ".dcard.top [data-dropplay]", "Da 0:17")
    assert has_element?(view, ".proposal-note", "Senti la cassa")
    render_hook(view, "decide", %{"id" => t.id, "dir" => "right"})
    assert [accepted] = A2N.Library.Queries.library(listener)
    assert Present.cue(accepted) == "0:17"
    assert accepted.note == t.note
    view |> element("button[phx-click=undo]") |> render_click()
    assert has_element?(view, ".dcard.top [data-dropplay]", "Da 0:17")
  end

  test "an unanalysed track offers a preview without invented peaks", %{conn: conn} do
    sender = dj("Andrea")
    listener = dj("Nico")
    track(sender, :propose, %{peaks: [], duration_s: 100})
    {:ok, view, _} = conn |> log_in(listener) |> live("/proposte")
    assert has_element?(view, ".dcard.top [data-dropplay]", "Anteprima")

    # Il server non promette un'onda che non ha: il riquadro resta vuoto finché il browser non la trova
    refute has_element?(view, ".dcard.top canvas")
  end

  test "the library has focus filters and the personal upload starts private", %{conn: conn} do
    owner = dj("Nico")
    dj("Andrea")
    track(owner, :shared, %{bpm: 128})
    conn = log_in(conn, owner)
    {:ok, view, _} = live(conn, "/")
    assert has_element?(view, "[data-focus=new][aria-controls=list]")
    # Un filtro che non ha brani non occupa spazio: nessun brano è in set
    refute has_element?(view, "[data-focus=set]")
    assert has_element?(view, "#list .row[data-s*='128']")
    assert has_element?(view, "[data-list-title][aria-live=polite]", "Tutti i brani")
    assert has_element?(view, ".list-header [data-resetfilters][aria-label][hidden]")
    assert has_element?(view, "#list .row time.life[datetime] [data-expiry]")
    {:ok, mine, _} = live(conn, "/personale")
    assert has_element?(mine, "a[href='/carica?dest=personal']")
    refute has_element?(mine, "a[href='/carica']")
  end

  test "the name of a track and its version are told apart, a tempo already in the data is dropped" do
    split = &Present.split_title(%{title: &1, bpm: &2})
    assert split.("Tram 28 (Dub)", 125) == {"Tram 28", "(Dub)"}

    assert split.("Bad Bunny - Yo Perreo - Afro Edit", nil) ==
             {"Bad Bunny", "- Yo Perreo - Afro Edit"}

    assert split.("MONACO (Afro Remix) (139bpm)", 139) == {"MONACO", "(Afro Remix)"}
    assert split.("MONACO (139bpm)", nil) == {"MONACO", "(139bpm)"}
    assert split.("128 BPM", 128) == {"128 BPM", nil}
    assert split.("(Intro)", nil) == {"(Intro)", nil}
  end

  test "the first rows carry the file address, the others ask for it", %{conn: conn} do
    owner = dj("Nico")
    dj("Andrea")
    for i <- 1..9, do: track(owner, :shared, %{title: "Brano #{i}"})
    {:ok, _, html} = conn |> log_in(owner) |> live("/")

    urls =
      html
      |> LazyHTML.from_fragment()
      |> LazyHTML.query("#list .row")
      |> LazyHTML.attribute("data-track")
      |> Enum.map(&Jason.decode!(&1)["url"])

    assert length(urls) == 9
    assert Enum.count(urls, &is_binary/1) == 8
    assert List.last(urls) == nil
  end

  test "the arrival animation is acknowledged with the track actually added", %{conn: conn} do
    me = dj("Nico")
    dj("Andrea")
    song = track(me, :shared)
    other = track(me, :shared)
    {:ok, crate} = A2N.Library.create_crate("Molo", %{scope: :shared}, actor: me)
    {:ok, view, _} = conn |> log_in(me) |> live("/")
    assert has_element?(view, "#t-#{song.id} time[datetime]")

    render_hook(view, "toggle_crate", %{crate_id: crate.id, id: song.id})
    assert_reply(view, %{added: id})
    assert id == song.id

    render_hook(view, "add_tracks", %{crate_id: crate.id, ids: [other.id, other.id]})
    assert_reply(view, %{added: other_id})
    assert other_id == other.id
    {:ok, refreshed, _} = conn |> log_in(me) |> live("/")
    refute has_element?(refreshed, "#t-#{song.id} time")
    refute has_element?(refreshed, "#t-#{other.id} time")
  end

  test "the personal list distinguishes shared access from a private crate", %{conn: conn} do
    me = dj("Nico")
    dj("Andrea")
    shared = track(me, :personal)
    private = track(me, :personal)
    {:ok, set} = A2N.Library.create_crate("Molo", %{scope: :shared}, actor: me)
    {:ok, rehearsal} = A2N.Library.create_crate("Prova", %{scope: :personal}, actor: me)
    {:ok, _} = A2N.Library.add_to_crate(set.id, shared.id, actor: me)
    {:ok, _} = A2N.Library.add_to_crate(rehearsal.id, private.id, actor: me)
    {:ok, mine, _} = conn |> log_in(me) |> live("/personale")
    assert has_element?(mine, "[data-list-title][aria-live=polite]", "2 brani")
    refute has_element?(mine, ".row time[datetime]")
    assert has_element?(mine, "#t-#{shared.id} .life", "In comune")
    refute has_element?(mine, "#t-#{private.id} .life")
  end
end
