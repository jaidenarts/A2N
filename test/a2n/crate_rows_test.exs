defmodule A2N.CrateRowsTest do
  @moduledoc "Le righe di una serata, la sua fila di copertine e il selettore dei brani da aggiungere."
  use A2NWeb.ConnCase, async: false
  import Phoenix.LiveViewTest
  import A2N.Fixtures
  alias A2N.Library

  setup do
    %{nico: dj("Nico"), andrea: dj("Andrea")}
  end

  test "scaletta: si accende solo il dato che crea il problema col brano prima", %{
    conn: conn,
    nico: nico
  } do
    {:ok, crate} = Library.create_crate("Sabato", actor: nico)

    [first, fits, far, slow] =
      for attrs <- [
            %{bpm: 124, key: "8A"},
            %{bpm: 126, key: "9A"},
            %{bpm: 150, key: "3B"},
            %{bpm: 126, key: "4B"}
          ] do
        t = track(nico, :shared, attrs)
        {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)
        t
      end

    {:ok, view, _} = conn |> log_in(nico) |> live(~p"/crate/#{crate.id}")

    for ok <- [first, fits], do: refute(has_element?(view, "#t-#{ok.id} :is(.warn, .bad)"))
    assert text(view, "#t-#{fits.id} .bpm") == "126 BPM"
    assert text(view, "#t-#{fits.id} .key") == "9A"

    # Tutti e due: è un salto
    assert text(view, "#t-#{far.id} .bpm.bad") == "150 BPM +19%"
    assert text(view, "#t-#{far.id} .key.bad") == "3B lontana"

    # Solo il tempo: va gestito, e la tonalità resta spenta
    assert text(view, "#t-#{slow.id} .bpm.warn") == "126 BPM −16%"
    assert text(view, "#t-#{slow.id} .key:not(.warn, .bad)") == "4B"
  end

  test "una serata è la fila delle sue copertine, fino a sedici", %{conn: conn, nico: nico} do
    {:ok, crate} = Library.create_crate("Lunga", actor: nico)

    for i <- 1..18 do
      t = track(nico, :shared, %{title: "Brano #{i}"})
      {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)
    end

    {:ok, view, _} = conn |> log_in(nico) |> live(~p"/crate/#{crate.id}")
    assert view |> render() |> count("#strip .slat") == 16
    assert view |> render() |> count("#list .row[data-id]") == 18

    {:ok, list, _} = build_conn() |> log_in(nico) |> live(~p"/crate")
    assert list |> render() |> count(".evening .slat") == 16
    assert text(list, ".evening .lede") == "18 brani"
  end

  defp text(view, selector),
    do:
      view
      |> element(selector)
      |> render()
      |> LazyHTML.from_fragment()
      |> LazyHTML.text()
      |> String.split()
      |> Enum.join(" ")

  defp count(html, selector),
    do: html |> LazyHTML.from_fragment() |> LazyHTML.query(selector) |> Enum.count()

  describe "Aggiungi brani" do
    test "dice per ogni brano come si mixa con l'ultimo della scaletta", %{conn: conn, nico: nico} do
      {:ok, crate} = Library.create_crate("Sabato", actor: nico)
      last = track(nico, :shared, %{title: "Ultimo", bpm: 124, key: "8A"})
      {:ok, _} = Library.add_to_crate(crate.id, last.id, actor: nico)

      fits = track(nico, :shared, %{title: "Regge", bpm: 126, key: "9A"})
      far = track(nico, :shared, %{title: "Lontano", bpm: 150, key: "3B"})
      plain = track(nico, :personal, %{title: "Senza dati"})

      {:ok, view, _} = conn |> log_in(nico) |> live(~p"/crate/#{crate.id}")
      render_hook(view, "picker_data", %{"crate_id" => crate.id})

      assert_reply view, %{lib: lib, mine: mine, last: "Ultimo", inside: inside}
      assert inside == [last.id]

      by_id = Map.new(lib ++ mine, &{&1.id, &1.tx})
      assert by_id[fits.id] == :good
      assert by_id[far.id] == :bad
      assert by_id[plain.id] == nil
    end

    test "serata vuota: nessun giudizio", %{conn: conn, nico: nico} do
      {:ok, crate} = Library.create_crate("Vuota", actor: nico)
      t = track(nico, :shared, %{bpm: 126, key: "9A"})

      {:ok, view, _} = conn |> log_in(nico) |> live(~p"/crate/#{crate.id}")
      render_hook(view, "picker_data", %{"crate_id" => crate.id})

      assert_reply view, %{lib: [%{id: id, tx: nil}], last: nil}
      assert id == t.id
    end
  end
end
