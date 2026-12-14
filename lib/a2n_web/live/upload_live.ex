defmodule A2NWeb.UploadLive do
  @moduledoc """
  Carica (brand book, tavola 12): trascina i file dal computer o sceglili dal telefono,
  controlla titolo, artista, immagine e destinazione, poi Carica o Proponi.
  """
  use A2NWeb, :live_view
  import A2NWeb.A2NComponents
  alias A2NWeb.{Present, TrackActions, Uploads}

  @dests [
    {:shared, "Libreria condivisa",
     "Per entrambi. Hai 72 ore per scaricarli, metterli in set o in una serata."},
    {:propose, "Proponi", "Li ascolta e decide quali aggiungere alla libreria."},
    {:personal, "Solo per me", "Nella tua lista privata, senza scadenza."}
  ]

  @impl true
  def mount(params, _session, socket) do
    dest = if params["dest"] == "personal", do: :personal, else: :shared

    {:ok,
     socket
     |> assign(page_title: "Carica", dest: dest, note: "", done: [], pending_shapes: %{})
     |> reload()
     |> Uploads.allow()}
  end

  # Brani già presenti, per avvisare dei doppioni prima di caricare (stesso file, stessa onda, stesso titolo)
  def reload(socket), do: Uploads.index_dupes(socket)

  @impl true
  def render(assigns) do
    assigns =
      assigns
      |> assign(:me, Present.owner(%{owner_id: assigns.current_user.id}, assigns.ctx))
      |> assign(:other, A2NWeb.LibraryLive.other_name(assigns.ctx, assigns.current_user))
      |> assign(:dests, @dests)
      |> assign(
        :ready,
        Enum.count(
          assigns.uploads.audio.entries,
          &(&1.done? and upload_errors(assigns.uploads.audio, &1) == [])
        )
      )
      |> assign(:busy, Enum.any?(assigns.uploads.audio.entries, &(not &1.done?)))

    ~H"""
    <Layouts.app
      flash={@flash}
      current_user={@current_user}
      nav={@nav}
      ctx={@ctx}
      active="carica"
      body_class="v-carica"
    >
      <div class="page">
        <.top_bar user={@me} search={false} />
        <h1 class="h-display">Carica</h1>
        <p class="lede">Scegli chi può ascoltare i brani.</p>
        <input
          type="file"
          id="pick"
          accept=".mp3,.wav,.aif,.aiff,.flac,.m4a"
          multiple
          class="upload-input"
        />
        <form id="upload-form" phx-change="validate" phx-submit="save" class="upgrid">
          <aside class="dest" id="dest">
            <h3>Destinazione dei brani</h3>
            <p>La scelta vale per tutti i file.</p>
            <div role="radiogroup" aria-label="Destinazione">
              <button
                :for={{v, b, s} <- @dests}
                type="button"
                class="opt"
                phx-click="dest"
                phx-value-dest={v}
                role="radio"
                aria-checked={to_string(@dest == v)}
              >
                <span class="dot"></span>
                <div>
                  <b>{if v == :propose, do: "Proponi a #{@other}", else: b}</b><span class="opt-detail">{s}</span>
                </div>
              </button>
            </div>
            <label :if={@dest == :propose} class="pnote">
              <span>Nota per {@other} (facoltativa)</span>
              <textarea
                name="note"
                maxlength="240"
                placeholder="0:42 · Ascolta il cambio dopo il break"
              >{@note}</textarea>
              <small>Inizia con minuti e secondi per scegliere da dove far partire l’ascolto.</small>
            </label>
            <button
              class="cta"
              style="width:100%;margin-top:8px"
              type="submit"
              disabled={@ready == 0 or @busy}
            >
              {cond do
                @busy -> "Carico…"
                @dest == :propose -> "Proponi" <> if(@ready > 1, do: " #{@ready} brani", else: "")
                true -> "Carica" <> if(@ready > 1, do: " #{@ready} brani", else: "")
              end}
            </button>
          </aside>
          <div class="up-files">
            <label class="drop" id="drop" for="pick" data-dropzone="box">
              <div class="ico"><.ic name="up" /></div>
              <strong><span class="d-only">Trascina qui i brani</span><span class="m-only">Scegli i file</span></strong>
              <small>MP3, WAV, AIFF, FLAC e M4A · Leggo i tag e la copertina quando ci sono.</small>
            </label>
            <.live_file_input upload={@uploads.audio} class="upload-input" />
            <p :for={err <- upload_errors(@uploads.audio)} class="err">{Uploads.error_text(err)}</p>
            <div class="files" id="files">
              <.file_row
                :for={entry <- @uploads.audio.entries}
                entry={entry}
                meta={Map.get(@metas, Uploads.key(entry), %{})}
                errors={upload_errors(@uploads.audio, entry)}
              />
              <div :for={d <- @done} class="file">
                <div class="hd">
                  <div class="art"><.cover track={d.track} /></div>
                  <div>
                    <div class="nm">{d.track.title}</div>
                    <div class="sz">{d.label}</div>
                  </div>
                  <span class="ok-dot"><.ic name="check" /></span>
                </div>
              </div>
            </div>
          </div>
          <div :if={@ready > 0} class="upbar" id="upbar">
            <button
              type="button"
              class="up-destination"
              data-change-dest
              aria-label="Cambia destinazione"
            >
              {@ready} {if @ready > 1, do: "brani pronti", else: "brano pronto"}<br />
              {case @dest do
                :propose -> "Proposta a #{@other}"
                :personal -> "Solo per te"
                _ -> "Libreria condivisa"
              end}
              <.ic name="down" />
            </button>
            <button class="cta" type="submit" disabled={@busy}>{if @dest == :propose,
              do: "Proponi",
              else: "Carica"}</button>
          </div>
        </form>
      </div>
    </Layouts.app>
    """
  end

  defp source(meta, field) do
    case {meta[field], get_in(meta, ["sources", field])} do
      {_, "manual"} -> "manuale"
      {value, _} when value in [nil, ""] -> "mancante"
      {_, "estimate"} -> "stima"
      {_, "file"} -> "nome file"
      {_, "tag"} -> "tag"
      _ -> ""
    end
  end

  attr :entry, :map, required: true
  attr :meta, :map, required: true
  attr :errors, :list, required: true

  defp file_row(assigns) do
    ~H"""
    <div
      class={["file", @errors != [] && "bad"]}
      data-up={@entry.ref}
      data-up-key={Uploads.key(@entry)}
    >
      <div class="hd">
        <div class="art">
          <div
            :if={@meta["cover"]}
            class="cover"
            style={"--cover:url('#{@meta["cover"]}') center/cover no-repeat"}
          >
          </div>
          <div :if={!@meta["cover"]} class="cover fb"></div>
        </div>
        <div>
          <div class="nm">{@entry.client_name}</div>
          <div class="sz num">
            {cond do
              @errors != [] ->
                Uploads.error_text(hd(@errors))

              !@entry.done? ->
                "#{Float.round(@entry.client_size / 1_048_576, 1)} MB · Carico… #{@entry.progress}%"

              true ->
                cover = if @meta["cover"], do: "Copertina dal file", else: "Immagine A2N"

                suffix =
                  if @meta["analysis"] && !@meta["analyzed"], do: " · Analisi in corso", else: ""

                "#{Float.round(@entry.client_size / 1_048_576, 1)} MB · #{cover}#{suffix}"
            end}
          </div>
        </div>
        <button
          type="button"
          class="ib"
          phx-click="cancel"
          phx-value-ref={@entry.ref}
          aria-label={"Togli #{@entry.client_name}"}
        ><.ic name="x" /></button>
      </div>
      <div :if={@errors == []} class="fields">
        <label :for={
          {field, label, limit} <- [
            {"title", "Titolo", 200},
            {"artist", "Artista", 200},
            {"bpm", "BPM", 3},
            {"tonality", "Tonalità", 8}
          ]
        }>
          <span>{label} <small>{source(@meta, field)}</small></span>
          <input
            name={"f[#{@entry.ref}][#{field}]"}
            value={@meta[field]}
            maxlength={limit}
            placeholder={if field == "tonality", do: "Es. 8A", else: label}
            inputmode={if field == "bpm", do: "numeric"}
            autocomplete="off"
            data-1p-ignore
          />
        </label>
      </div>
      <div :if={@errors == []} class="types" role="radiogroup" aria-label="Tipo">
        <button
          :for={{id, label, _plural, color} <- types()}
          type="button"
          class={["chip", (@meta["type"] || "original") == Atom.to_string(id) && "on"]}
          role="radio"
          aria-checked={to_string((@meta["type"] || "original") == Atom.to_string(id))}
          phx-click="utype"
          phx-value-ref={@entry.ref}
          phx-value-type={id}
          style={"--tc:#{color}"}
        >
          <i></i>{label}
        </button>
      </div>
      <div :if={@meta["dupe"]} class="dup" role="status">
        <b>Forse ce l’hai già.</b> {@meta["dupe"]} Se è un doppione, toglilo con la ×.
      </div>
      <div :if={@meta["cover_bad"]} class="warn">
        Copertina illeggibile: uso l’immagine di A2N. Il caricamento prosegue.
      </div>
      <div :if={!@entry.done? and @errors == []} class="prog">
        <i style={"width:#{@entry.progress}%"}></i>
      </div>
    </div>
    """
  end

  @impl true
  def handle_event("meta", params, socket), do: {:noreply, Uploads.put_meta(socket, params)}

  def handle_event("meta_shape", %{"key" => key} = params, socket) do
    # Lo stesso file può essere riselezionato mentre l'analisi precedente è ancora in coda.
    case Map.pop(socket.assigns.pending_shapes, {key, params["analysis"]}) do
      {nil, _} ->
        {:noreply, Uploads.put_shape(socket, params)}

      {{id, fields}, pending} ->
        {:noreply,
         socket
         |> assign(:pending_shapes, pending)
         |> Uploads.apply_shape(id, Uploads.merge_shape(fields, params))}
    end
  end

  def handle_event("validate", params, socket) do
    socket = assign(socket, :note, params["note"] || socket.assigns.note)

    # LiveView invia l'intero form. Solo il campo modificato ha precedenza su una stima in arrivo.
    case params["_target"] do
      ["f", ref, field] ->
        entry = Enum.find(socket.assigns.uploads.audio.entries, &(&1.ref == ref))
        value = get_in(params, ["f", ref, field])

        if entry && is_binary(value),
          do: {:noreply, Uploads.put_field(socket, entry, field, value)},
          else: {:noreply, socket}

      _ ->
        {:noreply, socket}
    end
  end

  def handle_event("utype", %{"ref" => ref, "type" => type}, socket) do
    case Enum.find(socket.assigns.uploads.audio.entries, &(&1.ref == ref)) do
      nil -> {:noreply, socket}
      entry -> {:noreply, Uploads.put_field(socket, entry, "type", type)}
    end
  end

  def handle_event("cancel", %{"ref" => ref}, socket) do
    entry = Enum.find(socket.assigns.uploads.audio.entries, &(&1.ref == ref))

    if entry do
      {:noreply,
       socket
       |> cancel_upload(:audio, ref)
       |> Phoenix.Component.update(:metas, &Map.delete(&1, Uploads.key(entry)))}
    else
      {:noreply, socket}
    end
  end

  def handle_event("dest", %{"dest" => dest}, socket) do
    {:noreply,
     assign(
       socket,
       :dest,
       Enum.find([:shared, :propose, :personal], :shared, &(Atom.to_string(&1) == dest))
     )}
  end

  def handle_event("save", params, socket) do
    note = params["note"] || socket.assigns.note
    dest = socket.assigns.dest

    results =
      consume_uploaded_entries(socket, :audio, fn upload_meta, entry ->
        {:ok, {Uploads.key(entry), Uploads.create_track(socket, upload_meta, entry, dest, note)}}
      end)

    # Si conservano solo i campi necessari all'analisi tardiva, senza tenere in memoria le copertine.
    pending =
      for {key, {:ok, track}} <- results,
          meta = Map.get(socket.assigns.metas, key, %{}),
          meta["analysis"] && !meta["analyzed"],
          into: socket.assigns.pending_shapes do
        {{key, meta["analysis"]}, {track.id, Map.take(meta, ~w(bpm tonality sources))}}
      end

    ok = for {_, {:ok, t}} <- results, do: t
    failed = length(results) - length(ok)

    label =
      case dest do
        :propose ->
          "Proposto a " <>
            A2NWeb.LibraryLive.other_name(socket.assigns.ctx, socket.assigns.current_user)

        :personal ->
          "Nella tua lista"

        _ ->
          "In libreria"
      end

    msg =
      cond do
        ok == [] ->
          "Non sono riuscito a caricare i brani: riprova"

        dest == :propose ->
          if(length(ok) > 1, do: "Proposte inviate", else: "Proposta inviata") <>
            ": gli arriva una notifica"

        length(ok) > 1 ->
          "#{length(ok)} brani caricati"

        true ->
          "Brano caricato"
      end

    msg = if failed > 0 and ok != [], do: msg <> " · #{failed} non riusciti", else: msg

    {:noreply,
     socket
     |> Uploads.add_dupes(ok)
     |> assign(:done, Enum.map(ok, &%{track: &1, label: label}) ++ socket.assigns.done)
     |> assign(:note, "")
     |> assign(:pending_shapes, pending)
     |> assign(:metas, %{})
     |> TrackActions.toast(msg)}
  end

  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
