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
