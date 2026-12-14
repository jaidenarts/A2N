defmodule A2NWeb.PersonalLive do
  @moduledoc "La mia lista: la vedi solo tu e non scade. Qui finiscono anche le tue proposte passate."
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2N.Library.Queries
  alias A2NWeb.{LibraryLive, Present, TrackActions}

  @impl true
  def mount(_params, _session, socket) do
    {:ok, socket |> assign(page_title: "La mia lista") |> reload()}
  end

  # Righe e ordinamenti calcolati al caricamento, non a ogni disegno: viaggiano solo le righe cambiate
  def reload(socket) do
    tracks = Queries.mine(socket.assigns.current_user)

    assign(socket,
      tracks: tracks,
      shown: LibraryLive.sort(tracks, "recent"),
      ranks: Present.ranks(tracks)
    )
  end

  @impl true
  def render(assigns) do
    assigns =
      assign(assigns, :me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))

    ~H"""
    <Layouts.app flash={@flash} current_user={@current_user} nav={@nav} ctx={@ctx} active="personale">
      <div class="page">
        <.top_bar user={@me} upload_to={~p"/carica?dest=personal"} />
        <h1 class="h-display">La mia lista</h1>
        <p class="lede">
          I brani qui non scadono. Quelli in una serata condivisa sono accessibili a entrambi.
        </p>
        <.link :if={@nav.trash > 0} navigate={~p"/cestino"} class="minilink m-only"><.ic name="trash" />Cestino ({@nav.trash})</.link>
        <div>
          <div class="sec-row">
            <h2 :if={@tracks != []} class="h-sec">
              {length(@tracks)} {if length(@tracks) == 1, do: "brano", else: "brani"}
            </h2><.list_tools :if={@tracks != []} />
          </div>
          <.chips :if={@tracks != []} tracks={@tracks} />
          <div class="list" id="list" data-filterable>
            <.track_row :for={t <- @shown} :key={t.id} track={t} ctx={@ctx} rank={@ranks[t.id]} />
            <.empty :if={@shown == []} title="Ancora niente">
              Carica un brano con “Solo per me”, o qui finiscono le proposte che l’altro DJ passa.
              <:action>
                <.link navigate={~p"/carica?dest=personal"} class="cta"><.ic name="up" />Carica un brano</.link>
              </:action>
            </.empty>
          </div>
          <.empty_filtered />
        </div>
      </div>
    </Layouts.app>
    """
  end

  @impl true
  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
