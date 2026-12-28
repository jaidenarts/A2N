defmodule A2NWeb.LibraryPhoneTest do
  @moduledoc "La Libreria sul telefono: titolo, ricerca e vista in una riga che resta ferma, ordine e filtri in quella sotto."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest

  test "la prima riga ha titolo, ricerca, l'altra vista e il profilo", %{conn: conn} do
    nico = dj("Nico")
    track(nico, :shared, %{title: "Primo"})
    {:ok, view, _} = live(log_in(conn, nico), "/")

    assert view |> element(".shared > #topbar > h1.m-only") |> render() =~ "Libreria"
    assert has_element?(view, ".shared > h1.h-display.d-only", "Libreria")
    # Il titolo prende il posto del marchio: tutti e due nella stessa riga non ci stanno
    refute has_element?(view, "#topbar .brand")
    assert has_element?(view, "#topbar > [data-opensearch]")
    assert has_element?(view, "#topbar > .flip.m-only > [data-viewmode=list]")
    assert has_element?(view, "#topbar > .flip.m-only > [data-viewmode=cards]")
    assert has_element?(view, "#topbar > [data-profile]")
  end

  test "l'ordine sta davanti ai filtri", %{conn: conn} do
    nico = dj("Nico")
    track(nico, :shared, %{title: "Primo"})
    {:ok, view, _} = live(log_in(conn, nico), "/")

    assert has_element?(view, ".filters > [data-sortmenu].m-only:first-child [data-sortlabel]")
    # Sul Mac e sull'iPad resta dov'era, accanto al conteggio
    assert has_element?(view, ".list-header [data-sortmenu]")
  end

  test "senza brani non c'è una vista da scegliere", %{conn: conn} do
    {:ok, view, _} = live(log_in(conn, dj("Nico")), "/")

    assert has_element?(view, "#topbar > h1.m-only", "Libreria")
    refute has_element?(view, "[data-viewmode], [data-sortmenu], .filters")
    assert has_element?(view, ".empty h2", "Libreria vuota")
  end

  test "La mia lista e le altre pagine restano com'erano", %{conn: conn} do
    nico = dj("Nico")
    for n <- 1..2, do: track(nico, :personal, %{title: "Mio #{n}"})
    conn = log_in(conn, nico)

    for path <- ["/personale", "/crate", "/proposte", "/cestino", "/carica"] do
      {:ok, view, _} = live(conn, path)
      assert has_element?(view, "#topbar .brand")
      refute has_element?(view, ".shared, .flip, #topbar h1, .filters [data-sortmenu]")
    end
  end
end
