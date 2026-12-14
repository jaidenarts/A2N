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
    assert has_element?(view, ".dcard.top canvas[data-peaks='']")
  end

  test "the library has focus filters and the personal upload starts private", %{conn: conn} do
    owner = dj("Nico")
    dj("Andrea")
    track(owner, :shared, %{bpm: 128})
    conn = log_in(conn, owner)
    {:ok, view, _} = live(conn, "/")
    assert has_element?(view, "[data-focus=set][aria-controls=list]")
    assert has_element?(view, "#list .row[data-s*='128']")
    assert has_element?(view, "[data-list-title][aria-live=polite]")
    {:ok, mine, _} = live(conn, "/personale")
    assert has_element?(mine, "a[href='/carica?dest=personal']")
    refute has_element?(mine, "a[href='/carica']")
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
    assert has_element?(mine, "#t-#{shared.id} .m-st", "In comune")
    refute has_element?(mine, "#t-#{private.id} .m-st", "In comune")
  end
end
