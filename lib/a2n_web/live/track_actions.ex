defmodule A2NWeb.TrackActions do
  @moduledoc """
  Le azioni sui brani e sulle crate, uguali in ogni pagina (menu ⋯, "In set", lettore, crate).
  Ogni LiveView passa qui gli eventi che non gestisce lei.
  """
  import Phoenix.LiveView, only: [push_event: 3]
  alias A2N.Library
  alias A2N.Library.{Crate, CrateItem, Queries, Track}
  require Ash.Query

  @types Map.new(A2N.Library.Track.types(), &{Atom.to_string(&1), &1})

  def handle("play_url", %{"id" => id}, socket) do
    case get_track(id, socket) do
      {:ok, t} -> {:reply, %{url: A2N.Storage.url(A2N.Storage.play_key(t))}, socket}
      _ -> {:reply, %{}, socket}
    end
  end

  # Struttura e onda del brano in ascolto: pesano, quindi le chiede il lettore quando servono
  def handle("wave", %{"id" => id}, socket) do
    with {:ok, id} <- Ecto.UUID.cast(id),
         {:ok, %Track{} = t} <-
           Track
           |> Ash.Query.filter(id == ^id)
           |> Ash.Query.select([:id, :grid, :wave, :peaks])
           |> Ash.read_one(actor: me(socket)) do
      {:reply, %{id: t.id, grid: t.grid, wave: t.wave, peaks: t.peaks || []}, socket}
    else
      _ -> {:reply, %{id: id, grid: nil, wave: nil, peaks: []}, socket}
    end
  end

  # Le onde in piccolo delle righe di una serata, tutte insieme: una colonna per battuta, circa mezzo KB a brano.
  # Chi non è mai stato analizzato ha solo l'ampiezza.
  def handle("waves", %{"ids" => ids}, socket) when is_list(ids) do
    ids = for id <- Enum.take(ids, 500), {:ok, uuid} <- [Ecto.UUID.cast(id)], do: uuid

    waves =
      if ids == [] do
        []
      else
        Track
        |> Ash.Query.filter(id in ^ids)
        |> Ash.Query.select([:id, :grid, :peaks])
        |> Ash.read!(actor: me(socket))
        |> Enum.map(fn t ->
          grid = t.grid && Map.take(t.grid, ~w(bpm first beat1 dur bars m))
          %{id: t.id, grid: grid, peaks: if(grid, do: [], else: t.peaks || [])}
        end)
      end

    {:reply, %{waves: waves}, socket}
  end

  # Il file caricato, con tag e copertina, per rifare i dati di un brano di prima: non conta come download
  def handle("source_url", %{"id" => id}, socket) do
    case get_track(id, socket) do
      {:ok, t} -> {:reply, %{url: A2N.Storage.url(t.file_key)}, socket}
      _ -> {:reply, %{}, socket}
    end
  end

  # Struttura, tinta e misure di copertina rifatte dal computer di uno dei due: valgono per tutti
  def handle("remake", %{"id" => id} = params, socket) do
    with {:ok, shape} <- A2N.Library.Shape.cast(params["shape"]),
         {:ok, %{grid: nil} = t} <- get_track(id, socket),
         attrs = Map.merge(shape, A2NWeb.Uploads.cover_sizes(params)),
         {:ok, _} <- Ash.update(t, attrs, action: :remake, actor: me(socket)) do
      {:reply, %{ok: true}, socket}
    else
      _ -> {:reply, %{ok: false}, socket}
    end
  end

  # Spazio usato nel bucket, per la scheda del profilo
  def handle("storage_usage", _params, socket) do
    u = A2N.Usage.summary()
    ctx = socket.assigns.ctx

    used = Map.new(u.people, &{&1.owner_id, &1})

    # Una riga per ognuno, anche a zero: la finestra ha già il posto per i loro numeri e non cambia altezza
    people =
      ctx.users
      |> Map.values()
      |> Enum.sort_by(&(&1.id != me(socket).id))
      |> Enum.map(fn user ->
        own = Map.get(used, user.id, %{bytes: 0, count: 0})

        %{
          name: A2NWeb.Present.user_name(user),
          color: A2NWeb.Present.user_color(user),
          bytes: own.bytes,
          count: own.count,
          me: user.id == me(socket).id
        }
      end)

    {:reply,
     %{
       total: u.total,
       free: u.free,
       trash: u.trash,
       other: u.other,
       cost: u.cost,
       people: people
     }, socket}
  end

  # Batch the initial playback links, then fetch the rest on demand.
  # Firmati sulla finestra di 20 minuti (sempre uguali, validi almeno 40 minuti); solo brani visibili.
  def handle("urls", %{"ids" => ids}, socket) when is_list(ids) do
    ids = for id <- Enum.take(ids, 500), {:ok, uuid} <- [Ecto.UUID.cast(id)], do: uuid

    urls =
      if ids == [] do
        %{}
      else
        Track
        |> Ash.Query.filter(id in ^ids)
        |> Ash.Query.select([:id, :file_key, :stream_key])
        |> Ash.read!(actor: me(socket))
        |> Map.new(&{&1.id, A2N.Storage.url(A2N.Storage.play_key(&1), stable: true)})
      end

    {:reply, %{urls: urls, at: A2N.Storage.window_start()}, socket}
  end

  # Brani che si mixano con quello in ascolto (lettore grande): libreria e lista personale
  def handle("mixable", %{"id" => id}, socket) do
    user = me(socket)

    case get_track(id, socket) do
      {:ok, t} ->
        tracks =
          (Queries.library(user) ++ Queries.mine(user))
          |> then(&A2N.Library.Mix.suggestions(t, &1))
          |> Enum.map(fn {c, _relation} -> A2NWeb.Present.track_map(c, socket.assigns.ctx) end)

        {:reply, %{id: t.id, tracks: tracks}, socket}

      _ ->
        {:reply, %{id: id, tracks: []}, socket}
    end
  end

  def handle("toggle_set", %{"id" => id}, socket) do
    with {:ok, t} <- get_track(id, socket),
         {:ok, t} <- Library.toggle_set(t, actor: me(socket)) do
      msg =
        cond do
          t.in_set ->
            "In set: non scade finché ci resta"

          t.scope != :shared ->
            "Tolto dal set: non scade"

          is_nil(t.expires_at) ->
            "Tolto dal set: resta protetto dalla serata"

          true ->
            days = ceil(DateTime.diff(t.expires_at, DateTime.utc_now()) / 86_400)
            "Tolto dal set: scade tra #{days} giorni"
        end

      {:noreply,
       socket
       |> toast(msg)
       |> push_event("track-updated", %{
         id: t.id,
         inSet: t.in_set,
         expiresAt: t.expires_at
       })}
    else
      # Il browser l'ha già acceso: con ok: false lo rimette com'era
      _ -> {:reply, %{ok: false}, toast(socket, "Non riesco a cambiare il set")}
    end
  end

  def handle("set_type", %{"id" => id, "type" => type}, socket) do
    with {:ok, type} <- Map.fetch(@types, type),
         {:ok, t} <- get_track(id, socket),
         {:ok, t} <- Library.set_track_type(t, type, actor: me(socket)) do
      {:noreply,
       socket
       |> toast("Spostato in " <> A2NWeb.A2NComponents.type_plural(type))
       |> push_event("track-updated", %{id: t.id, type: t.type})}
    else
      _ -> {:noreply, toast(socket, "Non riesco a cambiare il tipo")}
    end
  end

  def handle("trash", %{"id" => id}, socket) do
    with {:ok, t} <- get_track(id, socket),
         {:ok, _} <- Library.trash_track(t, actor: me(socket)) do
      {:noreply, toast(socket, "Spostato nel cestino: resta lì 7 giorni")}
    else
      _ -> {:noreply, toast(socket, "Non puoi eliminare questo brano")}
    end
  end

  def handle("share", %{"id" => id}, socket) do
    with {:ok, t} <- get_track(id, socket),
         {:ok, _} <- Library.share_track(t, actor: me(socket)) do
      {:noreply,
       toast(socket, "In libreria: lo vedete entrambi. Scade in 72 h se nessuno lo scarica")}
    else
      _ -> {:noreply, toast(socket, "Non riesco a metterlo in libreria")}
    end
  end

  def handle("propose", %{"id" => id} = params, socket) do
    note = params |> Map.get("note", "") |> String.trim() |> String.slice(0, 240)

    with {:ok, t} <- get_track(id, socket),
         {:ok, _} <-
           Library.propose_track(t, %{note: if(note == "", do: nil, else: note)},
             actor: me(socket)
           ) do
      {:noreply, toast(socket, "Proposta inviata: gli arriva una notifica")}
    else
      _ -> {:noreply, toast(socket, "Non riesco a proporlo")}
    end
  end

  def handle("edit_meta", %{"id" => id} = params, socket) do
    attrs =
      params
      |> Map.take(~w(title artist genre bpm key))
      |> Map.new(fn {k, v} -> {k, v |> to_string() |> String.trim() |> blank_to_nil()} end)

    with {:ok, t} <- get_track(id, socket),
         {:ok, t} <- Library.edit_track(t, attrs, actor: me(socket)) do
      {:noreply,
       socket
       |> toast("Info salvate")
       |> push_event("track-updated", %{
         id: t.id,
         title: t.title,
         artist: t.artist,
         bpm: t.bpm,
         key: t.key
       })}
    else
      _ -> {:noreply, toast(socket, "Controlla i campi: titolo obbligatorio, BPM tra 0 e 400")}
    end
  end

  def handle("restore", %{"id" => id}, socket) do
    with {:ok, t} <- get_track(id, socket),
         {:ok, _} <- Library.restore_track(t, actor: me(socket)) do
      {:noreply, toast(socket, "Ripristinato: ha di nuovo 72 ore")}
    else
      _ -> {:noreply, toast(socket, "Non riesco a ripristinarlo")}
    end
  end

  def handle("toggle_crate", %{"crate_id" => crate_id, "id" => id}, socket) do
    case find_item(crate_id, id, socket) do
      nil ->
        case Library.add_to_crate(crate_id, id, actor: me(socket)) do
          {:ok, _} ->
            {:reply, %{added: id}, toast(socket, "Aggiunto a " <> crate_name(crate_id, socket))}

          _ ->
            {:noreply, toast(socket, "Non riesco ad aggiungerlo")}
        end

      item ->
        Ash.destroy!(item, actor: me(socket))
        {:noreply, toast(socket, "Tolto da " <> crate_name(crate_id, socket))}
    end
  end

  def handle("remove_from_crate", %{"crate_id" => crate_id, "id" => id}, socket) do
    case find_item(crate_id, id, socket) do
      nil ->
        {:noreply, socket}

      item ->
        Ash.destroy!(item, actor: me(socket)) &&
          {:noreply, toast(socket, "Tolto da " <> crate_name(crate_id, socket))}
    end
  end

  def handle("create_crate", %{"name" => name} = params, socket) do
    scope = if params["scope"] == "personal", do: :personal, else: :shared

    case Library.create_crate(String.trim(name), %{scope: scope}, actor: me(socket)) do
      {:ok, crate} ->
        if id = params["track_id"] do
          Library.add_to_crate(crate.id, id, actor: me(socket))
          {:noreply, toast(socket, "Serata “#{crate.name}” creata con il brano")}
        else
          {:noreply,
           socket
           |> toast("Serata “#{crate.name}” creata")
           |> Phoenix.LiveView.push_navigate(to: "/crate/#{crate.id}")}
        end

      {:error, _} ->
        {:noreply, toast(socket, "Scrivi un nome di massimo 40 caratteri")}
    end
  end

  def handle("rename_crate", %{"id" => id, "name" => name}, socket) do
    with {:ok, crate} <- Ash.get(Crate, id, actor: me(socket)),
         {:ok, _} <- Library.rename_crate(crate, String.trim(name), actor: me(socket)) do
      {:noreply, toast(socket, "Nome salvato")}
    else
      _ -> {:noreply, toast(socket, "Non riesco a rinominarla")}
    end
  end

  # Immagine della serata: arriva già ritagliata e compressa dal browser (JPEG quadrato)
  def handle("crate_cover", %{"id" => id, "data" => data}, socket) when is_binary(data) do
    with {:ok, crate} <- Ash.get(Crate, id, actor: me(socket)),
         key when is_binary(key) <- A2NWeb.Uploads.store_image(data),
         {:ok, _} <- Ash.update(crate, %{cover_key: key}, action: :set_cover, actor: me(socket)) do
      {:reply, %{ok: true}, toast(socket, "Immagine della serata aggiornata")}
    else
      _ ->
        {:reply, %{ok: false},
         toast(socket, "Non riesco a salvare l'immagine: prova con un'altra")}
    end
  end

  # Torna il mosaico dei brani. Il file vecchio lo toglie la pulizia notturna (non è più usato).
  def handle("crate_cover_clear", %{"id" => id}, socket) do
    with {:ok, crate} <- Ash.get(Crate, id, actor: me(socket)),
         {:ok, _} <- Ash.update(crate, %{cover_key: nil}, action: :set_cover, actor: me(socket)) do
      {:noreply, toast(socket, "Immagine tolta")}
    else
      _ -> {:noreply, toast(socket, "Non riesco a toglierla")}
    end
  end

  def handle("delete_crate", %{"id" => id}, socket) do
    with {:ok, crate} <- Ash.get(Crate, id, actor: me(socket)),
         :ok <- Library.destroy_crate(crate, actor: me(socket)) do
      {:noreply,
       socket
       |> toast("Serata eliminata: i brani restano dove erano")
       |> Phoenix.LiveView.push_navigate(to: "/crate")}
    else
      _ -> {:noreply, toast(socket, "Non riesco a eliminarla")}
    end
  end

  def handle("crate_all_in_set", %{"id" => id}, socket) do
    case Queries.crate(id, me(socket)) do
      {:ok, crate} ->
        crate
        |> Queries.crate_tracks()
        |> Enum.filter(&(&1.scope == :shared and not &1.in_set))
        |> Enum.each(&Library.toggle_set(&1, actor: me(socket)))

        {:noreply, toast(socket, "Tutta la serata in set")}

      _ ->
        {:noreply, socket}
    end
  end

  def handle("add_tracks", %{"crate_id" => crate_id, "ids" => ids}, socket) when is_list(ids) do
    saved =
      Enum.filter(Enum.uniq(ids), fn id ->
        match?({:ok, _}, Library.add_to_crate(crate_id, id, actor: me(socket)))
      end)

    added = length(saved)

    msg =
      case added do
        0 -> "Non riesco ad aggiungere i brani. Riprova."
        1 -> "1 brano aggiunto a “#{crate_name(crate_id, socket)}”"
        n -> "#{n} brani aggiunti a “#{crate_name(crate_id, socket)}”"
      end

    {:reply, %{added: List.first(saved)}, toast(socket, msg)}
  end

  def handle("picker_data", %{"crate_id" => crate_id}, socket) do
    user = me(socket)

    {inside, last} =
      case Queries.crate(crate_id, user) do
        {:ok, crate} ->
          {Enum.map(crate.items, & &1.track_id), crate |> Queries.crate_tracks() |> List.last()}

        _ ->
          {[], nil}
      end

    # Come si mixa ogni brano con l'ultimo della scaletta: il selettore mette in cima quelli che reggono
    item = fn track ->
      level =
        case A2N.Library.Mix.transition(last, track) do
          {level, _, _} -> level
          nil -> nil
        end

      track |> A2NWeb.Present.pick_item() |> Map.put(:tx, level)
    end

    {:reply,
     %{
       lib: Enum.map(Queries.library(user), item),
       mine: Enum.map(Queries.mine(user), item),
       inside: inside,
       last: last && last.title
     }, socket}
  end

  def handle(
        "reorder",
        %{"crate_id" => id, "ids" => ids} = params,
        %{assigns: %{crate_id: id, tracks: tracks}} = socket
      )
      when is_list(ids) do
    before = params["before"] || Enum.map(tracks, & &1.id)

    case Queries.reorder_crate(id, ids, me(socket), before) do
      :ok ->
        by_id = Map.new(tracks, &{&1.id, &1})

        socket =
          if Enum.all?(ids, &Map.has_key?(by_id, &1)),
            do: A2NWeb.CrateLive.put_tracks(socket, Enum.map(ids, &Map.fetch!(by_id, &1))),
            else: A2NWeb.CrateLive.reload(socket)

        {:noreply, socket}

      {:error, reason} ->
        message =
          if reason == :conflict,
            do: "La scaletta è cambiata. Ho ricaricato l’ultimo ordine, riprova lo spostamento.",
            else: "Non ho potuto salvare l’ordine. Riprova."

        {:noreply,
         socket
         |> A2NWeb.CrateLive.reload()
         |> Phoenix.Component.update(:order_reset, &(&1 + 1))
         |> toast(message)}
    end
  end

  def handle("reorder", _, socket), do: {:noreply, socket}

  def handle("push_subscribe", %{"endpoint" => _, "p256dh" => _, "auth" => _} = params, socket) do
    case Library.subscribe_push(Map.take(params, ["endpoint", "p256dh", "auth"]),
           actor: me(socket)
         ) do
      {:ok, _} ->
        {:noreply,
         if(params["silent"],
           do: socket,
           else: toast(socket, "Notifiche attive su questo dispositivo")
         )}

      _ ->
        {:noreply, toast(socket, "Non riesco ad attivare le notifiche")}
    end
  end

  # Profilo. La risposta torna alla finestra, che resta aperta: gli errori vanno sotto il loro campo
  def handle("save_name", params, socket) do
    name = params["name"] |> to_string() |> String.trim()

    cond do
      name == "" -> refuse(socket, %{name: "Scrivi un nome."})
      String.length(name) > 30 -> refuse(socket, %{name: "Al massimo 30 caratteri."})
      true -> save_user(socket, :name, &rename(&1, name), "Nome salvato")
    end
  end

  def handle("save_password", params, socket) do
    current = to_string(params["current"])
    new = to_string(params["new"])

    errors =
      %{current: current_error(me(socket), current), new: new_error(new)}
      |> Map.reject(fn {_field, error} -> is_nil(error) end)

    if errors == %{},
      do: save_user(socket, :new, &change_password(&1, new), "Password cambiata"),
      else: refuse(socket, errors)
  end

  def handle(_event, _params, socket), do: {:noreply, socket}

  defp refuse(socket, errors), do: {:reply, %{ok: false, errors: errors}, socket}

  defp save_user(socket, field, save, message) do
    case save.(me(socket)) do
      {:ok, user} ->
        # Anche l'altro DJ vede subito il nome nuovo
        A2NWeb.Endpoint.broadcast("library:changed", "profile", %{})

        {:reply, %{ok: true, name: A2NWeb.Present.user_name(user)},
         socket
         |> Phoenix.Component.assign(:current_user, user)
         |> A2NWeb.Nav.load()
         |> toast(message)}

      _ ->
        refuse(socket, %{field => "Non riesco a salvare. Riprova."})
    end
  end

  defp current_error(_user, ""), do: "Scrivi la password che usi adesso."

  defp current_error(user, password),
    do: if(!password_ok?(user, password), do: "Non è la password giusta. Riprova.")

  defp new_error(""), do: "Scrivi la nuova password, almeno 10 caratteri."

  defp new_error(password) do
    case 10 - String.length(password) do
      1 -> "Troppo corta: manca 1 carattere."
      missing when missing > 1 -> "Troppo corta: mancano #{missing} caratteri."
      _ -> nil
    end
  end

  # Solo il proprio utente: le regole di Ash vietano le modifiche agli utenti, qui l'attore è sé stesso
  defp rename(%{name: name} = user, name), do: {:ok, user}

  defp rename(user, name),
    do: Ash.update(user, %{name: name}, action: :set_name, authorize?: false)

  defp change_password(user, password),
    do: Ash.update(user, %{password: password}, action: :set_password, authorize?: false)

  defp password_ok?(%{hashed_password: hash}, pw) when is_binary(hash) and is_binary(pw),
    do: Bcrypt.verify_pass(pw, hash)

  defp password_ok?(_, _), do: false

  # ---- utilità ----
  defp blank_to_nil(""), do: nil
  defp blank_to_nil(v), do: v

  def me(socket), do: socket.assigns.current_user
  def toast(socket, msg), do: push_event(socket, "toast", %{msg: msg})

  def get_track(id, socket) do
    case Ecto.UUID.cast(id) do
      {:ok, id} -> Ash.get(Track, id, actor: me(socket))
      :error -> {:error, :invalid}
    end
  end

  defp find_item(crate_id, track_id, socket) do
    CrateItem
    |> Ash.Query.filter(crate_id == ^crate_id and track_id == ^track_id)
    |> Ash.read_one!(actor: me(socket))
  end

  defp crate_name(id, socket) do
    case Enum.find(socket.assigns.nav.crates, &(&1.id == id)) do
      nil -> "crate"
      c -> c.name
    end
  end
end
