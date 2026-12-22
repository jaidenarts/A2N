defmodule A2NWeb.CrateLive do
  @moduledoc """
  Una crate (brand book, tavola 13): "Scarica tutta" in primo piano, "Copia tracklist" a portata,
  "Aggiungi brani" dalla libreria o dalla tua lista, file caricati direttamente dentro,
  scaletta riordinabile con la maniglia.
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
      curve: bpm_curve_points(tracks),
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
        class="page"
        data-dropzone="page"
        data-droptitle={"Rilascia per aggiungere a “#{@crate.name}”"}
        data-dropnote={
          if @crate.scope == :personal,
            do: "Vanno anche nella tua lista",
            else: "Vanno anche in libreria, condivisi con #{@other}"
        }
      >
        <.top_bar user={@me} search={false} />
        <%!-- Immagine della serata: tocchi e ne scegli un'altra. Senza immagine, il mosaico dei primi brani --%>
        <div class="chead">
          <button
            type="button"
            class="ccover"
            id="crate-cover"
            data-cratepic={@crate.id}
            data-hascover={Present.crate_cover_url(@crate) && "1"}
            aria-label="Cambia l'immagine della serata"
            title="Cambia immagine"
          >
            <.crate_cover :if={Present.crate_cover_url(@crate)} crate={@crate} eager />
            <span :if={!Present.crate_cover_url(@crate)} class="stack">
              <span :for={t <- mosaic(@tracks, @crate)}><.cover track={t} tag="span" eager /></span>
            </span>
            <span class="ccover-ed" aria-hidden="true"><.ic name="image" /></span>
          </button>
          <div class="chead-t">
            <form id="crate-date" phx-change="crate_date" class="cdate-f">
              <label class={[
                "cdate",
                @crate.date && "set",
                @crate_when in ["stasera", "domani"] && "soon"
              ]}>
                <span :if={!@crate.date}><.ic name="plus" />Data</span>
                <span :if={@crate.date} class="num">
                  {Present.crate_day(@crate.date)}{if @crate_when, do: " · #{@crate_when}"}
                </span>
                <input
                  type="date"
                  name="date"
                  value={@crate.date && Date.to_iso8601(@crate.date)}
                  aria-label="Giorno della serata"
                  data-datepick
                />
              </label>
            </form>
            <h1 class="h-display">{@crate.name}</h1>
            <p class="lede num">
              {length(@tracks)} {if length(@tracks) == 1, do: "brano", else: "brani"} · {if @length,
                do: "#{@length} · "}{if @crate.scope == :personal,
                do: "solo tua",
                else: "condivisa con #{@other}"}
            </p>
          </div>
        </div>
        <div class="crate-acts">
          <a
            :if={@tracks != [] && !@too_large}
            class="cta"
            id="crate-zip"
            href={~p"/crate/#{@crate.id}/export.zip?#{[v: @version]}"}
            download
            data-zipdl
            data-version={@version}
            data-crate-id={@crate.id}
            aria-describedby="crate-export"
            title="File ZIP con brani numerati in ordine e playlist M3U8"
          ><.ic name="dl" />Scarica la serata</a>
          <a :if={@too_large} class="cta" href={~p"/crate/#{@crate.id}/playlist.m3u8"} download>
            <.ic name="dl" />Scarica solo la playlist
          </a>
          <button
            class={if @tracks == [], do: "cta", else: "ghost"}
            data-addto={@crate.id}
            data-cratename={@crate.name}
            data-cratescope={@crate.scope}
          ><.ic name="plus" />Aggiungi brani</button>
          <button class="ghost" data-upcrate><.ic name="up" />Carica file</button>
          <button :if={@tracks != []} class="ghost" data-copy data-cratename={@crate.name}><.ic name="copy" />Copia tracklist</button>
          <button
            class="ib"
            data-cratemore={@crate.id}
            data-cratename={@crate.name}
            aria-haspopup="menu"
            aria-label="Altre azioni sulla serata"
          ><.ic name="more" /></button>
        </div>
        <p :if={@tracks != [] && !@too_large} class="crate-export num" id="crate-export">
          ZIP · {@audio_size}<span id="crate-last-request" phx-update="ignore"></span>
        </p>
        <.bpm_curve :if={@curve} curve={@curve} />
        <p :if={@too_large} class="crate-export num" role="status">
          {@audio_size}: troppo per uno ZIP (massimo 4 GiB). Dividi la serata o scarica solo la playlist.
        </p>
        <input
          type="file"
          id="pick"
          accept=".mp3,.wav,.aif,.aiff,.flac,.m4a"
          multiple
          class="upload-input"
          aria-label="Scegli i file audio"
        />
        <form id="crate-upload" phx-change="validate" class="upload-input">
          <.live_file_input
            upload={@uploads.audio}
            class="upload-input"
            aria-label="File audio da caricare"
          />
        </form>
        <div id={"order-#{@order_reset}"}>
          <div
            class="list sortable"
            id="list"
            data-crate={@crate.id}
            style="margin-top:28px"
            aria-describedby="sorthelp"
          >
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
              <span class="art"><span class="cover fb"></span></span>
              <div>
                <div class="tt">{e.client_name}</div>
                <div class="prog"><i style={"width:#{e.progress}%"}></i></div>
              </div>
            </div>
            <div :if={@tracks == [] and @uploading == []} class="empty cempty">
              <h3>Serata vuota</h3>
              <p>
                Aggiungi brani dalla libreria o dalla tua lista. {if @crate.scope == :personal,
                  do: "I file caricati qui vanno anche nella tua lista.",
                  else: "I file caricati qui entrano anche nella libreria condivisa con #{@other}."}
              </p>
            </div>
          </div>
        </div>
        <p class="sr" id="sorthelp">
          Trascina la maniglia a destra di un brano per cambiare l’ordine. Con la tastiera: frecce su e giù sulla maniglia.
        </p>
        <span class="sr" aria-live="polite" id="sortlive"></span>
        <label :if={@tracks != []} class="cdrop" for="pick" tabindex="0">
          <.ic name="up" />
          <span class="d-only"><b>Trascina qui i file</b>&nbsp;o clicca per caricarli direttamente in questa serata</span>
          <span class="m-only"><b>Carica file direttamente qui</b></span>
        </label>
      </div>
    </Layouts.app>
    """
  end

  attr :curve, :map, required: true

  # L'andamento della serata a colpo d'occhio: una linea coi BPM brano dopo brano.
  # Ai lati il primo e l'ultimo BPM, cioè i due capi della linea (minimo e massimo confondevano).
  defp bpm_curve(assigns) do
    ~H"""
    <div
      class="bpmline"
      role="img"
      aria-label={"Andamento dei BPM: da #{@curve.first} a #{@curve.last}, minimo #{@curve.min}, massimo #{@curve.max}"}
    >
      <span class="num">{@curve.first}</span>
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={@curve.points} />
      </svg>
      <span class="num">{@curve.last} BPM</span>
    </div>
    """
  end

  @doc "Punti della linea dei BPM (0–100 in orizzontale, 2–22 in verticale); nil con meno di tre brani col BPM."
  def bpm_curve_points(tracks) do
    bpms = for %{bpm: bpm} <- tracks, is_integer(bpm) and bpm > 0, do: bpm

    if length(bpms) >= 3 do
      {min, max} = Enum.min_max(bpms)
      span = max(max - min, 1)
      step = 100 / (length(bpms) - 1)

      points =
        bpms
        |> Enum.with_index()
        |> Enum.map_join(" ", fn {bpm, i} ->
          "#{Float.round(i * step, 1)},#{Float.round(22 - (bpm - min) / span * 20, 1)}"
        end)

      %{points: points, min: min, max: max, first: hd(bpms), last: List.last(bpms)}
    end
  end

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

  # Quattro riquadri: i primi brani (ripetendo il primo se sono meno di quattro)
  defp mosaic(tracks, crate) do
    first = List.first(tracks) || %{id: crate.id}

    for i <- 0..3,
        do: Enum.at(tracks, i) || if(tracks == [], do: %{id: "#{crate.id}#{i}"}, else: first)
  end
end
