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
    {:ok, socket |> assign(page_title: "Libreria", q: "", type: nil, sort: "recent", focus: nil) |> reload()}
  end

  def reload(socket), do: assign(socket, :tracks, Queries.library(socket.assigns.current_user))

  @impl true
  def render(assigns) do
    hot = assigns.tracks |> Enum.filter(&Lifecycle.hot?(&1.expires_at)) |> Enum.sort_by(& &1.expires_at, DateTime)

    {rail_title, rail_note, rail} =
      cond do
        hot != [] -> {"In scadenza", "Scadono entro 24 ore: scaricali o mettili in set per tenerli.", hot}
        length(assigns.tracks) > 8 -> {"Ultimi arrivati", "Gli ultimi brani entrati in libreria.", assigns.tracks |> sort("recent") |> Enum.take(10)}
        true -> {nil, nil, []}
      end

    assigns =
      assigns
      |> assign(rail_title: rail_title, rail_note: rail_note, rail: rail)
      |> assign(:glance, [
        {"new", Enum.count(assigns.tracks, &new?/1), "Nuovi", "Ultime 48 ore"},
        {"hot", length(hot), "In scadenza", "Entro 24 ore"},
        {"set", Enum.count(assigns.tracks, & &1.in_set), "In set", "Non scadono"}
      ])
      |> assign(:shown, assigns.tracks |> focus(assigns.focus) |> filter(assigns.q, assigns.type) |> sort(assigns.sort))
      |> assign(:me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))
      |> assign(:other, other_name(assigns.ctx, assigns.current_user))

    ~H"""
    <Layouts.app flash={@flash} current_user={@current_user} nav={@nav} ctx={@ctx} active="libreria">
      <div class="page">
        <.top_bar q={@q} user={@me} />
        <h1 class="h-display">Libreria</h1>
        <p class="lede">{length(@tracks)} brani condivisi con {@other}</p>
        <div :if={@tracks != []} class="glance" role="group" aria-label="Colpo d’occhio">
          <button
            :for={{k, n, l, s} <- @glance}
            class={["gl", @focus == k && "on", k == "hot" && n > 0 && "alert"]}
            phx-click="focus"
            phx-value-f={k}
            aria-pressed={to_string(@focus == k)}
            title={if @focus == k, do: "Mostra tutti", else: "Mostra solo questi"}
          >
            <b class="num">{n}</b><span>{l}</span><small>{s}</small>
          </button>
          <.link navigate={~p"/proposte"} class={["gl", @nav.pending > 0 && "alert"]}>
            <b class="num">{@nav.pending}</b><span>Proposte</span><small>{if @nav.pending > 0, do: "Da decidere", else: "Tutto deciso"}</small>
          </.link>
        </div>
        <div :if={@rail != [] and @q == ""}>
          <div class="sec-row">
            <div>
              <h2 class="h-sec">{@rail_title}</h2>
              <p>{@rail_note}</p>
            </div>
          </div>
          <div class="rail">
            <.card :for={t <- @rail} track={t} ctx={@ctx} />
          </div>
        </div>
        <div>
          <div class="sec-row"><h2 class="h-sec">Tutti i brani</h2><.list_tools sort={@sort} /></div>
          <.chips tracks={@tracks} type={@type} />
          <div class="list" id="list">
            <.track_row :for={t <- @shown} track={t} ctx={@ctx} />
            <.empty :if={@shown == []} title={if @q != "" || @type || @focus, do: "Nessun risultato", else: "Libreria vuota"}>
              {if @q != "" || @type || @focus, do: "Prova con un’altra parola o un altro filtro.", else: "Carica il primo brano: lo vedrete entrambi."}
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

  def handle_event("focus", %{"f" => f}, socket) when f in ~w(new hot set) do
    {:noreply, assign(socket, :focus, if(socket.assigns.focus == f, do: nil, else: f))}
  end

  def handle_event("filter", %{"type" => type}, socket) do
    {:noreply, assign(socket, :type, Enum.find(A2N.Library.Track.types(), &(Atom.to_string(&1) == type)))}
  end

  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)

  def filter(tracks, q, type) do
    q = q |> to_string() |> String.trim() |> String.downcase()

    Enum.filter(tracks, fn t ->
      (is_nil(type) or t.type == type) and
        (q == "" or String.contains?(String.downcase("#{t.title} #{t.artist} #{t.genre}"), q))
    end)
  end

  defp focus(tracks, "new"), do: Enum.filter(tracks, &new?/1)
  defp focus(tracks, "hot"), do: Enum.filter(tracks, &Lifecycle.hot?(&1.expires_at))
  defp focus(tracks, "set"), do: Enum.filter(tracks, & &1.in_set)
  defp focus(tracks, _), do: tracks

  defp new?(t), do: DateTime.diff(DateTime.utc_now(), t.shared_at || t.inserted_at, :second) < 48 * 3600

  @doc "Ordina: recenti prima, BPM crescenti, tonalità in ordine di ruota Camelot (1A, 1B, 2A…), titolo."
  def sort(tracks, "bpm"), do: Enum.sort_by(tracks, &{is_nil(&1.bpm), &1.bpm || 0, String.downcase(&1.title || "")})
  def sort(tracks, "key"), do: Enum.sort_by(tracks, &key_order/1)
  def sort(tracks, "title"), do: Enum.sort_by(tracks, &String.downcase(&1.title || ""))
  def sort(tracks, _recent), do: Enum.sort_by(tracks, &(&1.shared_at || &1.inserted_at), {:desc, DateTime})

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
