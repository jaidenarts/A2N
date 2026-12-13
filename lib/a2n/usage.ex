defmodule A2N.Usage do
  @moduledoc """
  Spazio occupato nel bucket, per restare dentro i 5 GB gratuiti di Tigris (oltre si paga
  0,02 $ al mese per GB). Il totale è quello vero del bucket (brani, copertine, backup); la
  divisione per persona viene dal database. Il conto del bucket si rifà al massimo ogni 10 minuti:
  elencare i file è una richiesta che Tigris conta.
  """

  @free 5 * 1024 * 1024 * 1024
  @price_per_gb 0.02
  @ttl_ms 10 * 60 * 1000

  def free_bytes, do: @free

  def summary do
    total = bucket_bytes()
    rows = per_owner()
    tracks = rows |> Enum.map(& &1.bytes) |> Enum.sum()
    trash = rows |> Enum.map(& &1.trash) |> Enum.sum()
    total = max(total, tracks)
    extra_gb = max(0, total - @free) / (1024 * 1024 * 1024)

    %{
      total: total,
      free: @free,
      tracks: tracks,
      trash: trash,
      other: max(0, total - tracks),
      people: rows,
      cost: Float.round(extra_gb * @price_per_gb, 2)
    }
  end

  # Byte e numero di brani per persona (il cestino a parte: occupa spazio finché non si svuota)
  defp per_owner do
    %{rows: rows} =
      A2N.Repo.query!("""
      SELECT owner_id,
             coalesce(sum(size_bytes) FILTER (WHERE trashed_at IS NULL), 0)::bigint,
             coalesce(sum(size_bytes) FILTER (WHERE trashed_at IS NOT NULL), 0)::bigint,
             count(*) FILTER (WHERE trashed_at IS NULL)
      FROM tracks GROUP BY owner_id
      """)

    for [owner, live, trash, count] <- rows do
      {:ok, id} = Ecto.UUID.load(owner)
      %{owner_id: id, bytes: live + trash, live: live, trash: trash, count: count}
    end
  end

  defp bucket_bytes do
    case :persistent_term.get({__MODULE__, :bucket}, nil) do
      {at, bytes} when is_integer(bytes) ->
        if System.monotonic_time(:millisecond) - at < @ttl_ms, do: bytes, else: refresh()

      _ ->
        refresh()
    end
  end

  defp refresh do
    bytes = A2N.Storage.total_bytes()
    :persistent_term.put({__MODULE__, :bucket}, {System.monotonic_time(:millisecond), bytes})
    bytes
  rescue
    _ -> 0
  end
end
