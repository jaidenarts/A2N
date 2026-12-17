defmodule A2NWeb.Security do
  @moduledoc """
  Intestazioni di sicurezza (CSP esplicita) e controllo d'accesso per le rotte non LiveView.
  La CSP permette: immagini/audio dal bucket Tigris, data: per le copertine lette dai tag. Il font è servito dall'app.
  """

  @behaviour Plug

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(conn, _opts), do: Plug.Conn.merge_resp_headers(conn, headers())

  def headers do
    storage = storage_origin()

    csp =
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self'",
        "img-src 'self' data: blob: #{storage}",
        "media-src 'self' blob: #{storage}",
        "connect-src 'self' #{storage} wss:",
        "worker-src 'self'",
        "manifest-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'"
      ]
      |> Enum.join("; ")

    %{
      "content-security-policy" => csp,
      "referrer-policy" => "same-origin",
      "permissions-policy" => "camera=(), microphone=(), geolocation=()"
    }
  end

  @doc "Origine del bucket per il preconnect (nil senza bucket, cioè in sviluppo coi file locali)."
  def storage_preconnect do
    if A2N.Storage.s3?() do
      uri = URI.parse(System.get_env("AWS_ENDPOINT_URL_S3") || "https://fly.storage.tigris.dev")
      "#{uri.scheme}://#{uri.host}"
    end
  end

  # https://*.fly.storage.tigris.dev e l'endpoint S3 configurato
  defp storage_origin do
    case System.get_env("AWS_ENDPOINT_URL_S3") do
      nil -> "https://*.tigris.dev https://*.storage.dev"
      url -> "#{String.trim_trailing(url, "/")} https://*.#{URI.parse(url).host}"
    end
  end

  defmodule RequireUser do
    @moduledoc false
    import Plug.Conn
    import Phoenix.Controller

    def init(opts), do: opts

    def call(conn, _opts) do
      if conn.assigns[:current_user] do
        conn
      else
        conn |> redirect(to: "/sign-in") |> halt()
      end
    end
  end

  defmodule LoginThrottle do
    @moduledoc """
    Limita i tentativi di accesso: 10 ogni 5 minuti per indirizzo IP (dietro Fly usa fly-client-ip).
    """
    import Plug.Conn

    @table :a2n_login_throttle
    @limit 10
    @window 300
    @path "/auth/user/password/sign_in"

    def init(opts), do: opts

    def setup do
      if :ets.whereis(@table) == :undefined,
        do: :ets.new(@table, [:named_table, :public, :set, write_concurrency: true])

      :ok
    end

    def call(%Plug.Conn{method: "POST", request_path: @path} = conn, _opts) do
      setup()
      key = {client_ip(conn), div(System.system_time(:second), @window)}
      count = :ets.update_counter(@table, key, {2, 1}, {key, 0})

      if count > @limit do
        conn
        |> Phoenix.Controller.put_flash(:error, "Troppi tentativi: riprova tra qualche minuto")
        |> Phoenix.Controller.redirect(to: "/sign-in")
        |> halt()
      else
        conn
      end
    end

    def call(conn, _opts), do: conn

    defp client_ip(conn) do
      case get_req_header(conn, "fly-client-ip") do
        [ip | _] -> ip
        _ -> conn.remote_ip |> :inet.ntoa() |> to_string()
      end
    end
  end
end
