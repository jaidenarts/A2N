defmodule A2N.Repo do
  use AshPostgres.Repo, otp_app: :a2n

  def installed_extensions do
    ["ash-functions", "citext"]
  end

  def min_pg_version do
    %Version{major: 16, minor: 0, patch: 0}
  end
end
