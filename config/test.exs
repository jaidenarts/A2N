import Config

# Configure your database
#
# The MIX_TEST_PARTITION environment variable can be used
# to provide built-in test partitioning in CI environment.
# Run `mix help test` for more information.
config :a2n, A2N.Repo,
  username: "postgres",
  password: "postgres",
  hostname: "localhost",
  port: 5433,
  database: "a2n_test#{System.get_env("MIX_TEST_PARTITION")}",
  pool: Ecto.Adapters.SQL.Sandbox,
  pool_size: System.schedulers_online() * 2

# We don't run a server during test. If one is required,
# you can enable the server option below.
config :a2n, A2NWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: 4002],
  secret_key_base: "53Mpgxj+olWewIaGbfdWjEuYC3dCobm5yRA7iF1p8w434G1A1F7S/gNQUWNFOaGW",
  server: false

# Print only warnings and errors during test
config :logger, level: :warning

# Initialize plugs at runtime for faster test compilation
config :phoenix, :plug_init_mode, :runtime

# Enable helpful, but potentially expensive runtime checks
config :phoenix_live_view,
  enable_expensive_runtime_checks: true

# Sort query params output of verified routes for robust url comparisons
config :phoenix,
  sort_verified_routes_query_params: true

config :a2n,
  token_signing_secret: "ozQqMNw36lnPm1sJyXlfzwzgX2R5dQku0bfqKF4qiyB/BQ3F2q095FZrkyw42R/Z"

config :a2n, Oban, testing: :manual
config :a2n, A2N.Storage, local_root: Path.expand("../tmp/test_storage", __DIR__)
config :a2n, A2N.Storage.FileCache, dir: Path.expand("../tmp/test_file_cache", __DIR__)
config :bcrypt_elixir, log_rounds: 1
config :ash, disable_async?: true
