defmodule A2N.Release do
  @moduledoc """
  Comandi per la produzione (dentro la release su Fly, senza Mix):

      /app/bin/a2n eval "A2N.Release.migrate()"
      /app/bin/a2n eval 'A2N.Release.dj("andrea@example.com", "Andrea", "password")'
      /app/bin/a2n eval 'A2N.Release.cors("https://a2n.fly.dev")'
  """
  @app :a2n

  def migrate do
    load_app()

    for repo <- Application.fetch_env!(@app, :ecto_repos) do
      {:ok, _, _} = Ecto.Migrator.with_repo(repo, &Ecto.Migrator.run(&1, :up, all: true))
    end
  end

  def rollback(repo, version) do
    load_app()
    {:ok, _, _} = Ecto.Migrator.with_repo(repo, &Ecto.Migrator.run(&1, :down, to: version))
  end

  @doc "Crea l'account di un DJ, o ne cambia nome e password se esiste già."
  def dj(email, name, password) do
    start_app()
    create_dj(email, name, password)
  end

  def create_dj(email, name, password) do
    require Ash.Query

    existing =
      A2N.Accounts.User
      |> Ash.Query.filter(email == ^email)
      |> Ash.read_one!(authorize?: false)

    if existing do
      with {:ok, user} <-
             Ash.update(existing, %{name: name}, action: :set_name, authorize?: false) do
        Ash.update(user, %{password: password}, action: :set_password, authorize?: false)
      end
    else
      Ash.create(A2N.Accounts.User, %{email: email, name: name, password: password},
        action: :create_dj,
        authorize?: false
      )
    end
  end

  @doc "Copia del database adesso (oltre a quella di ogni notte)."
  def backup do
    start_app()
    A2N.Backup.run()
  end

  @doc "Le copie nel bucket."
  def backups do
    start_app()
    A2N.Backup.list()
  end

  @doc "Ripristina una copia. Con `replace: true` sostituisce tutto (attenzione: cancella i dati attuali)."
  def restore(key, opts \\ []) do
    start_app()
    A2N.Backup.restore(key, opts)
  end

  @doc "CORS del bucket: il browser può caricare (PUT) e ascoltare (GET) dal dominio dell'app."
  def cors(origin) do
    start_app()
    bucket = A2N.Storage.bucket()

    rules = [
      %{
        allowed_origins: [origin],
        allowed_methods: ["GET", "PUT", "HEAD"],
        allowed_headers: ["*"],
        exposed_headers: ["ETag"],
        max_age_seconds: 3600
      }
    ]

    case ExAws.S3.put_bucket_cors(bucket, rules) |> ExAws.request() do
      {:ok, _} -> :ok
      {:error, e} -> {:error, e}
    end
  end

  defp load_app do
    Application.ensure_all_started(:ssl)
    Application.load(@app)
  end

  defp start_app do
    load_app()
    Application.ensure_all_started(@app)
  end
end
