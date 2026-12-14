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

  def zip(conn, %{"id" => id}) do
    user = conn.assigns.current_user

    with false <- prefetch?(conn),
         {:ok, crate} <- Queries.crate(id, user),
         [_ | _] = tracks <- Queries.crate_tracks(crate) do
      folder = Zip.safe_name(crate.name, 80)
      width = tracks |> length() |> Integer.to_string() |> String.length() |> max(2)
      numbered = Enum.with_index(tracks, 1)

      entries =
        Enum.map(numbered, fn {t, i} ->
          {"#{folder}/#{file_name(t, i, width)}", track_stream(t, user)}
        end) ++
          [
            {"#{folder}/#{folder}.m3u8", playlist(crate, numbered, width)},
            {"#{folder}/Come importarla.txt", readme(crate)}
          ]

      conn =
        conn
        |> put_resp_content_type("application/zip", nil)
        |> put_resp_header(
          "content-disposition",
          A2N.Storage.content_disposition(folder <> ".zip")
        )
        |> put_resp_header("cache-control", "no-store")
        |> send_chunked(200)

      case Zip.write(entries, conn, fn data, conn -> chunk(conn, data) end) do
        {:ok, conn} ->
          conn

        {:error, reason} ->
          Logger.info("ZIP della crate #{crate.id} interrotto: #{inspect(reason)}")
          conn
      end
    else
      true -> send_resp(conn, 204, "")
      [] -> conn |> put_status(:not_found) |> text("La serata è vuota")
      _ -> conn |> put_status(:not_found) |> text("Serata non trovata")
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
  # Lo stream è pigro: il download si conta quando il brano entra davvero nel ZIP.
  defp track_stream(track, user) do
    body =
      Stream.resource(
        fn -> count_download(track, user) end,
        fn
          :go -> {[A2N.Storage.stream(track.file_key)], :done}
          :done -> {:halt, :done}
        end,
        fn _ -> :ok end
      )
      |> Stream.flat_map(& &1)

    if mp3?(track) do
      Id3.stream(body, %{
        title: track.title,
        artist: track.artist,
        genre: track.genre,
        bpm: track.bpm,
        key: track.key,
        comment: type_label(track)
      })
    else
      body
    end
  end

  defp count_download(track, user) do
    A2N.Library.download_track(track, actor: user)
    :go
  rescue
    _ -> :go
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

        ["#EXTINF:#{t.duration_s || -1},#{label}", name]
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
