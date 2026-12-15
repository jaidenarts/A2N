# This file is responsible for configuring your application
# and its dependencies with the aid of the Config module.
#
# This configuration file is loaded before any dependency and
# is restricted to this project.

# General application configuration
import Config

config :a2n,
  namespace: A2N,
  ecto_repos: [A2N.Repo],
  generators: [timestamp_type: :utc_datetime, binary_id: true],
  ash_domains: [A2N.Accounts, A2N.Library]

config :ash,
  allow_forbidden_field_for_relationships_by_default?: true,
  include_embedded_source_by_default?: false,
  show_keysets_for_all_actions?: false,
  default_page_type: :keyset,
  policies: [no_filter_static_forbidden_reads?: false],
  keep_read_action_loads_when_loading?: false,
  default_actions_require_atomic?: true,
  read_action_after_action_hooks_in_order?: true,
  bulk_actions_default_to_errors?: true,
  transaction_rollback_on_error?: true,
  default_string_length_count: :codepoints,
  redact_sensitive_values_in_errors?: true,
  known_types: [AshPostgres.Timestamptz, AshPostgres.TimestamptzUsec]

config :spark,
  formatter: [
    remove_parens?: true,
    "Ash.Resource": [
      section_order: [
        :authentication,
        :tokens,
        :postgres,
        :attributes,
        :relationships,
        :identities,
        :actions,
        :policies,
        :pub_sub
      ]
    ],
    "Ash.Domain": [section_order: [:resources]]
  ]

# Lavori pianificati: avvisi 24 h prima, cestino, cancellazione dopo 7 giorni (ogni ora al minuto 7)
config :a2n, Oban,
  engine: Oban.Engines.Basic,
  notifier: Oban.Notifiers.Postgres,
  repo: A2N.Repo,
  queues: [default: 5, push: 5, maintenance: 1],
  plugins: [
    {Oban.Plugins.Pruner, max_age: 7 * 24 * 3600},
    {Oban.Plugins.Cron,
     crontab: [
       {"7 * * * *", A2N.Workers.Lifecycle},
       {"41 2 * * *", A2N.Workers.Backup},
       {"23 4 * * *", A2N.Workers.Orphans}
     ]}
  ]

# File: client HTTP per S3/Tigris
config :ex_aws, http_client: ExAws.Request.Req, json_codec: Jason

# Configure the endpoint
config :a2n, A2NWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [
    formats: [html: A2NWeb.ErrorHTML, json: A2NWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: A2N.PubSub,
  live_view: [signing_salt: "Z2j49Bc0"]

# Configure LiveView
config :phoenix_live_view,
  # the attribute set on all root tags. Used for Phoenix.LiveView.ColocatedCSS.
  root_tag_attribute: "phx-r"

# Configure esbuild (the version is required)
config :esbuild,
  version: "0.25.4",
  a2n: [
    # --splitting: la prova del passaggio (rehearsal.js e dintorni) diventa un file a parte, scaricato
    # solo quando la apri; richiede i moduli ES (<script type="module"> nel layout)
    args:
      ~w(js/app.js --bundle --splitting --format=esm --target=es2022 --outdir=../priv/static/assets/js --external:/fonts/* --external:/images/* --alias:@=.),
    cd: Path.expand("../assets", __DIR__),
    env: %{"NODE_PATH" => [Path.expand("../deps", __DIR__), Mix.Project.build_path()]}
  ],
  # Il worker del time-stretch resta un file classico a sé: new Worker(url) senza type: "module"
  a2n_worker: [
    args: ~w(js/stretch_worker.js --bundle --target=es2022 --outdir=../priv/static/assets/js),
    cd: Path.expand("../assets", __DIR__)
  ],
  # Il CSS: esbuild unisce reset.css e a2n.css e aggiunge i prefissi che servono a Safari 16 e Chrome recenti
  a2n_css: [
    args:
      ~w(css/app.css --bundle --target=safari16,chrome111 --outdir=../priv/static/assets/css --external:/fonts/* --external:/images/*),
    cd: Path.expand("../assets", __DIR__)
  ]

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

# Import environment specific config. This must remain at the bottom
# of this file so it overrides the configuration defined above.
import_config "#{config_env()}.exs"
