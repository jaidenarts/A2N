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
      body_class="v-proposte"
    >
      <div class="page">
        <.top_bar user={@me} search={false} />
        <h1 class="h-display">Proposte</h1>
        <p class="lede short-m">
          “Accetta” lo porta in libreria, “Passa” lo lascia nella lista di {@other}.
        </p>
        <div class={["prop", @top == [] && "calm"]}>
          <div :if={@top != []} id="deckWrap">
            <div
              class="deck"
              id="deck"
              tabindex="0"
              data-top={List.first(@top) && List.first(@top).id}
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
              <button class="ghost left" data-decide="left"><.ic name="x" />Passa</button>
              <button class="cta right" data-decide="right">Accetta<.ic name="check" /></button>
              <span class="mid num">
                {length(@inbox)} da decidere
                <button phx-click="undo" disabled={@history == []}><.ic name="undo" />Annulla</button>
              </span>
            </div>
            <.why_bar :if={@why} track={@why} />
            <p :if={@top_note != ""} class="proposal-note">{@top_note}</p>
          </div>
          <div :if={@top == []} class="pempty" id="pempty">
            <span class="ok"><.ic name="check" /></span>
            <div>
              <b>Niente da decidere</b>
              <span>Quando {@other} ti propone un brano ti arriva una notifica.</span>
            </div>
            <button :if={@history != []} class="ghost" phx-click="undo"><.ic name="undo" />Annulla</button>
          </div>
          <.why_bar :if={@why && @top == []} track={@why} />
          <div class="psent">
            <div :if={@pending != []}>
              <h2 class="h-sec">In attesa</h2>
              <p class="psub">Le hai proposte a {@other}: deve ancora decidere.</p>
              <div class="plist">
                <.pitem :for={t <- @pending} :key={t.id} track={t} />
              </div>
            </div>
            <div :if={@decided != []}>
              <h2 class="h-sec">Decise da {@other}</h2>
              <div class="plist">
                <.pitem :for={t <- @decided} :key={t.id} track={t} />
              </div>
            </div>
            <p :if={@sent == []} class="psub">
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
      <span class="why-q">Perché passi <b>{@track.title}</b>?</span>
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

  # Una tua proposta: copertina, titolo, e lo stato come testo colorato (niente etichetta a capsula)
  defp pitem(assigns) do
    ~H"""
    <div class="pitem">
      <div class="art"><.cover track={@track} /></div>
      <div>
        <div class="tt">{@track.title}</div>
        <div class="ar">
          {@track.artist}{if @track.artist, do: " · "}{Present.ago(@track.inserted_at)}
        </div>
      </div>
      <span class={[
        "pstate",
        @track.proposal_state == :accepted && "ok",
        @track.proposal_state == :passed && "no"
      ]}>
        {case @track.proposal_state do
          :accepted -> "In " <> type_plural(@track.type)
          :passed -> "Nella tua lista"
          _ -> type_label(@track.type)
        end}<small :if={@track.proposal_state == :passed && @track.pass_reason}>{Present.pass_reason_label(
          @track.pass_reason
        )}</small>
      </span>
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
      data-track={Present.track_json_light(@track, @ctx)}
      style={"transform:translateY(#{@depth * 10}px) scale(#{1 - @depth * 0.045});z-index:#{10 - @depth}"}
      aria-hidden={@depth > 0 && "true"}
      inert={@depth > 0}
    >
      <.cover track={@track} />
      <div class="from">
        <span class="gp"><.avatar user={Present.owner(@track, @ctx)} />{Present.user_name(
          Present.owner(@track, @ctx)
        )} · {Present.ago(@track.inserted_at)}</span>
      </div>
      <button class="bigplay" data-play={@track.id} aria-label={"Ascolta #{@track.title}"}><.ic name="play" /></button>
      <button
        class="dropbtn"
        data-dropplay={@track.id}
        aria-label={"#{@preview} · Ascolta #{@track.title}"}
      >{@preview}</button>
      <div class="badges">
        <span class="gp" style={"--tc:#{type_color(@track.type)}"}><i></i>Va in {type_plural(
          @track.type
        )}</span>
        <span :if={@track.bpm} class="gp num">{@track.bpm} BPM · {@track.key}</span>
      </div>
      <span class="stamp no">PASSA</span><span class="stamp yes">ACCETTA</span>
      <div class="meta">
        <div class="t">{@track.title}</div>
        <div class="a">{@track.artist}{if @track.genre, do: " · " <> @track.genre}</div>
        <canvas
          data-wave={@track.id}
          data-seek
          data-peaks={Present.peaks_attr(@track)}
          aria-hidden="true"
        ></canvas>
      </div>
    </div>
    """
  end

  defp preview_label(track) do
    cond do
      cue = Present.cue(track) -> "Da #{cue}"
      length(Present.peaks(track)) >= 40 and (track.duration_s || 0) > 0 -> "Dal drop"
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
