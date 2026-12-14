defmodule A2NWeb.ExportController do
  @moduledoc """
  Esportazioni di una crate per la serata.

  - `/crate/:id/export.zip`: un unico ZIP con una cartella che porta il nome della crate. Dentro, i
    brani numerati nell'ordine della scaletta ("01 - Artista - Titolo.mp3"), con BPM, tonalità e
    titolo scritti nei tag degli MP3 (li leggono rekordbox e Serato), la playlist .m3u8 e due righe
    di istruzioni. Il ZIP si crea mentre si scarica: la macchina non tiene i file in memoria.
  - `/crate/:id/playlist.m3u8`: solo la playlist.

  Scaricare la crate conta come scaricare ogni brano (riparte la finestra dei 21 giorni).
  """
  use A2NWeb, :controller
  require Logger
  alias A2N.Export.{Id3, Zip}
  alias A2N.Library.Queries
  alias A2N.Storage

  def zip(conn, %{"id" => id} = params) do
    user = conn.assigns.current_user

    with false <- prefetch?(conn),
         {:ok, crate} <- Queries.crate(id, user),
         [_ | _] = tracks <- Queries.crate_tracks(crate),
         version = Zip.version(crate.name, tracks),
         true <- is_nil(params["v"]) or version == params["v"] or {:error, :stale},
         {:ok, folder, entries} <- prepare(crate, tracks) do
      conn =
        conn
        |> put_resp_content_type("application/zip", nil)
        |> put_resp_header(
          "content-disposition",
          Storage.content_disposition("#{folder} - #{version}.zip")
        )
        |> put_resp_header("cache-control", "no-store")
        |> send_chunked(200)

      case Zip.write(entries, conn, fn data, conn -> chunk(conn, data) end) do
        {:ok, conn} ->
          Enum.each(tracks, &count_download(&1, user))
          conn

        {:error, _} ->
          Logger.info("ZIP della serata #{crate.id} interrotto")
          conn
      end
    else
      true ->
        send_resp(conn, 204, "")

      [] ->
        conn |> put_status(:not_found) |> text("La serata è vuota")

      {:error, :stale} ->
        conn |> put_status(409) |> text("La scaletta è cambiata. Torna alla serata e riprova.")

      {:error, :too_large} ->
        conn
        |> put_status(413)
        |> text(
          "Lo ZIP supera il limite di 4 GiB. Dividi la scaletta in più serate o scarica soltanto la playlist."
        )

      {:error, {:missing, title}} ->
        conn
        |> put_status(409)
        |> text("File audio mancante per “#{title}”. Ricarica il brano o toglilo dalla scaletta.")

      {:error, :storage} ->
        conn
        |> put_status(503)
        |> text("Non riesco a verificare i file della serata. Riprova tra poco.")

      _ ->
        conn |> put_status(:not_found) |> text("Serata non trovata")
    end
  end

  defp prepare(crate, tracks) do
    folder = Zip.safe_name(crate.name, 80)
    width = max(2, String.length(Integer.to_string(length(tracks))))
    numbered = Enum.with_index(tracks, 1)
    audio = Enum.map(numbered, fn {t, i} -> {"#{folder}/#{file_name(t, i, width)}", t} end)

    extras = [
      {"#{folder}/#{folder}.m3u8", playlist(crate, numbered, width)},
      {"#{folder}/Come importarla.txt", readme(crate)}
    ]

    docs = Enum.map(extras, fn {name, bin} -> {name, byte_size(bin)} end)
    declared = Enum.map(audio, fn {name, t} -> {name, t.size_bytes || 0} end)

    with {:ok, _} <- Zip.check_size(declared ++ docs),
         {:ok, sizes} <- file_sizes(tracks),
         nil <- Enum.find(tracks, &(Map.get(sizes, &1.file_key, 0) <= 0)),
         actual = Enum.map(audio, fn {name, t} -> {name, sizes[t.file_key] + tag_margin(t)} end),
         {:ok, _} <- Zip.check_size(actual ++ docs) do
      entries = Enum.map(audio, fn {name, t} -> {name, track_stream(t)} end)
      {:ok, folder, entries ++ extras}
    else
      %{title: title} -> {:error, {:missing, title}}
      {:error, _} = error -> error
    end
  end

  # In remoto basta una lista paginata delle chiavi audio. Nessun download preventivo
  # e nessuna richiesta aggiuntiva per ogni singolo brano.
  # sobelow_skip ["Traversal.FileModule"]
  defp file_sizes(tracks) do
    case Storage.adapter() do
      :s3 ->
        {:ok, Map.new(Storage.objects("audio/"), &{&1.key, &1.size})}

      :local ->
        sizes =
          Map.new(tracks, fn track ->
            case File.stat(Storage.local_path(track.file_key)) do
              {:ok, %{type: :regular, size: size}} -> {track.file_key, size}
              _ -> {track.file_key, 0}
            end
          end)

        {:ok, sizes}
    end
  rescue
    _ -> {:error, :storage}
  end

  # Al massimo si aggiungono tutti i nuovi frame. Le due versioni ID3 usano codifiche diverse.
  defp tag_margin(track) do
    if mp3?(track) do
      info = tags(track)
      max(byte_size(Id3.rewrite(<<>>, info)), byte_size(Id3.rewrite(<<"ID3", 4, 0::48>>, info)))
    else
      0
    end
  end

  def m3u(conn, %{"id" => id}) do
    with {:ok, crate} <- Queries.crate(id, conn.assigns.current_user) do
      numbered = crate |> Queries.crate_tracks() |> Enum.with_index(1)
      filename = Zip.safe_name(crate.name, 80) <> ".m3u8"

      conn
      |> put_resp_content_type("audio/x-mpegurl")
      |> put_resp_header("content-disposition", A2N.Storage.content_disposition(filename))
      |> send_resp(200, playlist(crate, numbered, nil))
    else
      _ -> conn |> put_status(:not_found) |> text("Serata non trovata")
    end
  end

  # Il file del brano mentre arriva dal bucket; per gli MP3 con i dati di A2N nei tag.
  defp track_stream(track) do
    body = Stream.flat_map([track.file_key], &Storage.stream/1)
    if mp3?(track), do: Id3.stream(body, tags(track)), else: body
  end

  defp tags(track) do
    %{
      title: track.title,
      artist: track.artist,
      genre: track.genre,
      bpm: track.bpm,
      key: track.key,
      comment: type_label(track)
    }
  end

  defp count_download(track, user) do
    case A2N.Library.record_download(track.id, user) do
      {:ok, _} -> :ok
      {:error, :not_found} -> :ok
      {:error, _} -> Logger.warning("Conteggio ZIP non riuscito per il brano #{track.id}")
    end
  rescue
    _ -> Logger.warning("Conteggio ZIP non riuscito per il brano #{track.id}")
  end

  defp mp3?(track),
    do: String.downcase(Path.extname(track.file_name || track.file_key || "")) in [".mp3", ""]

  defp type_label(track), do: A2NWeb.A2NComponents.type_label(track.type)

  defp file_name(track, i, width) do
    num = i |> Integer.to_string() |> String.pad_leading(width, "0")
    ext = Path.extname(A2N.Storage.download_name(track))
    "#{num} - " <> Zip.safe_name(Path.rootname(A2N.Storage.download_name(track)), 150) <> ext
  end

  # Con `width` i nomi sono quelli del ZIP (numerati), senza quelli di "Scarica" brano per brano
  defp playlist(crate, numbered, width) do
    lines =
      Enum.flat_map(numbered, fn {t, i} ->
        name = if width, do: file_name(t, i, width), else: A2N.Storage.download_name(t)
        info = [t.bpm && "#{t.bpm} BPM", t.key] |> Enum.reject(&is_nil/1) |> Enum.join(" · ")

        label =
          Path.rootname(A2N.Storage.download_name(t)) <>
            if(info == "", do: "", else: " (#{info})")

        seconds = if (t.duration_s || 0) > 0, do: t.duration_s, else: -1
        ["#EXTINF:#{seconds},#{label}", name]
      end)

    Enum.join(["#EXTM3U", "#PLAYLIST:#{crate.name}" | lines], "\n") <> "\n"
  end

  defp readme(crate) do
    """
    #{crate.name} — scaricata da A2N

    I brani sono numerati nell'ordine della scaletta. Negli MP3 BPM, tonalità e titolo sono già nei tag;
    nel commento c'è la tonalità Camelot (es. "8A · 124 BPM").

    rekordbox: copia la cartella dove vuoi (anche sulla chiavetta), poi File > Importa > Importa playlist
    e scegli il file .m3u8. Trovi la playlist con lo stesso nome della serata.

    Serato DJ: trascina la cartella nel pannello delle crate a sinistra: diventa una crate di Serato con i brani
    in ordine. In alternativa trascina il file .m3u8.

    Traktor e VirtualDJ: importa il file .m3u8 come playlist.
    """
    |> String.replace("\n", "\r\n")
  end

  defp prefetch?(conn) do
    Enum.any?(["sec-purpose", "purpose", "x-moz", "x-purpose"], fn h ->
      conn |> get_req_header(h) |> Enum.any?(&String.contains?(String.downcase(&1), "prefetch"))
    end)
  end
end
