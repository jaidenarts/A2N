defmodule A2NWeb.CrateLive do
  @moduledoc """
  Una serata: la fila delle sue copertine (sul Mac chi suona, in testa e largo), "Scarica" in primo piano, i
  brani in ordine. Si accende solo il dato che crea il problema col brano prima. File caricati direttamente dentro, scaletta riordinabile.
  """
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2N.Export.Zip
  alias A2N.Library
  alias A2N.Library.Queries
  alias A2NWeb.{Present, TrackActions, Uploads}

  @impl true
  def mount(%{"id" => id}, _session, socket) do
    socket =
      socket
      |> assign(crate_id: id, pending_shapes: %{}, order_reset: 0)
      |> Uploads.allow(progress: &handle_progress/3)
      |> Uploads.index_dupes()
      |> assign(:warned, MapSet.new())
      |> reload()

    case socket.assigns.crate do
      nil ->
        {:ok,
         socket |> put_flash(:error, "Questa serata non c'è più") |> push_navigate(to: ~p"/crate")}

      crate ->
        {:ok, assign(socket, :page_title, crate.name)}
    end
  end

  def reload(socket) do
    case Queries.crate(socket.assigns.crate_id, socket.assigns.current_user) do
      {:ok, crate} ->
        # La serata senza la sua scaletta: gli elementi contengono i brani, quindi toccando un brano
        # cambierebbe "la serata", che ogni riga riceve, e il server le rimanderebbe tutte
        # (258 KB con 100 brani per un tocco su "In set").
        socket
        |> assign(
          crate: %{crate | items: []},
          added_by: Map.new(crate.items, &{&1.track_id, &1.added_by_id})
        )
        |> put_tracks(Queries.crate_tracks(crate))

      _ ->
        assign(socket, crate: nil, tracks: [])
    end
  end

  @doc "La scaletta e tutto ciò che se ne ricava: si calcola quando cambia, non a ogni disegno."
  def put_tracks(socket, tracks) do
    bytes = Enum.reduce(tracks, 0, &((&1.size_bytes || 0) + &2))

    assign(socket,
      tracks: tracks,
      length: duration_label(tracks),
      version: Zip.version(socket.assigns.crate.name, tracks),
      audio_size: audio_size(bytes),
      too_large: bytes > Zip.max_bytes()
    )
  end

  @impl true
  def render(%{crate: nil} = assigns) do
    ~H"""
    <Layouts.app flash={@flash} current_user={@current_user} nav={@nav} ctx={@ctx} active="crate">
      <div class="page">
        <.empty title="Serata non trovata">Forse è stata eliminata.</.empty>
      </div>
    </Layouts.app>
    """
  end

  def render(assigns) do
    assigns =
      assigns
      |> assign(:me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))
      |> assign(:photo, Present.crate_cover_url(assigns.crate))
      |> assign(:crate_when, Present.crate_when(assigns.crate.date))
      |> assign(:other, A2NWeb.LibraryLive.other_name(assigns.ctx, assigns.current_user))
      |> assign(:uploading, Enum.reject(assigns.uploads.audio.entries, & &1.done?))

    ~H"""
    <Layouts.app
      flash={@flash}
      current_user={@current_user}
      nav={@nav}
      ctx={@ctx}
      active={"crate-#{@crate.id}"}
    >
      <div
        class="page crate"
        data-dropzone="page"
        data-droptitle={"Rilascia per aggiungere a “#{@crate.name}”"}
        data-dropnote={
          if @crate.scope == :personal,
            do: "Vanno anche nella tua lista",
            else: "Vanno anche in libreria, condivisi con #{@other}"
        }
      >
        <%!-- Sul Mac chi suona sta qui in testa, e nella barra in basso quando questa esce: li riempie stage.js --%>
        <section
          class="stage"
          id="stage"
          phx-update="ignore"
          data-any={@tracks != []}
          aria-label="In ascolto"
        >
        </section>
        <.strip crate={@crate} tracks={@tracks} id="strip" eager>
          <.link class="round back" navigate={~p"/crate"} aria-label="Torna alle serate"><.ic name="down" /></.link>
        </.strip>
        <header class="chead">
          <img :if={@photo} class="cphoto" src={@photo} alt="" decoding="async" />
          <h1 class="h-display">{@crate.name}</h1>
          <div class="when lede num">
            <form id="crate-date" phx-change="crate_date">
              <label class={["cdate", @crate_when in ["stasera", "domani"] && "soon"]}>
                <span>{if @crate.date,
                  do:
                    Present.crate_day(@crate.date) <>
                      if(@crate_when, do: ", " <> @crate_when, else: ""),
                  else: "Data da scegliere"}</span>
                <input
                  type="date"
                  name="date"
                  value={@crate.date && Date.to_iso8601(@crate.date)}
                  aria-label="Giorno della serata"
                  data-datepick
                />
              </label>
            </form>
            <span :if={@tracks != []}>{count(@tracks)}</span>
            <span :if={@length}>{@length}</span>
            <span :if={@crate.scope == :personal}>solo tua</span>
            <span :if={@tracks == [] and @crate.scope != :personal}>condivisa con {@other}</span>
          </div>
          <div :if={@tracks != []} class="acts">
            <a
              :if={!@too_large}
              class="cta"
              id="crate-zip"
              href={~p"/crate/#{@crate.id}/export.zip?#{[v: @version]}"}
              download
              data-version={@version}
              data-crate-id={@crate.id}
              title="File ZIP con i brani numerati in ordine e la playlist M3U8"
            ><.ic name="dl" /><span data-label>Scarica</span><span class="num">{@audio_size}</span></a>
            <a :if={@too_large} class="cta" href={~p"/crate/#{@crate.id}/playlist.m3u8"} download>
              <.ic name="dl" />Scarica la playlist
            </a>
            <button
              class="ghost"
              data-addto={@crate.id}
              data-cratename={@crate.name}
              data-cratescope={@crate.scope}
            ><.ic name="plus" />Aggiungi</button>
            <button class="ghost d-only" data-copy data-cratename={@crate.name}><.ic name="copy" />Copia tracklist</button>
            <.more_button crate={@crate} />
          </div>
          <p :if={@too_large} class="note num" role="status">
            {@audio_size} sono troppi per uno ZIP (massimo 4 GiB): dividi la serata o scarica solo la playlist.
          </p>
        </header>
        <input
          type="file"
          id="pick"
          accept=".mp3,.wav,.aif,.aiff,.flac,.m4a"
          multiple
          class="sr"
          tabindex="-1"
          aria-hidden="true"
        />
        <form id="crate-upload" phx-change="validate" class="sr">
          <.live_file_input upload={@uploads.audio} tabindex="-1" aria-hidden="true" />
        </form>
        <div class="sortbar" role="status">
          <p>Trascina i brani dalla maniglia.</p>
          <button type="button" class="ghost" data-sortdone>Fatto</button>
        </div>
        <div id={"order-#{@order_reset}"}>
          <div class="list sortable" id="list" data-crate={@crate.id} aria-describedby="sorthelp">
            <.track_row
              :for={
                {t, i, prev} <- Enum.zip([@tracks, Stream.iterate(0, &(&1 + 1)), [nil | @tracks]])
              }
              :key={t.id}
              track={t}
              ctx={@ctx}
              crate={@crate}
              prev={prev}
              added_by={@added_by[t.id]}
              eager={i < 8}
            />
            <div :for={e <- @uploading} :key={e.ref} class="row pending" data-up-key={Uploads.key(e)}>
              <span class="cover"></span>
              <div class="tx">
                <p class="tt">{e.client_name}</p>
                <div class="line"><i style={"transform:translateX(#{e.progress - 100}%)"}></i></div>
              </div>
            </div>
          </div>
        </div>
        <div :if={@tracks == [] and @uploading == []} class="empty">
          <h2>Qui ci vanno le copertine</h2>
          <p>
            Aggiungi i brani dalla libreria o carica i file. Ti segnalo i passaggi difficili man mano che la
            serata prende forma.
          </p>
          <div class="acts">
            <button
              class="cta"
              data-addto={@crate.id}
              data-cratename={@crate.name}
              data-cratescope={@crate.scope}
            ><.ic name="plus" />Aggiungi brani</button>
            <button class="ghost" data-upcrate><.ic name="up" />Carica file</button>
            <.more_button crate={@crate} />
          </div>
        </div>
        <p class="sr" id="sorthelp">
          Trascina la maniglia di un brano per cambiare l’ordine. Con la tastiera: frecce su e giù sulla maniglia.
        </p>
        <span class="sr" aria-live="polite" id="sortlive"></span>
        <div class="dock" id="dock" phx-update="ignore" role="region" aria-label="Lettore" hidden>
        </div>
      </div>
    </Layouts.app>
    """
  end

  attr :crate, :map, required: true

  defp more_button(assigns) do
    ~H"""
    <button
      class="ib"
      data-cratemore={@crate.id}
      data-cratename={@crate.name}
      aria-haspopup="menu"
      aria-expanded="false"
      aria-label="Altre azioni sulla serata"
    ><.ic name="more" /></button>
    """
  end

  @doc "\"14 brani\", \"1 brano\", \"nessun brano\"."
  def count([]), do: "nessun brano"
  def count([_]), do: "1 brano"
  def count(tracks), do: "#{length(tracks)} brani"

  defp audio_size(0), do: "dimensione da verificare"
  defp audio_size(bytes) when bytes < 1_000_000, do: "#{ceil(bytes / 1000)} KB"
  defp audio_size(bytes) when bytes < 1_000_000_000, do: "#{round(bytes / 1_000_000)} MB"
  defp audio_size(bytes), do: "#{Float.round(bytes / 1_000_000_000, 2)} GB"

  defp duration_label([]), do: nil

  defp duration_label(tracks) do
    {known, missing} = Enum.split_with(tracks, &(is_integer(&1.duration_s) and &1.duration_s > 0))
    total = length_label(Enum.reduce(known, 0, &(&1.duration_s + &2)))

    case {total, length(missing)} do
      {nil, _} -> "durata da verificare"
      {total, 0} -> total
      {total, 1} -> "#{total} + 1 durata mancante"
      {total, n} -> "#{total} + #{n} durate mancanti"
    end
  end

  @doc "Durata della scaletta: \"meno di un minuto\", \"1 minuto\", \"42 minuti\", \"1 h 25 min\"."
  def length_label(0), do: nil
  def length_label(secs) when secs < 60, do: "meno di un minuto"

  def length_label(secs) do
    case round(secs / 60) do
      1 -> "1 minuto"
      m when m < 60 -> "#{m} minuti"
      m when rem(m, 60) == 0 -> "#{div(m, 60)} h"
      m -> "#{div(m, 60)} h #{rem(m, 60)} min"
    end
  end

  # Ogni file appena caricato diventa un brano e finisce nella crate
  def handle_progress(:audio, entry, socket) do
    if entry.done? do
      crate = socket.assigns.crate
      dest = if crate.scope == :personal, do: :personal, else: :shared

      result =
        consume_uploaded_entry(socket, entry, fn upload_meta ->
          {:ok, Uploads.create_track(socket, upload_meta, entry, dest)}
        end)

      key = Uploads.key(entry)
      meta = Uploads.meta(socket, entry)
      socket = Phoenix.Component.update(socket, :metas, &Map.delete(&1, key))

      socket =
        case result do
          {:ok, track} ->
            message =
              case Library.add_to_crate(crate.id, track.id, actor: socket.assigns.current_user) do
                {:ok, _} ->
                  "“#{track.title}” caricato in “#{crate.name}”"

                _ ->
                  "“#{track.title}” caricato, ma non aggiunto alla serata. Riprova con Aggiungi brani."
              end

            socket
            |> Uploads.add_dupes([track])
            |> remember_analysis(key, meta, track.id)
            |> TrackActions.toast(message)

          _ ->
            TrackActions.toast(socket, "Non sono riuscito a caricare #{entry.client_name}")
        end

      {:noreply, reload(socket)}
    else
      {:noreply, socket}
    end
  end

  # Un nuovo file può avere lo stesso nome e la stessa dimensione del precedente.
  defp remember_analysis(socket, key, meta, id) do
    if meta["analysis"] && !meta["analyzed"] do
      pending = {id, Map.take(meta, ~w(bpm tonality sources))}

      Phoenix.Component.update(
        socket,
        :pending_shapes,
        &Map.put(&1, {key, meta["analysis"]}, pending)
      )
    else
      socket
    end
  end

  @impl true
  def handle_event("meta", %{"key" => key} = params, socket),
    do: {:noreply, socket |> Uploads.put_meta(params) |> warn_dupe(key)}

  def handle_event("meta_shape", %{"key" => key} = params, socket) do
    case Map.pop(socket.assigns.pending_shapes, {key, params["analysis"]}) do
      {nil, _} ->
        {:noreply, socket |> Uploads.put_shape(params) |> warn_dupe(key)}

      {{id, fields}, pending} ->
        {:noreply,
         socket
         |> assign(:pending_shapes, pending)
         |> Uploads.apply_shape(id, Uploads.merge_shape(fields, params))
         |> reload()}
    end
  end

  def handle_event("validate", _params, socket), do: {:noreply, socket}

  # Il campo data vuoto (iPhone: "Cancella") toglie la data
  def handle_event("crate_date", %{"date" => value}, socket) do
    date =
      case Date.from_iso8601(value || "") do
        {:ok, d} -> d
        _ -> nil
      end

    case Ash.update(socket.assigns.crate, %{date: date},
           action: :set_date,
           actor: socket.assigns.current_user
         ) do
      {:ok, _} -> {:noreply, reload(socket)}
      _ -> {:noreply, TrackActions.toast(socket, "Non riesco a salvare la data")}
    end
  end

  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)

  # Nelle crate il brano nasce appena finisce l'upload: l'avviso doppione arriva come messaggio (una volta)
  defp warn_dupe(socket, key) do
    case Uploads.dupe(socket, key) do
      nil ->
        socket

      text ->
        if MapSet.member?(socket.assigns.warned, key) do
          socket
        else
          name = key |> String.split("|") |> hd()

          socket
          |> Phoenix.Component.update(:warned, &MapSet.put(&1, key))
          |> TrackActions.toast(
            "“#{name}”: forse ce l’hai già. #{text} Se è un doppione, toglilo dalla serata."
          )
        end
    end
  end
end
