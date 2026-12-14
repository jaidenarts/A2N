defmodule A2NWeb.DownloadController do
  @moduledoc """
  `/download/:id`: controlla che l'utente possa vedere il brano, conta il download (riparte la
  finestra dei 21 giorni) e manda al file con un URL firmato che dura pochi minuti.
  """
  use A2NWeb, :controller

  # Il browser a volte precarica i link al passaggio del mouse: non è un download vero e non deve
  # contare (altrimenti il brano passa da 72 ore a 21 giorni senza che nessuno lo abbia scaricato)
  def show(conn, %{"id" => id} = params) do
    if prefetch?(conn), do: send_resp(conn, 204, ""), else: download(conn, params, id)
  end

  defp prefetch?(conn) do
    Enum.any?(["sec-purpose", "purpose", "x-moz", "x-purpose"], fn h ->
      conn |> get_req_header(h) |> Enum.any?(&String.contains?(String.downcase(&1), "prefetch"))
    end)
  end

  defp download(conn, _params, id) do
    user = conn.assigns[:current_user]

    with %{} <- user,
         {:ok, id} <- Ecto.UUID.cast(id),
         {:ok, track} <- Ash.get(A2N.Library.Track, id, actor: user),
         {:ok, track} <- A2N.Library.download_track(track, actor: user) do
      url =
        A2N.Storage.url(track.file_key,
          disposition: :attachment,
          filename: A2N.Storage.download_name(track)
        )

      if String.starts_with?(url, "http"),
        do: redirect(conn, external: url),
        else: redirect(conn, to: url)
    else
      nil -> redirect(conn, to: ~p"/sign-in")
      _ -> conn |> put_status(:not_found) |> text("Brano non trovato")
    end
  end
end

defmodule A2NWeb.FileController do
  @moduledoc """
  Solo in sviluppo (senza bucket): serve i file dalla cartella locale con un token firmato
  che scade, con supporto ai Range per poter spostarsi nel brano.
  """
  use A2NWeb, :controller

  # Il percorso viene da un token firmato dal server (non dall'utente) e resta dentro la cartella dei
  # file (Storage.local_path); il tipo è quello dell'estensione, con nosniff. In produzione, col bucket,
  # questa rotta non serve nessun file.
  # sobelow_skip ["XSS.ContentType", "Traversal.SendFile"]
  def show(conn, %{"token" => token}) do
    with :local <- A2N.Storage.adapter(),
         {:ok, %{k: key, d: disposition, f: filename}} <- A2N.Storage.verify_local_token(token),
         path = A2N.Storage.local_path(key),
         {:ok, %{size: size}} <- File.stat(path) do
      conn =
        conn
        |> put_resp_content_type(MIME.from_path(path), nil)
        |> put_resp_header("accept-ranges", "bytes")
        |> put_resp_header("x-content-type-options", "nosniff")
        |> put_resp_header("cache-control", "private, max-age=600")

      conn =
        if disposition == :attachment,
          do:
            put_resp_header(
              conn,
              "content-disposition",
              A2N.Storage.content_disposition(filename)
            ),
          else: conn

      case range(conn, size) do
        {first, last} ->
          conn
          |> put_resp_header("content-range", "bytes #{first}-#{last}/#{size}")
          |> send_file(206, path, first, last - first + 1)

        nil ->
          send_file(conn, 200, path)
      end
    else
      _ -> conn |> put_status(:not_found) |> text("File scaduto o non trovato")
    end
  end

  defp range(conn, size) do
    with ["bytes=" <> spec] <- get_req_header(conn, "range"),
         [a, b] <- String.split(spec, "-", parts: 2),
         {first, _} <- Integer.parse(a) do
      last =
        case Integer.parse(b) do
          {n, _} -> min(n, size - 1)
          :error -> size - 1
        end

      if first <= last, do: {first, last}, else: nil
    else
      _ -> nil
    end
  end
end
