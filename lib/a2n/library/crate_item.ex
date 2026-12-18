defmodule A2N.Library.CrateItem do
  @moduledoc "Un brano dentro una crate, con la sua posizione nella scaletta."
  use Ash.Resource,
    otp_app: :a2n,
    domain: A2N.Library,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    notifiers: [Ash.Notifier.PubSub]

  require Ash.Query

  postgres do
    table "crate_items"
    repo A2N.Repo

    references do
      reference :crate, on_delete: :delete
      reference :track, on_delete: :delete
      reference :added_by, on_delete: :nilify
    end
  end

  attributes do
    uuid_primary_key :id
    attribute :position, :integer, allow_nil?: false, default: 0, public?: true
    create_timestamp :inserted_at, public?: true
    update_timestamp :updated_at
  end

  relationships do
    belongs_to :crate, A2N.Library.Crate, allow_nil?: false, public?: true
    belongs_to :track, A2N.Library.Track, allow_nil?: false, public?: true
    # Chi l'ha messo nella serata (nil per le aggiunte di prima)
    belongs_to :added_by, A2N.Accounts.User, public?: true
  end

  identities do
    identity :unique_track, [:crate_id, :track_id]
  end

  actions do
    defaults [:read]

    create :add do
      accept [:crate_id, :track_id]
      upsert? true
      upsert_identity :unique_track
      upsert_fields [:updated_at]
      change relate_actor(:added_by, allow_nil?: true)

      change before_action(fn changeset, context ->
               crate_id = Ash.Changeset.get_attribute(changeset, :crate_id)
               track_id = Ash.Changeset.get_attribute(changeset, :track_id)

               # La crate e il brano devono essere visibili a chi aggiunge
               with {:ok, _crate} <- Ash.get(A2N.Library.Crate, crate_id, actor: context.actor),
                    {:ok, _track} <- Ash.get(A2N.Library.Track, track_id, actor: context.actor) do
                 Ash.Changeset.force_change_attribute(
                   changeset,
                   :position,
                   next_position(crate_id)
                 )
               else
                 _ ->
                   Ash.Changeset.add_error(changeset,
                     field: :crate_id,
                     message: "Crate o brano non disponibili"
                   )
               end
             end)

      change after_action(fn _changeset, item, _context ->
               recompute_track(item.track_id)
               {:ok, item}
             end)
    end

    update :set_position do
      accept [:position]
    end

    destroy :destroy do
      primary? true
      require_atomic? false

      change after_action(fn _changeset, item, _context ->
               recompute_track(item.track_id)
               {:ok, item}
             end)
    end
  end

  policies do
    policy action_type(:read) do
      authorize_if expr(crate.scope == :shared)
      authorize_if expr(crate.owner_id == ^actor(:id))
    end

    policy action(:add) do
      authorize_if actor_present()
    end

    policy action([:destroy, :set_position]) do
      authorize_if expr(crate.scope == :shared)
      authorize_if expr(crate.owner_id == ^actor(:id))
    end
  end

  pub_sub do
    module A2NWeb.Endpoint
    prefix "library"
    publish_all :create, "changed"
    publish_all :update, "changed"
    publish_all :destroy, "changed"
  end

  def next_position(crate_id) do
    # Dopo una rimozione le posizioni rimaste non sono necessariamente consecutive.
    query = Ash.Query.filter(__MODULE__, crate_id == ^crate_id)
    (Ash.max!(query, :position, authorize?: false) || -1) + 1
  end

  def track_ids(crate_id) do
    __MODULE__
    |> Ash.Query.filter(crate_id == ^crate_id)
    |> Ash.Query.sort(track_id: :asc)
    |> Ash.Query.select([:track_id])
    |> Ash.read!(authorize?: false)
    |> Enum.map(& &1.track_id)
  end

  @doc "Dentro o fuori da una crate cambia la scadenza del brano."
  def recompute_track(track_id) do
    # Due rimozioni simultanee da crate diverse devono vedere l'ultima protezione
    # cadere una sola volta, nella transazione che la rimuove davvero.
    A2N.Library.Track
    |> Ash.Query.filter(id == ^track_id)
    |> Ash.Query.lock("FOR NO KEY UPDATE")
    |> Ash.read_one!(authorize?: false)
    |> Ash.Changeset.for_update(:recompute_expiry, %{}, authorize?: false)
    |> Ash.update!(authorize?: false)
  end
end
