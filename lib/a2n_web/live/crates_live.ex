defmodule A2NWeb.CratesLive do
  @moduledoc "Le serate: ognuna è la fila delle sue copertine, poi nome e data."
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2NWeb.{CrateLive, Present, TrackActions}

  @impl true
  def mount(_params, _session, socket), do: {:ok, assign(socket, page_title: "Serate")}

  def reload(socket), do: socket

  @impl true
  def render(assigns) do
    assigns =
      assign(assigns, :me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))

    ~H"""
    <Layouts.app flash={@flash} current_user={@current_user} nav={@nav} ctx={@ctx} active="crate">
      <div class="page">
        <.top_bar user={@me} />
        <h1 class="h-display">Serate</h1>
        <div class="acts">
          <button class="ghost" data-newcrate><.ic name="plus" />Nuova serata</button>
        </div>
        <ol class="evenings">
          <li :for={{c, i} <- Enum.with_index(@nav.crates)} class="evening">
            <.link class="go" navigate={~p"/crate/#{c.id}"} aria-label={"Apri #{c.name}"}></.link>
            <.strip crate={c} tracks={tracks(c)} eager={i < 3} />
            <h2 class="h-sec">{c.name}</h2>
            <p class="lede num">
              {[
                Present.crate_day(c.date),
                Present.crate_when(c.date),
                CrateLive.count(tracks(c)),
                c.scope == :personal && "solo tua"
              ]
              |> Enum.filter(& &1)
              |> Enum.join(" · ")}
            </p>
          </li>
        </ol>
        <.empty :if={@nav.crates == []} title="Nessuna serata">
          Una serata è una scaletta: la riempi dalla libreria e la scarichi pronta per la chiavetta.
        </.empty>
      </div>
    </Layouts.app>
    """
  end

  defp tracks(crate), do: for(%{track: %{trashed_at: nil} = t} <- crate.items, do: t)

  @impl true
  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
