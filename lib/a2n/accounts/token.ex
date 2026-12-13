defmodule A2N.Accounts.Token do
  @moduledoc "Token di accesso (AshAuthentication)."
  use Ash.Resource,
    otp_app: :a2n,
    domain: A2N.Accounts,
    data_layer: AshPostgres.DataLayer,
    extensions: [AshAuthentication.TokenResource],
    authorizers: [Ash.Policy.Authorizer]

  postgres do
    table "tokens"
    repo A2N.Repo
  end

  policies do
    bypass AshAuthentication.Checks.AshAuthenticationInteraction do
      authorize_if always()
    end
  end
end
