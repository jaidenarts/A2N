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

    tracks =
      Track
      |> Ash.Query.filter(
        scope == :shared and is_nil(trashed_at) and is_nil(warned_at) and
          not is_nil(expires_at) and expires_at > ^now and expires_at <= ^limit
      )
      |> Ash.read!(authorize?: false)

    if tracks != [] do
      A2N.Accounts.User
      |> Ash.read!(authorize?: false)
      |> Enum.each(&A2N.Notify.expiring(&1.id, tracks))

      Enum.each(tracks, fn t ->
        t
        |> Ash.Changeset.for_update(:mark_warned, %{}, authorize?: false)
        |> Ash.update!(authorize?: false)
      end)
    end
  end

  def expire(now) do
    Track
    |> Ash.Query.filter(
      scope == :shared and is_nil(trashed_at) and not is_nil(expires_at) and expires_at <= ^now
    )
    |> Ash.read!(authorize?: false)
    |> Enum.each(fn t ->
      t
      |> Ash.Changeset.for_update(:expire, %{}, authorize?: false)
      |> Ash.update!(authorize?: false)
    end)
  end

  def purge(now) do
    cutoff = DateTime.add(now, -Lifecycle.trash_window(), :second)

    Track
    |> Ash.Query.filter(not is_nil(trashed_at) and trashed_at <= ^cutoff)
    |> Ash.read!(authorize?: false)
    |> Enum.each(fn t ->
      with :ok <- A2N.Storage.delete(t.file_key),
           :ok <- A2N.Storage.delete(t.cover_key) do
        Ash.destroy!(t, action: :purge, authorize?: false)
      end
    end)
  end
end
