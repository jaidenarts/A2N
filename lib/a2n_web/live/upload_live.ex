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
     "Subito per tutti e due. Scade in 72 h se nessuno lo scarica."},
    {:propose, "Proponi", "Gli arriva una notifica: lo ascolta e decide."},
    {:personal, "Solo per me", "Nella tua lista. Non scade."}
  ]

  @impl true
  def mount(_params, _session, socket) do
    {:ok,
     socket
     |> assign(page_title: "Carica", dest: :shared, note: "", done: [])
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
          <div>
            <label class="drop" id="drop" for="pick" tabindex="0" data-dropzone="box">
              <div class="ico"><.ic name="up" /></div>
              <strong><span class="d-only">Trascina qui i brani</span><span class="m-only">Scegli i file</span></strong>
              <small>MP3, WAV, AIFF, FLAC · titolo, BPM, tonalità e copertina letti dai tag</small>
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
          <aside class="dest" id="dest">
            <h3>Destinazione</h3>
            <p>Vale per tutti i brani pronti.</p>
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
                  <b>{if v == :propose, do: "Proponi a #{@other}", else: b}</b><span>{s}</span>
                </div>
              </button>
            </div>
            <label :if={@dest == :propose} class="pnote">
              <span>Nota per {@other} (facoltativa)</span>
              <textarea name="note" maxlength="240" placeholder="Es. Per la chiusura di sabato">{@note}</textarea>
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
          <div :if={@ready > 0} class="upbar" id="upbar">
            <span>
              {@ready} {if @ready > 1, do: "brani pronti", else: "brano pronto"}<br />
              {case @dest do
                :propose -> "Proposta a #{@other}"
                :personal -> "Solo per te"
                _ -> "Libreria condivisa"
              end}
            </span>
            <button class="cta" type="submit" disabled={@busy}>{if @dest == :propose,
              do: "Proponi",
              else: "Carica"}</button>
          </div>
        </form>
      </div>
    </Layouts.app>
    """
  end

  attr :entry, :map, required: true
  attr :meta, :map, required: true
  attr :errors, :list, required: true

  defp auto_note(meta) do
    case {meta["bpm_auto"], meta["tonality_auto"]} do
      {true, true} -> " · BPM e tonalità stimati dall’audio"
      {true, _} -> " · BPM stimati dall’audio"
      {_, true} -> " · Tonalità stimata dall’audio"
      _ -> ""
    end
  end

  defp file_row(assigns) do
    ~H"""
    <div class={["file", @errors != [] && "bad"]} data-up={@entry.ref}>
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

              @meta["title"] ->
                "#{Float.round(@entry.client_size / 1_048_576, 1)} MB · Dati letti dai tag#{auto_note(@meta)}"

              true ->
                "#{Float.round(@entry.client_size / 1_048_576, 1)} MB · Pronto"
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
        <input
          name={"f[#{@entry.ref}][title]"}
          value={@meta["title"]}
          placeholder="Titolo"
          aria-label="Titolo"
          autocomplete="off"
          data-1p-ignore
        />
        <input
          name={"f[#{@entry.ref}][artist]"}
          value={@meta["artist"]}
          placeholder="Artista"
          aria-label="Artista"
          autocomplete="off"
          data-1p-ignore
        />
        <input
          name={"f[#{@entry.ref}][bpm]"}
          value={@meta["bpm"]}
          placeholder="BPM"
          inputmode="decimal"
          aria-label="BPM"
          autocomplete="off"
          data-1p-ignore
        />
        <input
          name={"f[#{@entry.ref}][tonality]"}
          value={@meta["tonality"]}
          placeholder="Key"
          aria-label="Tonalità"
          autocomplete="off"
          data-1p-ignore
        />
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

  def handle_event("meta_shape", params, socket),
    do: {:noreply, Uploads.put_shape(socket, params)}

  def handle_event("validate", params, socket) do
    socket = assign(socket, :note, params["note"] || socket.assigns.note)

    socket =
      Enum.reduce(params["f"] || %{}, socket, fn {ref, fields}, acc ->
        case Enum.find(acc.assigns.uploads.audio.entries, &(&1.ref == ref)) do
          nil -> acc
          entry -> Enum.reduce(fields, acc, fn {f, v}, a -> Uploads.put_field(a, entry, f, v) end)
        end
      end)

    {:noreply, socket}
  end

  def handle_event("utype", %{"ref" => ref, "type" => type}, socket) do
    case Enum.find(socket.assigns.uploads.audio.entries, &(&1.ref == ref)) do
      nil -> {:noreply, socket}
      entry -> {:noreply, Uploads.put_field(socket, entry, "type", type)}
    end
  end

  def handle_event("cancel", %{"ref" => ref}, socket),
    do: {:noreply, cancel_upload(socket, :audio, ref)}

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
        {:ok, Uploads.create_track(socket, upload_meta, entry, dest, note)}
      end)

    ok = for {:ok, t} <- results, do: t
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
     |> assign(:metas, %{})
     |> TrackActions.toast(msg)}
  end

  def handle_event(event, params, socket), do: TrackActions.handle(event, params, socket)
end
