defmodule A2N.Repo.Migrations.AddObanJobs do
  use Ecto.Migration

  # Tabelle di Oban (lavori pianificati). Le tabelle di A2N le genera `mix ash.codegen`.
  def up, do: Oban.Migration.up()
  def down, do: Oban.Migration.down(version: 1)
end
