defmodule A2NWeb.TrashLive do
  @moduledoc "Cestino: i brani scaduti o eliminati restano 7 giorni, poi il file viene cancellato."
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2N.Library.{Lifecycle, Queries}
  alias A2NWeb.{Present, TrackActions}

  @impl true
  def mount(_params, _session, socket),
    do: {:ok, socket |> assign(page_title: "Cestino") |> reload()}

  def reload(socket), do: assign(socket, :tracks, Queries.trashed(socket.assigns.current_user))

  @impl true
  def render(assigns) do
    assigns =
      assign(assigns, :me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))

    ~H"""
    <Layouts.app flash={@flash} current_user={@current_user} nav={@nav} ctx={@ctx} active="cestino">
      <div class="page">
        <.top_bar user={@me} />
        <h1 class="h-display">Cestino</h1>
        <p :if={@tracks != []} class="lede">Un brano ripristinato ha di nuovo 72 ore.</p>
        <div class="list" id="list">
          <div :for={t <- @tracks} class="row told" id={"x-#{t.id}"}>
            <.cover track={t} />
            <div class="tx">
              <p class="tt"><.track_title track={t} /></p>
              <p class="ar"><.type_line track={t} /></p>
            </div>
            <p class="dt num"><span>{left(t.trashed_at)}</span></p>
            <button class="ghost" phx-click="restore" phx-value-id={t.id}><.ic name="undo" />Ripristina</button>
          </div>
        </div>
        <.empty :if={@tracks == []} title="Cestino vuoto">
          Qui arrivano i brani eliminati o scaduti. Restano 7 giorni.
        </.empty>
      </div>
    </Layouts.app>
    """
  end

  defp left(trashed_at) do
    gone = DateTime.add(trashed_at, Lifecycle.trash_window(), :second)
    secs = DateTime.diff(gone, DateTime.utc_now(), :second)

    # Arrotonda per eccesso: appena eliminato dice "tra 7 giorni", nelle ultime 24 ore "entro oggi"
    days = if secs <= 0, do: 0, else: div(secs + 86_399, 86_400)

    cond do
      days <= 1 -> "si cancella entro 24 ore"
      true -> "si cancella tra #{days} giorni"
    end
  end

  @impl true
  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
