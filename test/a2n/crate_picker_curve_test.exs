defmodule A2N.CratePickerCurveTest do
  use A2NWeb.ConnCase, async: false
  import Phoenix.LiveViewTest
  import A2N.Fixtures
  alias A2N.Library
  alias A2NWeb.{CrateLive, Present}

  setup do
    %{nico: dj("Nico"), andrea: dj("Andrea")}
  end

  describe "linea dei BPM della serata" do
    test "serve almeno tre brani col BPM" do
      assert CrateLive.bpm_curve_points([%{bpm: 124}, %{bpm: nil}, %{bpm: 126}]) == nil
    end

    test "i capi sono il primo e l'ultimo brano, il più lento sta in basso" do
      curve = CrateLive.bpm_curve_points([%{bpm: 128}, %{bpm: 120}, %{bpm: nil}, %{bpm: 124}])

      assert %{first: 128, last: 124, min: 120, max: 128} = curve
      assert curve.points == "0.0,2.0 50.0,22.0 100.0,12.0"
    end

    test "nella pagina compare solo da tre brani in su", %{conn: conn, nico: nico} do
      {:ok, crate} = Library.create_crate("Sabato", actor: nico)
      a = track(nico, :shared, %{bpm: 122, key: "8A"})
      b = track(nico, :shared, %{bpm: 124, key: "8A"})
      {:ok, _} = Library.add_to_crate(crate.id, a.id, actor: nico)
      {:ok, _} = Library.add_to_crate(crate.id, b.id, actor: nico)

      {:ok, view, _} = conn |> log_in(nico) |> live(~p"/crate/#{crate.id}")
      refute has_element?(view, ".bpmline")

      c = track(nico, :shared, %{bpm: 127, key: "9A"})
      {:ok, _} = Library.add_to_crate(crate.id, c.id, actor: nico)

      {:ok, view, _} = build_conn() |> log_in(nico) |> live(~p"/crate/#{crate.id}")

      assert view |> element(".bpmline") |> render() =~
               "Andamento dei BPM: da 122 a 127, minimo 122, massimo 127"
    end
  end

  test "scaletta: il motivo di un passaggio difficile ha una riga sua, quello che regge no", %{
    conn: conn,
    nico: nico
  } do
    {:ok, crate} = Library.create_crate("Sabato", actor: nico)

    for attrs <- [%{bpm: 124, key: "8A"}, %{bpm: 126, key: "9A"}, %{bpm: 150, key: "3B"}] do
      {:ok, _} = Library.add_to_crate(crate.id, track(nico, :shared, attrs).id, actor: nico)
    end

    {:ok, view, _} = conn |> log_in(nico) |> live(~p"/crate/#{crate.id}")

    assert view |> element("#list .tx-line") |> render() =~ "tonalità lontana · BPM +19%"
    assert has_element?(view, "#list .tx-line.tx-bad")
    refute has_element?(view, "#list .tx-line.tx-good")
    assert has_element?(view, "#list .m-st.tx-note.tx-good")
  end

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

  test "nel menu del brano c'è una voce sola per modificare", %{nico: nico, andrea: andrea} do
    t = track(nico, :shared)
    ctx = Present.ctx(nico, [nico, andrea], MapSet.new())

    labels =
      t
      |> Present.menu_json(ctx, nil)
      |> Jason.decode!()
      |> Enum.map(&(is_map(&1) && &1["label"]))

    assert "Modifica" in labels
    refute "Cambia tipo" in labels
    refute "Modifica info" in labels
  end
end
