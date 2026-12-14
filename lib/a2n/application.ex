defmodule A2N.Application do
  # See https://elixir.hexdocs.pm/Application.html
  # for more information on OTP Applications
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    A2NWeb.Security.LoginThrottle.setup()

    # Errori del server su Sentry, solo se è configurato (SENTRY_DSN in produzione)
    if Application.get_env(:sentry, :dsn) do
      :logger.add_handler(:a2n_sentry, Sentry.LoggerHandler, %{
        config: %{
          capture_metadata: [:request_id],
          rate_limiting: [max_events: 20, interval: 60_000]
        }
      })
    end

    children = [
      A2NWeb.Telemetry,
      A2N.Repo,
      {DNSCluster, query: Application.get_env(:a2n, :dns_cluster_query) || :ignore},
      {Phoenix.PubSub, name: A2N.PubSub},
      {Oban, Application.fetch_env!(:a2n, Oban)},
      {AshAuthentication.Supervisor, otp_app: :a2n},
      # Start to serve requests, typically the last entry
      A2NWeb.Endpoint
    ]

    # See https://elixir.hexdocs.pm/Supervisor.html
    # for other strategies and supported options
    opts = [strategy: :one_for_one, name: A2N.Supervisor]
    Supervisor.start_link(children, opts)
  end

  # Tell Phoenix to update the endpoint configuration
  # whenever the application is updated.
  @impl true
  def config_change(changed, _new, removed) do
    A2NWeb.Endpoint.config_change(changed, removed)
    :ok
  end
end
