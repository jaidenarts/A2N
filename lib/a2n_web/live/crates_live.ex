defmodule A2NWeb.CratesLive do
  @moduledoc "Elenco delle crate: copertine a mosaico, \"Solo tua\" per quelle personali."
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2NWeb.{Present, TrackActions}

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
        <.top_bar user={@me} search={false} />
        <h1 class="h-display">Serate</h1>
        <p class="lede">
          La scaletta di ogni serata, pronta per la chiavetta.
        </p>
        <div class="cgrid">
          <.link
            :for={{c, i} <- Enum.with_index(@nav.crates)}
            class="ccard"
            navigate={~p"/crate/#{c.id}"}
          >
            <div class="artwork">
              <.crate_cover :if={Present.crate_cover_url(c)} crate={c} eager={i < 4} />
              <div :if={!Present.crate_cover_url(c)} class="stack">
                <div :for={t <- mosaic(c)}><.cover track={t} eager={i < 4} /></div>
              </div>
              <div :if={c.scope == :personal} class="badges"><span class="gp">Solo tua</span></div>
            </div>
            <div class="t">{c.name}</div>
            <div class="a">
              {c.items_count} {if c.items_count == 1, do: "brano", else: "brani"}{if c.date,
                do: " · #{Present.crate_day(c.date)}"}
            </div>
          </.link>
          <button class="newcrate" data-newcrate><span><.ic name="plus" />Nuova serata</span></button>
        </div>
      </div>
    </Layouts.app>
    """
  end

  defp mosaic(crate) do
    tracks = crate.items |> Enum.map(& &1.track) |> Enum.reject(&is_nil/1)
    first = List.first(tracks) || %{id: crate.id}

    for i <- 0..3,
        do: Enum.at(tracks, i) || if(tracks == [], do: %{id: "#{crate.id}#{i}"}, else: first)
  end

  @impl true
  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
