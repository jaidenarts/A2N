defmodule A2N.ProposalDecisionTest do
  use A2NWeb.ConnCase, async: false
  import Phoenix.LiveViewTest
  import A2N.Fixtures
  alias A2N.Library
  alias A2N.Library.Track

  setup do
    %{sender: dj("Nico"), recipient: dj("Andrea")}
  end

  test "Annulla ripristina sia Passa che Accetta senza rendere leggibile il brano personale", %{
    conn: conn,
    sender: sender,
    recipient: recipient
  } do
    t = track(sender, :propose)
    {:ok, view, _} = conn |> log_in(recipient) |> live(~p"/proposte")

    for direction <- ["left", "right"] do
      render_hook(view, "decide", %{"id" => t.id, "dir" => direction})
      assert has_element?(view, "#pempty")

      if direction == "left" do
        assert {:error, _} = Ash.get(Track, t.id, actor: recipient)
        assert %{scope: :personal, proposal_state: :passed} = Ash.get!(Track, t.id, actor: sender)
      else
        assert %{scope: :shared, proposal_state: :accepted} =
                 Ash.get!(Track, t.id, actor: recipient)
      end

      view |> element("#pempty button[phx-click='undo']") |> render_click()
      assert has_element?(view, "#deck .top[data-card='#{t.id}']")

      assert %{scope: :proposal, proposal_state: :pending, decided_at: nil, expires_at: nil} =
               Ash.get!(Track, t.id, actor: recipient)
    end
  end

  test "Annulla è legato al destinatario e alla singola decisione", %{
    sender: sender,
    recipient: recipient
  } do
    t = track(sender, :propose)
    {:ok, first} = Library.pass_proposal(t, actor: recipient)
    assert {:error, _} = Library.accept_proposal(t, actor: recipient)
    assert {:error, _} = Library.reopen_proposal(first, actor: sender)

    {:ok, pending} = Library.propose_track(first, %{note: "Nuovo invio"}, actor: sender)
    {:ok, second} = Library.pass_proposal(pending, actor: recipient)
    assert {:error, _} = Library.reopen_proposal(first, actor: recipient)
    assert {:error, _} = Ash.get(Track, t.id, actor: recipient)
    assert {:ok, %{note: "Nuovo invio"}} = Library.reopen_proposal(second, actor: recipient)
  end

  test "nessun annullamento dopo un download o una modifica privata", %{
    sender: sender,
    recipient: recipient
  } do
    {:ok, accepted} = Library.accept_proposal(track(sender, :propose), actor: recipient)
    {:ok, _} = Library.download_track(accepted, actor: sender)
    assert {:error, _} = Library.reopen_proposal(accepted, actor: recipient)
    assert %{scope: :shared, downloads_count: 1} = Ash.get!(Track, accepted.id, actor: recipient)

    {:ok, passed} = Library.pass_proposal(track(sender, :propose), actor: recipient)
    {:ok, _} = Library.edit_track(passed, %{title: "Modifica privata"}, actor: sender)
    assert {:error, _} = Library.reopen_proposal(passed, actor: recipient)
    assert {:error, _} = Ash.get(Track, passed.id, actor: recipient)
  end

  test "solo la scheda in primo piano è interattiva e mostra la nota e il punto di ascolto", %{
    conn: conn,
    sender: sender,
    recipient: recipient
  } do
    note = "1:23 · " <> String.duplicate("Senti qui! ", 15) <> "Fine."
    t = track(sender, :propose, %{note: note, duration_s: 200, peaks: [1, 50, 90]})
    next = track(sender, :propose, %{duration_s: 180, peaks: [1, 90]})
    last = track(sender, :propose, %{peaks: Enum.to_list(1..40)})
    {:ok, view, _} = conn |> log_in(recipient) |> live(~p"/proposte")

    assert has_element?(view, "#deckWrap .proposal-note", note)
    assert has_element?(view, "#deck .top [data-dropplay='#{t.id}']", "Da 1:23")
    refute has_element?(view, "#deck .top[inert]")

    for track <- [next, last] do
      assert has_element?(view, "#deck [inert] [data-dropplay='#{track.id}']", "Anteprima")
    end

    render_hook(view, "decide", %{"id" => t.id, "dir" => "left"})
    refute has_element?(view, "#deckWrap .proposal-note")
    refute has_element?(view, "#deck .top[inert]")
  end
end
