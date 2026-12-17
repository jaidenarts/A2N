defmodule A2N.Workers.Lifecycle do
  @moduledoc """
  Gira ogni ora (cron di Oban):
    1. avvisa 24 ore prima della scadenza;
    2. sposta nel cestino i brani scaduti;
    3. dopo 7 giorni di cestino cancella i file dal bucket e il brano dal database.
  """
  use Oban.Worker, queue: :maintenance, max_attempts: 3
  require Ash.Query
  alias A2N.Library.{Lifecycle, Track}

  @impl Oban.Worker
  def perform(_job) do
    now = DateTime.utc_now()
    warn_expiring(now)
    expire(now)
    purge(now)
    :ok
  end

  def warn_expiring(now) do
    limit = DateTime.add(now, Lifecycle.warning_window(), :second)

    Track
    |> Ash.Query.filter(
      scope == :shared and is_nil(trashed_at) and is_nil(warned_at) and
        not is_nil(expires_at) and expires_at > ^now and expires_at <= ^limit
    )
    |> process(:mark_warned)
  end

  def expire(now) do
    Track
    |> Ash.Query.filter(
      scope == :shared and is_nil(trashed_at) and not is_nil(expires_at) and expires_at <= ^now
    )
    |> process(:expire)
  end

  # La scadenza può cambiare durante il job. Lettura, aggiornamento e accodamento
  # degli avvisi devono riferirsi alla stessa scadenza anche con due worker.
  defp process(query, action) do
    {:ok, :ok} =
      Ash.transact(Track, fn ->
        tracks =
          query
          |> Ash.Query.sort(id: :asc)
          |> Ash.Query.lock("FOR NO KEY UPDATE")
          |> Ash.read!(authorize?: false)

        if action == :mark_warned and tracks != [] do
          A2N.Accounts.User
          |> Ash.read!(authorize?: false)
          |> Enum.each(fn user -> {:ok, _} = A2N.Notify.expiring(user.id, tracks) end)
        end

        Enum.each(tracks, fn track ->
          track
          |> Ash.Changeset.for_update(action, %{}, authorize?: false)
          |> Ash.update!(authorize?: false)
        end)
      end)

    :ok
  end

  def purge(now) do
    cutoff = DateTime.add(now, -Lifecycle.trash_window(), :second)

    Track
    |> Ash.Query.filter(not is_nil(trashed_at) and trashed_at <= ^cutoff)
    |> Ash.read!(authorize?: false)
    |> Enum.each(fn t ->
      with :ok <- A2N.Storage.delete(t.file_key),
           :ok <- A2N.Storage.delete(t.stream_key),
           :ok <- A2N.Storage.delete(t.cover_key) do
        Ash.destroy!(t, action: :purge, authorize?: false)
      end
    end)
  end
end
