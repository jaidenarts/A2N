defmodule A2N.Library.PushSubscription do
  @moduledoc "Un dispositivo che riceve le notifiche push (Web Push, chiavi VAPID)."
  use Ash.Resource,
    otp_app: :a2n,
    domain: A2N.Library,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer]

  postgres do
    table "push_subscriptions"
    repo A2N.Repo

    references do
      reference :user, on_delete: :delete
    end
  end

  attributes do
    uuid_primary_key :id

    attribute :endpoint, :string,
      allow_nil?: false,
      public?: true,
      constraints: [max_length: 1000]

    attribute :p256dh, :string, allow_nil?: false, public?: true
    attribute :auth, :string, allow_nil?: false, public?: true
    create_timestamp :inserted_at
    update_timestamp :updated_at
  end

  relationships do
    belongs_to :user, A2N.Accounts.User, allow_nil?: false
  end

  identities do
    identity :unique_endpoint, [:endpoint]
  end

  actions do
    defaults [:read, :destroy]

    create :subscribe do
      accept [:endpoint, :p256dh, :auth]
      upsert? true
      upsert_identity :unique_endpoint
      upsert_fields [:p256dh, :auth, :user_id, :updated_at]
      change relate_actor(:user)
    end
  end

  policies do
    policy action(:subscribe) do
      authorize_if actor_present()
    end

    policy action_type([:read, :destroy]) do
      authorize_if expr(user_id == ^actor(:id))
    end
  end
end
