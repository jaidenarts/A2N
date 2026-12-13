defmodule A2NWeb.PersonalLive do
  @moduledoc "La mia lista: la vedi solo tu e non scade. Qui finiscono anche le tue proposte passate."
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2N.Library.Queries
  alias A2NWeb.{LibraryLive, Present, TrackActions}

  @impl true
  def mount(_params, _session, socket) do
    {:ok, socket |> assign(page_title: "La mia lista", q: "", type: nil, sort: "recent") |> reload()}
  end

  def reload(socket), do: assign(socket, :tracks, Queries.mine(socket.assigns.current_user))

  @impl true
  def render(assigns) do
    assigns =
      assigns
      |> assign(:shown, assigns.tracks |> LibraryLive.filter(assigns.q, assigns.type) |> LibraryLive.sort(assigns.sort))
      |> assign(:me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))

    ~H"""
    <Layouts.app flash={@flash} current_user={@current_user} nav={@nav} ctx={@ctx} active="personale">
      <div class="page">
        <.top_bar q={@q} user={@me} />
        <h1 class="h-display">La mia lista</h1>
        <p class="lede">Solo per te. I brani qui non scadono.</p>
        <.link :if={@nav.trash > 0} navigate={~p"/cestino"} class="minilink m-only"><.ic name="trash" />Cestino ({@nav.trash})</.link>
        <div>
          <div class="sec-row"><h2 class="h-sec">{length(@tracks)} {if length(@tracks) == 1, do: "brano", else: "brani"}</h2><.list_tools sort={@sort} /></div>
          <.chips tracks={@tracks} type={@type} />
          <div class="list" id="list">
            <.track_row :for={t <- @shown} track={t} ctx={@ctx} />
            <.empty :if={@shown == []} title={if @tracks == [], do: "Ancora niente", else: "Nessun risultato"}>
              {if @tracks == [], do: "Carica un brano con “Solo per me”, o qui finiscono le proposte che l’altro DJ passa.", else: "Prova con un’altra parola o un altro filtro."}
            </.empty>
          </div>
        </div>
      </div>
    </Layouts.app>
    """
  end

  @impl true
  def handle_event("search", params, socket), do: {:noreply, assign(socket, :q, params["q"] || "")}
  def handle_event("filter", %{"type" => ""}, socket), do: {:noreply, assign(socket, :type, nil)}
  def handle_event("sort", %{"by" => by}, socket) when by in ~w(recent bpm key title), do: {:noreply, assign(socket, :sort, by)}

  def handle_event("filter", %{"type" => type}, socket) do
    {:noreply, assign(socket, :type, Enum.find(A2N.Library.Track.types(), &(Atom.to_string(&1) == type)))}
  end

  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
