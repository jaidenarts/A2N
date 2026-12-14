defmodule A2N.Accounts.User do
  @moduledoc """
  Un DJ. Accesso con email e password (bcrypt). Nessuna registrazione dal sito:
  gli account si creano con `mix a2n.dj` o `A2N.Release.dj/3`.
  """
  use Ash.Resource,
    otp_app: :a2n,
    domain: A2N.Accounts,
    data_layer: AshPostgres.DataLayer,
    extensions: [AshAuthentication],
    authorizers: [Ash.Policy.Authorizer]

  alias AshAuthentication.Strategy.Password.HashPasswordChange

  authentication do
    tokens do
      enabled? true
      token_resource A2N.Accounts.Token
      signing_secret A2N.Secrets
      store_all_tokens? true
      require_token_presence_for_authentication? true
    end

    strategies do
      password :password do
        identity_field :email
        hashed_password_field :hashed_password
        registration_enabled? false
      end
    end
  end

  postgres do
    table "users"
    repo A2N.Repo
  end

  attributes do
    uuid_primary_key :id
    attribute :email, :ci_string, allow_nil?: false, public?: true
    attribute :hashed_password, :string, allow_nil?: false, sensitive?: true
    attribute :name, :string, public?: true, constraints: [max_length: 40]
    create_timestamp :inserted_at
    update_timestamp :updated_at
  end

  identities do
    identity :unique_email, [:email]
  end

  actions do
    defaults [:read]

    read :get_by_subject do
      description "Utente dal subject del token"
      argument :subject, :string, allow_nil?: false
      get? true
      prepare AshAuthentication.Preparations.FilterBySubject
    end

    create :create_dj do
      accept [:email, :name]

      argument :password, :string,
        allow_nil?: false,
        sensitive?: true,
        constraints: [min_length: 10]

      change {HashPasswordChange, strategy_name: :password}
    end

    update :set_name do
      accept [:name]
    end

    update :set_password do
      require_atomic? false
      accept []

      argument :password, :string,
        allow_nil?: false,
        sensitive?: true,
        constraints: [min_length: 10]

      change {HashPasswordChange, strategy_name: :password}
    end
  end

  policies do
    bypass AshAuthentication.Checks.AshAuthenticationInteraction do
      authorize_if always()
    end

    policy always() do
      forbid_if always()
    end
  end
end
