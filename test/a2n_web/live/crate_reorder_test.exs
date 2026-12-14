defmodule A2NWeb.CrateReorderTest do
  @moduledoc "Riordino della scaletta: la pagina mostra subito il nuovo ordine e il database lo salva."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2N.Library
  alias A2N.Library.Queries

  test "spostare un brano: nuovo ordine subito nella pagina e salvato", %{conn: conn} do
    nico = dj("Nico")
    a = track(nico, :shared, %{title: "Primo"})
    b = track(nico, :shared, %{title: "Secondo"})
    c = track(nico, :shared, %{title: "Terzo"})
    {:ok, crate} = Library.create_crate("Venerdì", %{scope: :shared}, actor: nico)
    for t <- [a, b, c], do: {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)

    {:ok, view, _html} = conn |> log_in(nico) |> live("/crate/#{crate.id}")

    # La pagina sposta "Terzo" in cima e lo comunica al server
    html = render_hook(view, "reorder", %{"crate_id" => crate.id, "ids" => [c.id, a.id, b.id]})

    ids =
      html
      |> LazyHTML.from_fragment()
      |> LazyHTML.query("#list .row[data-id]")
      |> LazyHTML.attribute("data-id")

    assert ids == [c.id, a.id, b.id]

    {:ok, saved} = Queries.crate(crate.id, nico)
    assert Enum.map(Queries.crate_tracks(saved), & &1.id) == [c.id, a.id, b.id]
  end
end
