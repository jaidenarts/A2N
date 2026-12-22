defmodule A2NWeb.ProposalsLive do
  @moduledoc """
  Proposte: un mazzo da sfogliare. Accetta → entra in libreria nella sezione scelta da chi propone.
  Passa → resta nella lista di chi l'ha inviato. "Annulla" riporta indietro l'ultima decisione.
  """
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2N.Library
  alias A2N.Library.Queries
  alias A2NWeb.{Present, TrackActions}

  @impl true
  def mount(_params, _session, socket) do
    {:ok, socket |> assign(page_title: "Proposte", history: [], why: nil) |> reload()}
  end

  def reload(socket) do
    user = socket.assigns.current_user
    inbox = Queries.inbox(user)
    sent = Queries.sent(user)

    assign(socket,
      inbox: inbox,
      sent: sent,
      top: Enum.take(inbox, 3),
      top_note: String.trim(List.first(inbox, %{note: nil}).note || ""),
      pending: Enum.filter(sent, &(&1.proposal_state == :pending)),
      decided: Enum.reject(sent, &(&1.proposal_state == :pending))
    )
  end

  @impl true
  def render(assigns) do
    assigns =
      assigns
      |> assign(:me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))
      |> assign(:other, A2NWeb.LibraryLive.other_name(assigns.ctx, assigns.current_user))

    ~H"""
    <Layouts.app
      flash={@flash}
      current_user={@current_user}
      nav={@nav}
      ctx={@ctx}
      active="proposte"
    >
      <div class="page">
        <.top_bar user={@me} />
        <h1 class="h-display">Proposte</h1>
        <p class="lede">
          {if @top != [],
            do: "#{length(@inbox)} da decidere",
            else: "Quando #{@other} ti propone un brano ti arriva una notifica."}
        </p>
        <div class={["prop", @top == [] && "calm"]}>
          <div :if={@top != []} id="deckWrap">
            <div
              class="deck"
              id="deck"
              tabindex="0"
              data-top={List.first(@top) && List.first(@top).id}
              role="group"
              aria-roledescription="mazzo"
              aria-label="Proposte da decidere. Frecce sinistra e destra per decidere, Backspace per annullare."
            >
              <.dcard
                :for={{t, i} <- @top |> Enum.with_index() |> Enum.reverse()}
                :key={t.id}
                track={t}
                depth={i}
                ctx={@ctx}
              />
            </div>
            <div class="decide">
              <button class="ghost" data-decide="left"><.ic name="x" />Passa</button>
              <button class="cta" data-decide="right"><.ic name="check" />Accetta</button>
              <.why_bar :if={@why} track={@why} />
              <button :if={@history != []} class="textb" phx-click="undo"><.ic name="undo" />Annulla l’ultima scelta</button>
            </div>
            <p :if={@top_note != ""} class="proposal-note">{@top_note}</p>
          </div>
          <div :if={@top == []} class="empty" id="pempty">
            <h2>Niente da decidere</h2>
            <p>“Accetta” porta il brano in libreria, “Passa” lo lascia nella lista di {@other}.</p>
            <button :if={@history != []} class="ghost" phx-click="undo"><.ic name="undo" />Annulla l’ultima scelta</button>
          </div>
          <.why_bar :if={@why && @top == []} track={@why} />
          <div class="psent">
            <section :if={@pending != []}>
              <h2 class="h-sec">In attesa di {@other}</h2>
              <.pitem :for={t <- @pending} :key={t.id} track={t} />
            </section>
            <section :if={@decided != []}>
              <h2 class="h-sec">Decise da {@other}</h2>
              <.pitem :for={t <- @decided} :key={t.id} track={t} />
            </section>
            <p :if={@sent == []} class="lede">
              Le tue proposte compaiono qui. Da Carica scegli “Proponi” per mandargli un brano.
            </p>
          </div>
        </div>
      </div>
    </Layouts.app>
    """
  end

  attr :track, :map, required: true

  # Dopo "Passa": un tocco per dire perché a chi l'ha proposto (facoltativo, sparisce alla decisione dopo)
  defp why_bar(assigns) do
    ~H"""
    <div class="why" id="why" role="group" aria-label={"Perché passi #{@track.title}"}>
      <span class="why-q">Perché?</span>
      <button
        :for={{value, label, _} <- Present.pass_reasons()}
        type="button"
        class="chip"
        phx-click="why"
        phx-value-reason={value}
      >
        {label}
      </button>
    </div>
    """
  end

  attr :track, :map, required: true

  # Una tua proposta: la stessa riga degli elenchi, con com'è andata al posto dei dati
  defp pitem(assigns) do
    ~H"""
    <div class="row told">
      <.cover track={@track} />
      <div class="tx">
        <p class="tt"><.track_title track={@track} /></p>
        <p class="ar">{Present.artist(@track)}, {Present.ago(@track.inserted_at)}</p>
      </div>
      <p class={[
        "dt pstate",
        @track.proposal_state == :accepted && "ok",
        @track.proposal_state == :passed && "no"
      ]}>
        {case @track.proposal_state do
          :accepted -> "Accettato, è in " <> type_plural(@track.type)
          :passed -> "Passato, resta nella tua lista"
          _ -> type_label(@track.type)
        end}{if @track.proposal_state == :passed && @track.pass_reason,
          do: ": " <> Present.pass_reason_label(@track.pass_reason)}
      </p>
    </div>
    """
  end

  attr :track, :map, required: true
  attr :depth, :integer, required: true
  attr :ctx, :map, required: true

  defp dcard(assigns) do
    assigns = assign(assigns, :preview, preview_label(assigns.track))

    ~H"""
    <div
      class={["dcard", @depth == 0 && "top"]}
      data-card={@track.id}
      data-track={Present.track_json(@track, @ctx, url: @depth == 0)}
      style={"transform:translateY(#{@depth * 10}px) scale(#{1 - @depth * 0.045});z-index:#{10 - @depth}"}
      aria-hidden={@depth > 0 && "true"}
      inert={@depth > 0}
    >
      <div class="dart">
        <.cover track={@track} size={:mid} eager={@depth == 0} />
        <span class="stamp no">Passa</span><span class="stamp yes">Accetta</span>
        <button
          class="play"
          data-preview={@track.id}
          data-label={"Ascolta #{@track.title}"}
          aria-label={"Ascolta #{@track.title}"}
        ><.ic name="play" /></button>
      </div>
      <div class="meta">
        <p class="h-sec" title={@track.title}><.track_title track={@track} /></p>
        <p class="ar"><.type_line track={@track} /></p>
        <div class="ends">
          <p class="dt num">
            <span :if={@track.bpm} class="bpm">{@track.bpm} BPM</span><span
              :if={@track.key}
              class="key"
            >{@track.key}</span><span class="life">da {Present.user_name(Present.owner(@track, @ctx))}, {Present.ago(
              @track.inserted_at
            )}</span>
          </p>
          <button
            class="textb"
            data-dropplay={@track.id}
            aria-label={"#{@preview} · Ascolta #{@track.title}"}
          >{@preview}</button>
        </div>
        <div class="track"></div>
      </div>
    </div>
    """
  end

  defp preview_label(track) do
    cond do
      cue = Present.cue(track) -> "Da #{cue}"
      A2N.Library.Shape.main_drop(track.grid) -> "Dal drop"
      true -> "Anteprima"
    end
  end

  @impl true
  def handle_event("decide", %{"id" => id, "dir" => dir}, socket) do
    user = socket.assigns.current_user

    result =
      with {:ok, t} <- TrackActions.get_track(id, socket) do
        if dir == "right",
          do: Library.accept_proposal(t, actor: user),
          else: Library.pass_proposal(t, actor: user)
      end

    case result do
      {:ok, t} ->
        A2N.Notify.decision(t, user)

        msg =
          if dir == "right",
            do: "Accettato: va in " <> type_plural(t.type),
            else:
              "Passato: resta nella lista di " <>
                Present.user_name(Present.owner(t, socket.assigns.ctx))

        # Dopo “Passa” la lettura torna privata. Conserviamo sul server la decisione
        # esatta, che :reopen può annullare solo se è ancora valida nel database.
        {:noreply,
         socket
         |> update(:history, &[t | &1])
         |> assign(:why, if(dir == "right", do: nil, else: t))
         |> reload()
         |> TrackActions.toast(msg)}

      _ ->
        {:noreply, socket |> reload() |> TrackActions.toast("Questa proposta è già stata decisa")}
    end
  end

  def handle_event("undo", _params, socket) do
    case socket.assigns.history do
      [decision | rest] ->
        case Library.reopen_proposal(decision, actor: socket.assigns.current_user) do
          {:ok, _} ->
            {:noreply,
             socket
             |> assign(history: rest, why: nil)
             |> reload()
             |> TrackActions.toast("Scelta annullata")}

          _ ->
            {:noreply,
             socket
             |> assign(:history, rest)
             |> reload()
             |> TrackActions.toast("Non si può più annullare")}
        end

      [] ->
        {:noreply, socket}
    end
  end

  def handle_event("why", %{"reason" => value}, socket) do
    with %{} = track <- socket.assigns.why,
         {reason, _, seen} <-
           Enum.find(Present.pass_reasons(), fn {v, _, _} -> Atom.to_string(v) == value end),
         {:ok, track} <-
           Ash.update(track, %{pass_reason: reason},
             action: :set_pass_reason,
             actor: socket.assigns.current_user
           ) do
      # La decisione in cronologia è quella aggiornata: "Annulla" deve ritrovarla uguale nel database
      history = Enum.map(socket.assigns.history, &if(&1.id == track.id, do: track, else: &1))

      {:noreply,
       socket
       |> assign(why: nil, history: history)
       |> TrackActions.toast(
         "#{Present.user_name(Present.owner(track, socket.assigns.ctx))} vedrà: #{seen}"
       )}
    else
      _ -> {:noreply, socket |> assign(:why, nil) |> TrackActions.toast("Non riesco a salvarlo")}
    end
  end

  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
