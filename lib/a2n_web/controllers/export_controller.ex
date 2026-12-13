defmodule A2NWeb.ExportController do
  @moduledoc """
  Playlist M3U di una crate, nell'ordine della scaletta. I nomi dei file sono gli stessi di
  "Scarica tutta": metti la playlist nella stessa cartella dei brani e importala in rekordbox,
  Serato, Traktor o VirtualDJ.
  """
  use A2NWeb, :controller
  alias A2N.Library.Queries

  def m3u(conn, %{"id" => id}) do
    with {:ok, crate} <- Queries.crate(id, conn.assigns.current_user) do
      lines =
        crate
        |> Queries.crate_tracks()
        |> Enum.flat_map(fn t ->
          name = A2N.Storage.download_name(t)
          ["#EXTINF:#{t.duration_s || -1},#{Path.rootname(name)}", name]
        end)

      body = Enum.join(["#EXTM3U", "#PLAYLIST:#{crate.name}" | lines], "\n") <> "\n"
      filename = String.replace(crate.name, ~r{[/\\:*?"<>|]}, "") <> ".m3u8"

      conn
      |> put_resp_content_type("audio/x-mpegurl")
      |> put_resp_header("content-disposition", A2N.Storage.content_disposition(filename))
      |> send_resp(200, body)
    else
      _ -> conn |> put_status(:not_found) |> text("Crate non trovata")
    end
  end
end
