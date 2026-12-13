defmodule A2N.Secrets do
  @moduledoc "Segreto per firmare i token di accesso (dalla configurazione, mai nel codice)."
  use AshAuthentication.Secret

  def secret_for([:authentication, :tokens, :signing_secret], A2N.Accounts.User, _opts, _context) do
    Application.fetch_env(:a2n, :token_signing_secret)
  end
end
