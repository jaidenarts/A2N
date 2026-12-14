defmodule A2N.Library.Queries do
  @moduledoc "Le letture che servono alle pagine, sempre con l'utente come attore (le regole di visibilità valgono)."
  alias A2N.Library.{Crate, CrateItem, Track}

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

  def crates(actor) do
    Crate
    |> Ash.Query.for_read(:list, %{}, actor: actor)
    |> Ash.Query.load(items: [track: []])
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

  def track_ids_in_crates(actor) do
    CrateItem
    |> Ash.Query.select([:track_id])
    |> Ash.read!(actor: actor)
    |> MapSet.new(& &1.track_id)
  end

  @doc "Nuovo ordine della scaletta: `track_ids` nella sequenza voluta."
  def reorder_crate(crate_id, track_ids, actor) do
    with {:ok, crate} <- Ash.get(Crate, crate_id, actor: actor, load: [:items]) do
      by_track = Map.new(crate.items, &{&1.track_id, &1})

      track_ids
      |> Enum.with_index()
      |> Enum.each(fn {track_id, index} ->
        case by_track[track_id] do
          %{position: ^index} ->
            :ok

          nil ->
            :ok

          item ->
            item
            |> Ash.Changeset.for_update(:set_position, %{position: index}, actor: actor)
            |> Ash.update!()
        end
      end)

      :ok
    end
  end

  def users do
    A2N.Accounts.User |> Ash.Query.sort(inserted_at: :asc) |> Ash.read!(authorize?: false)
  end
end
