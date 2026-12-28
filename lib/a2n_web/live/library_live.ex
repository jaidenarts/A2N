defmodule A2NWeb.LibraryLive do
  @moduledoc """
  Libreria condivisa: tutti i brani, con filtri, ordinamento e vista a righe o a copertine fatti nel browser.
  Sul telefono ha una testata sua, più corta (`shared`, library.css).
  """
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2N.Library.{Lifecycle, Queries}
  alias A2NWeb.{Present, TrackActions}

  @impl true
  def mount(_params, _session, socket) do
    {:ok, socket |> assign(page_title: "Libreria") |> reload()}
  end

  # Tutto quello che dipende dai brani si calcola qui, una volta per caricamento, e non a ogni
  # disegno della pagina: così LiveView manda al telefono solo le righe che cambiano davvero.
  def reload(socket) do
    tracks = Queries.library(socket.assigns.current_user)

    hot = Enum.count(tracks, &Lifecycle.hot?(&1.expires_at))

    assign(socket,
      tracks: tracks,
      glance: [
        {"hot", hot, "In scadenza", "Entro 24 ore"},
        {"new", Enum.count(tracks, &Present.new?/1), "Nuovi", "Ultime 48 ore"},
        {"set", Enum.count(tracks, & &1.in_set), "In set", "Non scadono"}
      ],
      # Tutti i brani, dal più recente: filtri, ricerca e ordinamento li fa il browser (risposta immediata)
      shown: sort(tracks, "recent"),
      ranks: Present.ranks(tracks)
    )
  end

  @impl true
  def render(assigns) do
    assigns =
      assigns
      |> assign(:me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))
      |> assign(:other, other_name(assigns.ctx, assigns.current_user))

    ~H"""
    <Layouts.app flash={@flash} current_user={@current_user} nav={@nav} ctx={@ctx} active="libreria">
      <div class="page staged lib shared">
        <.stage any={@tracks != []} />
        <.top_bar user={@me} search title="Libreria">
          <.view_switch :if={@tracks != []} class="flip m-only" />
        </.top_bar>
        <h1 class="h-display d-only">Libreria</h1>
        <.list_header
          :if={@tracks != []}
          title={"#{if length(@tracks) == 1, do: "1 brano", else: "#{length(@tracks)} brani"} con #{@other}"}
        />
        <.filters :if={@tracks != []} tracks={@tracks} glance={@glance}>
          <.sort_button class="m-only" />
        </.filters>
        <div class="list" id="list" data-filterable>
          <.track_row
            :for={{t, i} <- Enum.with_index(@shown)}
            :key={t.id}
            track={t}
            ctx={@ctx}
            rank={@ranks[t.id]}
            eager={i < 8}
            wave
          />
        </div>
        <.empty :if={@shown == []} title="Libreria vuota">
          Carica il primo brano: lo vedrete entrambi.
          <:action>
            <.link navigate={~p"/carica"} class="cta"><.ic name="up" />Carica un brano</.link>
          </:action>
        </.empty>
        <.empty_filtered />
        <.dock />
      </div>
    </Layouts.app>
    """
  end

  @impl true
  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)

  @doc "Ordina: recenti prima, BPM crescenti, tonalità in ordine di ruota Camelot (1A, 1B, 2A…), titolo."
  def sort(tracks, "bpm"),
    do: Enum.sort_by(tracks, &{is_nil(&1.bpm), &1.bpm || 0, String.downcase(&1.title || "")})

  def sort(tracks, "key"), do: Enum.sort_by(tracks, &key_order/1)
  def sort(tracks, "title"), do: Enum.sort_by(tracks, &String.downcase(&1.title || ""))

  def sort(tracks, _recent),
    do: Enum.sort_by(tracks, &(&1.shared_at || &1.inserted_at), {:desc, DateTime})

  defp key_order(t) do
    case A2N.Library.Mix.parse(t.key) do
      {n, ring} -> {0, n, ring, t.bpm || 0}
      nil -> {1, 0, "", t.bpm || 0}
    end
  end

  def other_name(ctx, me) do
    case Enum.find(Map.values(ctx.users), &(&1.id != me.id)) do
      nil -> "l’altro DJ"
      u -> Present.user_name(u)
    end
  end
end
