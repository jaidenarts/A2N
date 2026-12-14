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
