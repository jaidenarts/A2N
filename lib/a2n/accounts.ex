defmodule A2N.Accounts do
  @moduledoc "Gli account dei due DJ."
  use Ash.Domain, otp_app: :a2n

  resources do
    resource A2N.Accounts.User
    resource A2N.Accounts.Token
  end
end
