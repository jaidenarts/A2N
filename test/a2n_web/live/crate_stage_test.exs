defmodule A2NWeb.CrateStageTest do
  @moduledoc "Le liste sul Mac (Libreria, La mia lista, serate): il server mette i riquadri di chi suona e dà le onde in piccolo delle righe."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2N.Library

  @grid %{
    "bpm" => 120,
    "first" => 0.5,
    "beat1" => 0,
    "sure" => true,
    "dur" => 8.5,
    "bars" => Base.encode64(<<1, 2, 3, 4, 5, 6>>),
    "m" => 4,
    "n" => 64,
    "drops" => [],
    "main" => nil
  }

  test "una serata coi brani ha testata, barra e un posto per l'onda in ogni riga", %{conn: conn} do
    nico = dj("Nico")
    t = track(nico, :shared, %{title: "Primo"})
    {:ok, crate} = Library.create_crate("Sabato", actor: nico)
    conn = log_in(conn, nico)

    {:ok, view, _} = live(conn, "/crate/#{crate.id}")
    # Vuota: il posto della testata non si tiene
    refute has_element?(view, "#stage[data-any]")

    {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)
    {:ok, view, _} = live(conn, "/crate/#{crate.id}")
    assert has_element?(view, "#stage[data-any][phx-update=ignore]")
    assert has_element?(view, "#dock[hidden][phx-update=ignore]")
    assert has_element?(view, "#t-#{t.id} > #w-#{t.id}.rwave[phx-update=ignore]")

    # Libreria e La mia lista sono fatte allo stesso modo
    {:ok, view, _} = live(conn, "/")
    assert has_element?(view, ".lib > #stage[data-any][phx-update=ignore]")
    assert has_element?(view, "#dock[hidden][phx-update=ignore]")
    assert has_element?(view, "#t-#{t.id} > #w-#{t.id}.rwave[phx-update=ignore]")

    {:ok, view, _} = live(conn, "/personale")
    # Vuota: il posto della testata non si tiene
    refute has_element?(view, "#stage[data-any]")
    mine = track(nico, :personal, %{title: "Mio"})
    {:ok, view, _} = live(conn, "/personale")
    assert has_element?(view, ".lib > #stage[data-any][phx-update=ignore]")
    assert has_element?(view, "#dock[hidden][phx-update=ignore]")
    assert has_element?(view, "#t-#{mine.id} > #w-#{mine.id}.rwave[phx-update=ignore]")

    # Le altre pagine no: lì chi suona sta nel pannello
    {:ok, view, _} = live(conn, "/cestino")
    refute has_element?(view, "#stage, #dock, .rwave")
  end

  test "le onde arrivano tutte insieme, leggere, e solo dei brani che si possono vedere", %{
    conn: conn
  } do
    nico = dj("Nico")
    andrea = dj("Andrea")
    seen = track(nico, :shared, %{grid: @grid, wave: "pesante", peaks: [1, 2, 3]})
    old = track(nico, :shared, %{peaks: [4, 5, 6]})
    secret = track(andrea, :personal, %{grid: @grid})
    {:ok, view, _} = conn |> log_in(nico) |> live("/")

    ids = [seen.id, old.id, secret.id, "non-un-id"]
    render_hook(view, "waves", %{"ids" => ids})
    assert_reply(view, %{waves: waves})

    by_id = Map.new(waves, &{&1.id, &1})
    assert Map.keys(by_id) |> Enum.sort() == Enum.sort([seen.id, old.id])
    assert by_id[seen.id].grid == Map.take(@grid, ~w(bpm first beat1 dur bars m))
    assert by_id[seen.id].peaks == []
    assert %{grid: nil, peaks: [4, 5, 6]} = by_id[old.id]

    render_hook(view, "waves", %{"ids" => []})
    assert_reply(view, %{waves: []})
  end
end
