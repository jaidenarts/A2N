defmodule A2N.Library.Queries do
  @moduledoc "Le letture che servono alle pagine, sempre con l'utente come attore (le regole di visibilità valgono)."
  alias A2N.Library.{Crate, Track}
  require Ash.Query

  def library(actor), do: Track |> Ash.Query.for_read(:library, %{}, actor: actor) |> Ash.read!()
  def mine(actor), do: Track |> Ash.Query.for_read(:mine, %{}, actor: actor) |> Ash.read!()

  def inbox(actor),
    do: Track |> Ash.Query.for_read(:inbox, %{}, actor: actor) |> Ash.read!(load: [:owner])

  def trashed(actor), do: Track |> Ash.Query.for_read(:trashed, %{}, actor: actor) |> Ash.read!()
  def sent(actor), do: Track |> Ash.Query.for_read(:sent, %{}, actor: actor) |> Ash.read!()

  @doc """
  Quanti brani ci sono in una lista (`:library`, `:mine`, `:inbox`, `:trashed`) con le stesse regole
  di visibilità della lettura, ma con un COUNT nel database: i numeri del menu non caricano i brani.
  """
  def count(action, actor) when action in [:library, :mine, :inbox, :trashed] do
    Track |> Ash.Query.for_read(action, %{}, actor: actor) |> Ash.count!(actor: actor)
  end

  # Il menu e l'elenco delle serate mostrano solo copertine e numeri: dei brani si leggono i campi
  # che servono, non l'onda (400 punti) di ogni brano di ogni serata a ogni pagina.
  @crate_track_fields [:id, :title, :cover_key, :thumb_key, :trashed_at]

  def crates(actor) do
    Crate
    |> Ash.Query.for_read(:list, %{}, actor: actor)
    |> Ash.Query.load(items: [track: Ash.Query.select(Track, @crate_track_fields)])
    |> Ash.read!()
    # Le tracce nel cestino non contano: niente numero sbagliato o copertina di un brano eliminato
    |> Enum.map(fn crate ->
      items = Enum.reject(crate.items, &(is_nil(&1.track) or not is_nil(&1.track.trashed_at)))
      %{crate | items: items, items_count: length(items)}
    end)
  end

  def crate(id, actor) do
    case Ash.get(Crate, id, actor: actor, load: [items: [track: [:owner]]]) do
      {:ok, crate} -> {:ok, crate}
      _ -> :error
    end
  end

  @doc "I brani di una crate nell'ordine della scaletta (solo quelli che l'utente può vedere)."
  def crate_tracks(%Crate{items: items}) when is_list(items) do
    items
    |> Enum.map(& &1.track)
    |> Enum.reject(&(is_nil(&1) or not is_nil(&1.trashed_at)))
  end

  @doc "Salva solo una permutazione completa della scaletta vista prima dello spostamento."
  def reorder_crate(crate_id, track_ids, actor, before \\ nil) do
    # Il secondo DJ legge le posizioni solo dopo il commit del primo. Anche le notifiche
    # partono a transazione conclusa, così nessuno vede un ordine salvato a metà.
    result =
      Ash.transact(Crate, fn ->
        query =
          Crate
          |> Ash.Query.filter(id == ^crate_id)
          |> Ash.Query.lock(:for_update)
          |> Ash.Query.load(items: [track: []])

        with {:ok, %Crate{} = crate} <- Ash.read_one(query, actor: actor) do
          current = Enum.map(crate_tracks(crate), & &1.id)

          if (is_nil(before) or before == current) and Enum.sort(track_ids) == Enum.sort(current) do
            save_order(crate.items, track_ids, actor)
          else
            :conflict
          end
        else
          _ -> :unavailable
        end
      end)

    case result do
      {:ok, :saved} -> :ok
      {:ok, :conflict} -> {:error, :conflict}
      _ -> {:error, :unavailable}
    end
  end

  defp save_order(items, ids, actor) do
    by_id = Map.new(items, &{&1.track_id, &1})
    visible = MapSet.new(ids)

    # Conserva il posto dei brani nel cestino in caso di ripristino.
    {ordered, []} =
      Enum.map_reduce(items, ids, fn item, remaining ->
        if MapSet.member?(visible, item.track_id) do
          [next | rest] = remaining
          {Map.fetch!(by_id, next), rest}
        else
          {item, remaining}
        end
      end)

    ordered
    |> Enum.with_index()
    |> Enum.reduce_while(:saved, fn {item, index}, acc ->
      if item.position == index do
        {:cont, acc}
      else
        case Ash.update(item, %{position: index}, action: :set_position, actor: actor) do
          {:ok, _} -> {:cont, acc}
          {:error, _} = error -> {:halt, error}
        end
      end
    end)
  end

  def users do
    A2N.Accounts.User |> Ash.Query.sort(inserted_at: :asc) |> Ash.read!(authorize?: false)
  end
end
