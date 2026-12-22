defmodule A2NWeb.Uploads do
  @moduledoc """
  Caricamento dei brani, condiviso da "Carica" e dalle crate.

  Il browser legge i tag (titolo, artista, BPM, tonalità, copertina) e manda i dati con l'evento
  `meta`; il file viaggia con le upload di LiveView: in produzione direttamente nel bucket
  con un URL firmato, in sviluppo nella cartella locale.
  """
  import Phoenix.Component, only: [assign: 3, update: 3]
  import Phoenix.LiveView
  alias A2N.Library.Shape
  alias A2N.Storage

  # "audio/*" copre AIFF, FLAC e M4A: la libreria MIME conosce solo .mp3 e .wav come estensioni
  @accept ~w(audio/* .mp3 .wav)
  @max_size 400_000_000
  @max_cover 1_500_000

  def allow(socket, opts \\ []) do
    upload_opts =
      [accept: @accept, max_entries: 30, max_file_size: @max_size, auto_upload: true]
      |> then(fn o -> if p = opts[:progress], do: Keyword.put(o, :progress, p), else: o end)
      |> then(fn o -> if Storage.s3?(), do: Keyword.put(o, :external, &presign/2), else: o end)

    socket
    |> assign(:metas, %{})
    |> allow_upload(:audio, upload_opts)
  end

  def presign(entry, socket) do
    key = Storage.new_key("audio", entry.client_name)
    url = Storage.presigned_put(key, content_type(entry))
    {:ok, %{uploader: "S3Put", key: key, url: url}, socket}
  end

  def content_type(entry),
    do:
      if(entry.client_type in [nil, ""], do: "application/octet-stream", else: entry.client_type)

  def key(entry), do: "#{entry.client_name}|#{entry.client_size}"

  @doc "Dati letti dal browser (tag, copertina, colori)."
  def put_meta(socket, %{"key" => key} = params) do
    sources = %{
      "title" => if(params["title_tag"], do: "tag", else: "file"),
      "artist" => if(params["artist_tag"], do: "tag", else: "file"),
      "bpm" => "tag",
      "tonality" => "tag"
    }

    meta =
      params
      |> Map.take(
        ~w(title artist genre bpm tonality type cover thumb cover_bad palette tint duration analysis)
      )
      |> Map.update("cover", nil, &valid_cover/1)
      |> Map.update("thumb", nil, &valid_cover/1)
      |> Map.update("palette", nil, &valid_palette/1)
      |> Map.update("tint", nil, &Shape.tint/1)
      |> Map.put("sources", sources)

    socket
    |> update(:metas, &Map.put(&1, key, meta))
    |> check_dupe(key)
  end

  # ---- doppioni ----

  @doc "Prepara l'indice dei brani che l'utente vede, per l'avviso doppioni."
  def index_dupes(socket) do
    user = socket.assigns.current_user
    tracks = A2N.Library.Queries.library(user) ++ A2N.Library.Queries.mine(user)
    assign(socket, :dupe_index, A2N.Library.Dupes.index(tracks))
  end

  def add_dupes(socket, tracks) do
    if Map.has_key?(socket.assigns, :dupe_index),
      do: update(socket, :dupe_index, &A2N.Library.Dupes.add(&1, tracks)),
      else: socket
  end

  @doc """
  Controlla il file `key` ("nome|byte") con quello che si sa finora (tag, poi onda e durata) e mette
  nella sua scheda la frase da mostrare (`"dupe"`). Ritorna il socket.
  """
  def check_dupe(socket, key) do
    with %{dupe_index: index} <- socket.assigns,
         meta when is_map(meta) <- Map.get(socket.assigns.metas, key) do
      size = key |> String.split("|") |> List.last()
      found = A2N.Library.Dupes.find(index, Map.put(meta, "size", size))

      update(
        socket,
        :metas,
        &Map.update!(&1, key, fn m -> Map.put(m, "dupe", found && dupe_text(socket, found)) end)
      )
    else
      _ -> socket
    end
  end

  @doc "La frase per un doppione trovato (nil se non c'è)."
  def dupe(socket, key), do: get_in(socket.assigns, [:metas, key, "dupe"])

  defp dupe_text(socket, {e, reason}) do
    ctx = socket.assigns.ctx
    who = A2NWeb.Present.owner(%{owner_id: e.owner_id}, ctx)

    by =
      if e.owner_id == socket.assigns.current_user.id,
        do: "da te",
        else: "da " <> A2NWeb.Present.user_name(who)

    why =
      case reason do
        :same_file -> "È lo stesso file"
        :same_audio -> "Ha la stessa onda"
        :same_name -> "Stesso titolo e artista"
      end

    name = [e.artist, e.title] |> Enum.reject(&(&1 in [nil, ""])) |> Enum.join(" – ")
    "#{why} di “#{name}”, caricato #{by} #{A2NWeb.Present.ago(e.at)}."
  end

  def put_shape(socket, %{"key" => key} = params) do
    case socket.assigns.metas[key] do
      nil ->
        socket

      meta ->
        if meta["analysis"] == params["analysis"] do
          socket
          |> update(:metas, &Map.put(&1, key, merge_shape(meta, params)))
          |> check_dupe(key)
        else
          socket
        end
    end
  end

  @doc "Le stime completano solo i campi mancanti, mai quelli cancellati a mano."
  def merge_shape(meta, params) do
    guesses = [{"bpm", bpm_guess(params["bpm"])}, {"tonality", key_guess(params["tonality"])}]

    meta =
      Map.merge(meta, %{
        "peaks" => sanitize_peaks(params["peaks"]),
        "duration" => params["duration"] || meta["duration"],
        "shape" => valid_shape(params["shape"]),
        "art" => valid_cover(params["art"]),
        "analyzed" => true
      })

    Enum.reduce(guesses, meta, fn {field, value}, acc ->
      if value && acc[field] in [nil, ""] && get_in(acc, ["sources", field]) != "manual" do
        set_field(acc, field, value, "estimate")
      else
        acc
      end
    end)
  end

  @doc "Completa un brano già creato con i dati arrivati dopo (onda, durata, BPM e tonalità stimati)."
  def apply_shape(socket, track_id, meta) do
    user = socket.assigns.current_user

    with {:ok, track} <- Ash.get(A2N.Library.Track, track_id, actor: user) do
      peaks = sanitize_peaks(meta["peaks"])

      art = if track.cover_key && is_nil(track.art_key), do: store_cover(meta["art"])

      attrs =
        if(track.grid, do: %{}, else: meta["shape"] || %{})
        |> then(&if(art, do: Map.put(&1, :art_key, art), else: &1))
        |> then(
          &if(peaks != [] and track.peaks in [nil, []], do: Map.put(&1, :peaks, peaks), else: &1)
        )
        |> then(
          &if(track.duration_s in [nil, 0] and to_int(meta["duration"]),
            do: Map.put(&1, :duration_s, to_int(meta["duration"])),
            else: &1
          )
        )
        |> then(
          &if(
            is_nil(track.bpm) and get_in(meta, ["sources", "bpm"]) == "estimate" and
              to_int(meta["bpm"]),
            do: Map.put(&1, :bpm, to_int(meta["bpm"])),
            else: &1
          )
        )
        |> then(
          &if(
            is_nil(track.key) and get_in(meta, ["sources", "tonality"]) == "estimate" and
              present(meta["tonality"]),
            do: Map.put(&1, :key, present(meta["tonality"])),
            else: &1
          )
        )

      if attrs != %{}, do: Ash.update(track, attrs, action: :set_shape, actor: user)
    end

    socket
  end

  defp key_guess(v) when is_binary(v),
    do: if(A2N.Library.Mix.parse(v), do: String.upcase(v), else: nil)

  defp key_guess(_), do: nil

  defp bpm_guess(v) when is_number(v) and v >= 60 and v <= 200, do: round(v)
  defp bpm_guess(_), do: nil

  @doc "Modifiche a mano nei campi della riga (titolo, artista, BPM, tonalità)."
  def put_field(socket, entry, field, value) when field in ~w(title artist bpm tonality type) do
    k = key(entry)

    update(socket, :metas, fn metas ->
      Map.put(metas, k, set_field(Map.get(metas, k, %{}), field, value, "manual"))
    end)
  end

  def put_field(socket, _entry, _field, _value), do: socket

  defp set_field(meta, field, value, source) do
    meta
    |> Map.put(field, value)
    |> Map.update("sources", %{field => source}, &Map.put(&1, field, source))
  end

  def meta(socket, entry), do: Map.get(socket.assigns.metas, key(entry), %{})

  @doc """
  Crea il brano per un file già caricato. `destination`: :shared, :personal o :propose.
  Ritorna `{:ok, track}` o `{:error, motivo}`.
  """
  def create_track(socket, upload_meta, entry, destination, note \\ nil) do
    m = meta(socket, entry)

    file_key =
      case upload_meta do
        %{key: key} ->
          key

        %{path: path} ->
          key = Storage.new_key("audio", entry.client_name)
          :ok = Storage.put_local(key, path)
          key
      end

    shape = m["shape"] || %{}

    params = %{
      title: present(m["title"]) || Path.rootname(entry.client_name),
      artist: present(m["artist"]),
      genre: present(m["genre"]),
      bpm: to_int(m["bpm"]),
      key: present(m["tonality"]),
      type: to_type(m["type"]),
      duration_s: to_int(m["duration"]) || 0,
      size_bytes: entry.client_size,
      file_key: file_key,
      file_name: entry.client_name,
      content_type: content_type(entry),
      cover_key: store_cover(m["cover"]),
      thumb_key: store_cover(m["thumb"]),
      art_key: store_cover(m["art"]),
      tint: m["tint"],
      palette: if(m["cover"], do: m["palette"] || [], else: []),
      peaks: m["peaks"] || [],
      grid: shape[:grid],
      wave: shape[:wave],
      note: if(destination == :propose, do: present(note)),
      destination: destination
    }

    A2N.Library.upload_track(params, actor: socket.assigns.current_user)
  end

  def error_text(:too_large), do: "File troppo grande (massimo 400 MB)"
  def error_text(:not_accepted), do: "File illeggibile. Scegli un altro brano."
  def error_text(:too_many_files), do: "Troppi file insieme: massimo 30"
  def error_text(:external_client_failure), do: "Caricamento interrotto: riprova"
  def error_text(_), do: "Qualcosa non è andato: riprova"

  # ---- utilità ----
  defp valid_cover("data:image/" <> _ = url) when byte_size(url) <= @max_cover * 4 / 3 + 100,
    do: url

  defp valid_cover(_), do: nil

  defp valid_palette([a, b, c | _] = p) when is_binary(a) and is_binary(b) and is_binary(c) do
    p = Enum.take(p, 3)
    if Enum.all?(p, &(&1 =~ ~r/^#[0-9a-fA-F]{6}$/)), do: p, else: nil
  end

  defp valid_palette(_), do: nil

  defp valid_shape(params) do
    case Shape.cast(params) do
      {:ok, shape} -> shape
      :error -> nil
    end
  end

  @doc "Titolo normalizzato per riconoscere i doppioni."
  def norm(artist, title) do
    "#{artist} - #{title}" |> String.downcase() |> String.replace(~r/\s+/u, " ") |> String.trim()
  end

  @doc "Miniatura, copertina grande e tinta mandate dal browser per un brano già caricato: solo ciò che c'è."
  def cover_sizes(params) do
    %{
      thumb_key: store_cover(valid_cover(params["thumb"])),
      art_key: store_cover(valid_cover(params["art"])),
      tint: Shape.tint(params["tint"])
    }
    |> Map.reject(fn {_, v} -> is_nil(v) end)
  end

  @doc "Salva un'immagine (data URL jpeg/png, max 1,5 MB) nel bucket sotto covers/. Ritorna la chiave o nil."
  def store_image(data), do: store_cover(data)

  defp store_cover("data:image/" <> rest) do
    with [mime, b64] when mime in ["jpeg", "png"] <- String.split(rest, ";base64,", parts: 2),
         {:ok, bin} <- Base.decode64(b64),
         true <- byte_size(bin) <= @max_cover do
      ext = if mime == "png", do: ".png", else: ".jpg"
      key = Storage.new_key("covers", "cover" <> ext)

      case Storage.put_binary(key, bin, "image/" <> mime) do
        :ok -> key
        _ -> nil
      end
    else
      _ -> nil
    end
  end

  defp store_cover(_), do: nil

  defp sanitize_peaks(list) when is_list(list) do
    list |> Enum.take(400) |> Enum.map(&(&1 |> to_int() |> Kernel.||(0) |> max(0) |> min(100)))
  end

  defp sanitize_peaks(_), do: []

  defp present(nil), do: nil
  defp present(s) when is_binary(s), do: if(String.trim(s) == "", do: nil, else: String.trim(s))
  defp present(s), do: to_string(s)

  defp to_int(nil), do: nil
  defp to_int(n) when is_integer(n), do: n
  defp to_int(n) when is_float(n), do: round(n)

  defp to_int(s) when is_binary(s) do
    case Integer.parse(String.trim(s)) do
      {n, _} -> n
      :error -> nil
    end
  end

  defp to_type(t) when is_binary(t) do
    Enum.find(A2N.Library.Track.types(), :original, &(Atom.to_string(&1) == t))
  end

  defp to_type(_), do: :original
end
