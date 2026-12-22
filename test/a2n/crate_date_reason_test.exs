defmodule A2N.CrateDateReasonTest do
  use A2NWeb.ConnCase, async: false
  import Phoenix.LiveViewTest
  import A2N.Fixtures
  alias A2N.Library
  alias A2N.Library.{Crate, CrateItem, Track}
  alias A2NWeb.Present

  setup do
    %{nico: dj("Nico"), andrea: dj("Andrea")}
  end

  describe "giorno della serata" do
    test "chi vede una serata condivisa può darle un giorno; una serata solo tua no", %{
      nico: nico,
      andrea: andrea
    } do
      {:ok, shared} = Library.create_crate("Sabato", actor: nico)
      {:ok, mine} = Ash.create(Crate, %{name: "Mia", scope: :personal}, actor: nico)

      assert {:ok, %{date: ~D[2026-12-20]}} =
               Ash.update(shared, %{date: ~D[2026-12-20]}, action: :set_date, actor: andrea)

      assert {:error, _} =
               Ash.update(mine, %{date: ~D[2026-12-20]}, action: :set_date, actor: andrea)
    end

    test "quanto manca e come si scrive" do
      today = ~D[2026-12-18]
      assert Present.crate_day(~D[2026-12-19]) == "sab 19 dic"
      assert Present.crate_when(~D[2026-12-18], today) == "stasera"
      assert Present.crate_when(~D[2026-12-19], today) == "domani"
      assert Present.crate_when(~D[2026-12-23], today) == "fra 5 giorni"
      assert Present.crate_when(~D[2027-02-01], today) == nil
      assert Present.crate_when(~D[2026-12-10], today) == "passata"
      assert Present.crate_when(nil, today) == nil
    end

    test "prima le serate in arrivo, la più vicina in testa; poi le altre come prima" do
      today = ~D[2026-12-18]

      crates = [
        %{id: :senza, date: nil},
        %{id: :passata, date: ~D[2026-12-01]},
        %{id: :sabato, date: ~D[2026-12-19]},
        %{id: :stasera, date: today},
        %{id: :capodanno, date: ~D[2026-12-31]}
      ]

      assert Enum.map(Present.sort_crates(crates, today), & &1.id) ==
               [:stasera, :sabato, :capodanno, :senza, :passata]
    end

    test "dalla pagina: il campo data salva e il campo vuoto toglie", %{conn: conn, nico: nico} do
      {:ok, crate} = Library.create_crate("Venerdì", actor: nico)
      {:ok, view, _} = conn |> log_in(nico) |> live(~p"/crate/#{crate.id}")

      view |> element("#crate-date") |> render_change(%{"date" => "2026-12-25"})
      assert %{date: ~D[2026-12-25]} = Ash.get!(Crate, crate.id, actor: nico)
      assert view |> element(".cdate span") |> render() =~ "ven 25 dic"

      view |> element("#crate-date") |> render_change(%{"date" => ""})
      assert %{date: nil} = Ash.get!(Crate, crate.id, actor: nico)
      assert view |> element(".cdate span") |> render() =~ "Data da scegliere"
    end
  end

  describe "chi ha messo il brano nella serata" do
    test "resta chi l'ha aggiunto per primo", %{nico: nico, andrea: andrea} do
      {:ok, crate} = Library.create_crate("Sabato", actor: nico)
      t = track(nico, :shared)

      {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: andrea)
      {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)

      [item] = Ash.read!(CrateItem, authorize?: false) |> Enum.filter(&(&1.crate_id == crate.id))
      assert item.added_by_id == andrea.id
    end
  end

  describe "motivo di Passa" do
    test "solo chi ha passato lo scrive, e Annulla lo toglie", %{nico: nico, andrea: andrea} do
      {:ok, passed} = Library.pass_proposal(track(nico, :propose), actor: andrea)

      assert {:error, _} =
               Ash.update(passed, %{pass_reason: :later}, action: :set_pass_reason, actor: nico)

      assert {:ok, with_reason} =
               Ash.update(passed, %{pass_reason: :have_it},
                 action: :set_pass_reason,
                 actor: andrea
               )

      assert %{pass_reason: :have_it} = Ash.get!(Track, passed.id, actor: nico)

      assert {:ok, %{proposal_state: :pending, pass_reason: nil}} =
               Library.reopen_proposal(with_reason, actor: andrea)
    end

    test "non si dà un motivo a una proposta accettata", %{nico: nico, andrea: andrea} do
      {:ok, accepted} = Library.accept_proposal(track(nico, :propose), actor: andrea)

      assert {:error, _} =
               Ash.update(accepted, %{pass_reason: :later},
                 action: :set_pass_reason,
                 actor: andrea
               )
    end

    test "dalla pagina: Passa, poi un tocco sul motivo; chi propone lo legge", %{
      conn: conn,
      nico: nico,
      andrea: andrea
    } do
      t = track(nico, :propose, %{title: "Brano lungo"})
      {:ok, view, _} = conn |> log_in(andrea) |> live(~p"/proposte")

      refute has_element?(view, "#why")
      render_hook(view, "decide", %{"id" => t.id, "dir" => "left"})
      assert view |> element("#why") |> render() =~ "Perché passi Brano lungo"

      view |> element("#why button[phx-value-reason='not_my_style']") |> render_click()
      refute has_element?(view, "#why")
      assert %{pass_reason: :not_my_style} = Ash.get!(Track, t.id, actor: nico)

      # Annulla funziona ancora dopo il motivo (la decisione in memoria è quella aggiornata)
      view |> element("#pempty button[phx-click='undo']") |> render_click()
      assert %{proposal_state: :pending, pass_reason: nil} = Ash.get!(Track, t.id, actor: nico)

      {:ok, repassed} = Library.pass_proposal(Ash.get!(Track, t.id, actor: andrea), actor: andrea)

      {:ok, _} =
        Ash.update(repassed, %{pass_reason: :later}, action: :set_pass_reason, actor: andrea)

      {:ok, sender_view, _} = build_conn() |> log_in(nico) |> live(~p"/proposte")
      assert sender_view |> element(".pstate.no") |> render() =~ "più avanti"
    end
  end
end
