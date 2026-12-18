defmodule A2NWeb.LibraryLive do
  @moduledoc """
  Libreria condivisa. In alto le card dei brani che scadono entro 24 ore (oppure, con una libreria
  grande, gli ultimi arrivati); poi tutti i brani con filtri per tipo, ordinamento e vista lista o card.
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

    hot =
      tracks
      |> Enum.filter(&Lifecycle.hot?(&1.expires_at))
      |> Enum.sort_by(& &1.expires_at, DateTime)

    # "Ultimi arrivati" ripete l'inizio della lista: sul telefono il CSS lo nasconde (classe recent)
    {rail_title, rail_kind, rail} =
      cond do
        hot != [] ->
          {"In scadenza", "hot", hot}

        length(tracks) > 8 ->
          {"Ultimi arrivati", "recent", tracks |> sort("recent") |> Enum.take(10)}

        true ->
          {nil, nil, []}
      end

    assign(socket,
      tracks: tracks,
      rail_title: rail_title,
      rail_kind: rail_kind,
      rail: rail,
      glance: [
        {"new", Enum.count(tracks, &Present.new?/1), "Nuovi", "Ultime 48 ore"},
        {"hot", length(hot), "In scadenza", "Entro 24 ore"},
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
      <div class="page">
        <.top_bar user={@me} />
        <div class="library-head">
          <div>
            <h1 class="h-display">Libreria</h1>
            <p class="lede">
              {if length(@tracks) == 1,
                do: "1 brano condiviso",
                else: "#{length(@tracks)} brani condivisi"} con {@other}
            </p>
          </div>
          <div
            :if={Enum.any?(@glance, fn {_, n, _, _} -> n > 0 end)}
            class="glance"
            role="group"
            aria-label="Filtra la libreria"
          >
            <button
              :for={{k, n, l, s} <- @glance}
              :if={n > 0}
              type="button"
              class={["gl", k == "hot" && n > 0 && "alert"]}
              data-focus={k}
              aria-pressed="false"
              title={s}
              aria-controls="list"
            >
              <span>{l}</span><b class="num">{n}</b>
            </button>
          </div>
        </div>
        <div :if={@rail != []} class={["rail-sec", @rail_kind]}>
          <div class="sec-row">
            <h2 class="h-sec">{@rail_title}</h2>
          </div>
          <div class="rail">
            <.card
              :for={{t, i} <- Enum.with_index(@rail)}
              :key={t.id}
              track={t}
              ctx={@ctx}
              eager={i < 2}
            />
          </div>
        </div>
        <div class="catalog">
          <.list_header />
          <.chips tracks={@tracks} />
          <div class="list" id="list" data-filterable>
            <.track_row
              :for={{t, i} <- Enum.with_index(@shown)}
              :key={t.id}
              track={t}
              ctx={@ctx}
              rank={@ranks[t.id]}
              eager={i < 8}
            />
            <.empty :if={@shown == []} title="Libreria vuota">
              Carica il primo brano: lo vedrete entrambi.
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
