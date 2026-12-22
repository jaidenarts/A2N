defmodule A2NWeb.CoverController do
  @moduledoc """
  `/cover/:id`: la copertina di un brano, con un indirizzo che non cambia mai.

  Prima le copertine erano link firmati del bucket, rifirmati a ogni aggiornamento della pagina:
  indirizzo sempre nuovo, quindi il browser le riscaricava ogni volta (lento, soprattutto sul
  telefono). Ora passano da qui una volta e poi restano nella cache del browser: il `?v=` cambia
  solo se cambia la copertina. Controlla che l'utente possa vedere il brano.

  Tre misure, con `?s=`: `s` la miniatura delle righe (256 px), `l` quella del lettore (fino a 1200),
  senza niente quella da 600. Se una misura manca (brani di prima) risponde quella da 600.

  Il file arriva dalla copia su disco della macchina (`A2N.Storage.FileCache`), non dal bucket a ogni
  richiesta: era il passaggio più lento (p95 446 ms nei log di produzione).
  """
  use A2NWeb, :controller

  # Il tipo è solo image/png o image/jpeg (scelto qui, non dall'utente), con nosniff; il contenuto
  # è la copertina salvata dal server sotto una chiave generata dal server.
  # sobelow_skip ["XSS.ContentType", "XSS.SendResp", "Traversal.SendFile"]
  def show(conn, %{"id" => id} = params) do
    serve(conn, A2N.Library.Track, id, fn track ->
      case params["s"] do
        "s" -> track.thumb_key || track.cover_key
        "l" -> track.art_key || track.cover_key
        _ -> track.cover_key
      end
    end)
  end

  @doc "`/crate-cover/:id`: l'immagine scelta per una serata, con gli stessi controlli."
  def crate(conn, %{"id" => id}), do: serve(conn, A2N.Library.Crate, id, & &1.cover_key)

  defp serve(conn, resource, id, pick) do
    user = conn.assigns.current_user

    with {:ok, id} <- Ecto.UUID.cast(id),
         {:ok, record} <- Ash.get(resource, id, actor: user),
         key when is_binary(key) and key != "" <- pick.(record),
         {:ok, path} <- A2N.Storage.FileCache.path(key) do
      conn
      |> put_resp_content_type(
        if(String.ends_with?(key, ".png"), do: "image/png", else: "image/jpeg"),
        nil
      )
      |> put_resp_header("cache-control", "private, max-age=31536000, immutable")
      |> put_resp_header("x-content-type-options", "nosniff")
      |> send_file(200, path)
    else
      _ -> send_resp(conn, 404, "")
    end
  end
end
