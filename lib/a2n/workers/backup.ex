defmodule A2N.Workers.Backup do
  @moduledoc "Ogni notte (cron di Oban): copia del database nel bucket. Vedi `A2N.Backup`."
  use Oban.Worker, queue: :maintenance, max_attempts: 3

  @impl Oban.Worker
  def perform(_job) do
    case A2N.Backup.run() do
      {:ok, _key} -> :ok
      error -> error
    end
  end
end
