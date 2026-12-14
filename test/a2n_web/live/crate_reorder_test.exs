defmodule A2NWeb.CrateReorderTest do
  @moduledoc "Riordino della scaletta: la pagina mostra subito il nuovo ordine e il database lo salva."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2N.Library
  alias A2N.Library.Queries

  test "in serata una durata ignota resta esplicita finché arriva la sua analisi", %{conn: conn} do
    me = dj("Nico")
    {:ok, crate} = Library.create_crate("Domenica", %{scope: :personal}, actor: me)
    {:ok, view, _} = conn |> log_in(me) |> live("/crate/#{crate.id}")
    refute has_element?(view, "#crate-zip")

    data = %{name: "Nuovo.mp3", type: "audio/mpeg", content: "ID3audio"}
    key = "#{data.name}|#{byte_size(data.content)}"
    render_hook(view, "meta", %{"key" => key, "title" => "Nuovo", "analysis" => 1})
    upload = file_input(view, "#crate-upload", :audio, [data])
    render_upload(upload, data.name)
    assert has_element?(view, ".chead .lede", "durata da verificare")
    assert has_element?(view, "#crate-zip[data-version]")
    assert [%{scope: :personal}] = Queries.mine(me)

    shape = %{"key" => key, "duration" => 180}
    render_hook(view, "meta_shape", Map.put(shape, "analysis", 2))
    assert has_element?(view, ".chead .lede", "durata da verificare")
    render_hook(view, "meta_shape", Map.put(shape, "analysis", 1))
    assert has_element?(view, ".chead .lede", "3 minuti")
    assert [%{duration_s: 180}] = Queries.mine(me)
  end

  test "spostare un brano: nuovo ordine subito nella pagina e salvato", %{conn: conn} do
    nico = dj("Nico")
    a = track(nico, :shared, %{title: "Primo", duration_s: 120})
    b = track(nico, :shared, %{title: "Secondo"})
    c = track(nico, :shared, %{title: "Terzo"})
    {:ok, crate} = Library.create_crate("Venerdì", %{scope: :shared}, actor: nico)
    for t <- [a, b, c], do: {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)

    {:ok, view, html} = conn |> log_in(nico) |> live("/crate/#{crate.id}")
    assert html =~ "2 minuti + 2 durate mancanti"
    assert html =~ A2N.Export.Zip.version(crate.name, [a, b, c])

    # La pagina sposta "Terzo" in cima e lo comunica al server
    html = render_hook(view, "reorder", %{"crate_id" => crate.id, "ids" => [c.id, a.id, b.id]})
    assert html =~ A2N.Export.Zip.version(crate.name, [c, a, b])

    ids =
      html
      |> LazyHTML.from_fragment()
      |> LazyHTML.query("#list .row[data-id]")
      |> LazyHTML.attribute("data-id")

    assert ids == [c.id, a.id, b.id]

    {:ok, saved} = Queries.crate(crate.id, nico)
    assert Enum.map(Queries.crate_tracks(saved), & &1.id) == [c.id, a.id, b.id]
  end

  test "il secondo DJ non sovrascrive una modifica concorrente", %{conn: conn} do
    nico = dj("Nico")
    andrea = dj("Andrea")
    [a, b, c] = for _ <- 1..3, do: track(nico, :shared)
    {:ok, crate} = Library.create_crate("Sabato", actor: nico)
    for t <- [a, b, c], do: {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)
    {:ok, view, _} = conn |> log_in(nico) |> live("/crate/#{crate.id}")

    before = [a.id, b.id, c.id]
    assert :ok = Queries.reorder_crate(crate.id, [c.id, b.id, a.id], andrea, before)

    render_hook(view, "reorder", %{
      "crate_id" => crate.id,
      "ids" => [b.id, a.id, c.id],
      "before" => before
    })

    assert_push_event(view, "toast", %{msg: msg})
    assert msg =~ "La scaletta è cambiata"
    assert has_element?(view, "#order-1 #list .row:first-child[data-id='#{c.id}']")
    assert {:ok, saved} = Queries.crate(crate.id, nico)
    assert Enum.map(Queries.crate_tracks(saved), & &1.id) == [c.id, b.id, a.id]
  end

  test "dopo più rimozioni il nuovo brano va sempre in fondo alla scaletta" do
    me = dj("Nico")
    {:ok, crate} = Library.create_crate("Venerdì", actor: me)
    [a, b, c, d, e, f] = for _ <- 1..6, do: track(me, :shared)

    [_, remove_b, remove_c, _, _] =
      for t <- [a, b, c, d, e] do
        {:ok, item} = Library.add_to_crate(crate.id, t.id, actor: me)
        item
      end

    :ok = Ash.destroy(remove_b, actor: me)
    :ok = Ash.destroy(remove_c, actor: me)
    {:ok, _} = Library.add_to_crate(crate.id, f.id, actor: me)

    {:ok, saved} = Queries.crate(crate.id, me)
    assert Enum.map(Queries.crate_tracks(saved), & &1.id) == [a.id, d.id, e.id, f.id]
  end

  test "non salva un ordine parziale, duplicato o con brani estranei" do
    nico = dj("Nico")
    [a, b, c] = for _ <- 1..3, do: track(nico, :shared)
    {:ok, crate} = Library.create_crate("Sabato", actor: nico)
    for t <- [a, b], do: {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)

    for ids <- [[b.id], [b.id, b.id], [b.id, c.id]] do
      assert {:error, :conflict} = Queries.reorder_crate(crate.id, ids, nico)
    end

    assert {:ok, saved} = Queries.crate(crate.id, nico)
    assert Enum.map(Queries.crate_tracks(saved), & &1.id) == [a.id, b.id]
  end
end
