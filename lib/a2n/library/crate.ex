defmodule A2N.Library.Crate do
  @moduledoc "Una cartella per una serata: condivisa con l'altro DJ o solo tua."
  use Ash.Resource,
    otp_app: :a2n,
    domain: A2N.Library,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    notifiers: [Ash.Notifier.PubSub]

  postgres do
    table "crates"
    repo A2N.Repo

    references do
      reference :owner, on_delete: :delete
    end
  end

  attributes do
    uuid_primary_key :id

    attribute :name, :string,
      allow_nil?: false,
      public?: true,
      constraints: [max_length: 40, min_length: 1]

    attribute :scope, :atom,
      allow_nil?: false,
      public?: true,
      default: :shared,
      constraints: [one_of: [:shared, :personal]]

    # Immagine scelta per la serata (chiave nel bucket, sotto covers/). Senza: mosaico dei brani.
    attribute :cover_key, :string, public?: true

    # Giorno della serata (facoltativo): ordina l'elenco e dà il "fra 3 giorni"
    attribute :date, :date, public?: true

    create_timestamp :inserted_at, public?: true
    update_timestamp :updated_at
  end

  relationships do
    belongs_to :owner, A2N.Accounts.User, allow_nil?: false, public?: true

    has_many :items, A2N.Library.CrateItem do
      public? true
      sort position: :asc, inserted_at: :asc
    end
  end

  actions do
    defaults [:read]

    read :list do
      prepare build(sort: [inserted_at: :asc])
    end

    create :create do
      primary? true
      accept [:name, :scope]
      change relate_actor(:owner)
    end

    update :rename do
      accept [:name]
    end

    update :set_cover do
      accept [:cover_key]
    end

    update :set_date do
      accept [:date]
    end

    destroy :destroy do
      primary? true
      require_atomic? false

      # I brani restano dove sono: tolti dalla crate, si ricalcola la loro scadenza
      change before_action(fn changeset, _context ->
               Ash.Changeset.put_context(
                 changeset,
                 :track_ids,
                 A2N.Library.CrateItem.track_ids(changeset.data.id)
               )
             end)

      change after_action(fn changeset, crate, _context ->
               Enum.each(
                 changeset.context[:track_ids] || [],
                 &A2N.Library.CrateItem.recompute_track/1
               )

               {:ok, crate}
             end)
    end
  end

  policies do
    policy action_type(:read) do
      authorize_if expr(scope == :shared)
      authorize_if expr(owner_id == ^actor(:id))
    end

    policy action_type(:create) do
      authorize_if actor_present()
    end

    policy action([:rename, :set_cover, :set_date, :destroy]) do
      authorize_if expr(scope == :shared)
      authorize_if expr(owner_id == ^actor(:id))
    end
  end

  pub_sub do
    module A2NWeb.Endpoint
    prefix "library"
    publish_all :create, "changed"
    publish_all :update, "changed"
    publish_all :destroy, "changed"
  end

  aggregates do
    count :items_count, :items, public?: true
  end
end
