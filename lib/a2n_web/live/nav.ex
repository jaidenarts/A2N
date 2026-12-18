defmodule A2NWeb.Nav do
  @moduledoc """
  Dati comuni a tutte le pagine (barra laterale, schede su telefono, contesto per le righe)
  e aggiornamento in tempo reale: quando l'altro DJ cambia qualcosa, la pagina si ricarica da sola.
  """
  import Phoenix.Component, only: [assign: 3]
  alias A2N.Library.Queries
  alias A2NWeb.Present

  @topic "library:changed"

  def on_mount(:default, _params, _session, socket) do
    if Phoenix.LiveView.connected?(socket), do: Phoenix.PubSub.subscribe(A2N.PubSub, @topic)

    socket =
      socket
      |> assign(:reload_scheduled, false)
      |> load()
      |> Phoenix.LiveView.attach_hook(:library_changes, :handle_info, &handle_info/2)
      |> warn_if_static_changed()

    {:cont, socket}
  end

  # Dopo un deploy il service worker può mostrare la copia salvata della pagina, col CSS e il JS
  # vecchi, e LiveView ci disegna sopra il markup nuovo (pagina rotta). Se il browser ha file
  # diversi da quelli del server, il browser ricarica la pagina (vedi "static-changed" in app.js).
  defp warn_if_static_changed(socket) do
    if Phoenix.LiveView.connected?(socket) and Phoenix.LiveView.static_changed?(socket),
      do: Phoenix.LiveView.push_event(socket, "static-changed", %{}),
      else: socket
  end

  # Più modifiche ravvicinate → un solo ricaricamento
  defp handle_info(%Phoenix.Socket.Broadcast{topic: @topic}, socket) do
    if socket.assigns.reload_scheduled do
      {:halt, socket}
    else
      Process.send_after(self(), :a2n_reload, 120)
      {:halt, assign(socket, :reload_scheduled, true)}
    end
  end

  defp handle_info(:a2n_reload, socket) do
    socket = socket |> assign(:reload_scheduled, false) |> load()
    view = socket.view

    socket =
      if function_exported?(view, :reload, 1), do: view.reload(socket), else: socket

    {:halt, socket}
  end

  defp handle_info(_msg, socket), do: {:cont, socket}

  def load(socket) do
    user = socket.assigns.current_user
    users = Queries.users()
    crates = user |> Queries.crates() |> Present.sort_crates()

    in_crates =
      crates
      |> Enum.filter(&(&1.scope == :shared or &1.owner_id == user.id))
      |> Enum.flat_map(fn c -> Enum.map(c.items || [], & &1.track_id) end)
      |> MapSet.new()

    shared_ids =
      for crate <- crates,
          crate.scope == :shared,
          item <- crate.items || [],
          into: MapSet.new(),
          do: item.track_id

    nav = %{
      pending: Queries.count(:inbox, user),
      library: Queries.count(:library, user),
      mine: Queries.count(:mine, user),
      trash: Queries.count(:trashed, user),
      crates: crates,
      crates_json: Present.crates_json(crates),
      vapid: A2N.WebPush.public_key()
    }

    socket
    |> assign(:nav, nav)
    |> assign(:ctx, Map.put(Present.ctx(user, users, in_crates), :shared_ids, shared_ids))
  end
end
