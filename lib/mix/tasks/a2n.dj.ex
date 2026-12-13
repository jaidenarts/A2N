defmodule Mix.Tasks.A2n.Dj do
  @shortdoc "Crea (o aggiorna) l'account di un DJ: mix a2n.dj email \"Nome\" password"
  @moduledoc """
  A2N non ha la registrazione aperta: gli account si creano da qui.

      mix a2n.dj nicolo@example.com "Nicolò" una-password-lunga
      mix a2n.dj andrea@example.com "Andrea" un-altra-password

  In produzione su Fly:

      fly ssh console -C "/app/bin/a2n eval 'A2N.Release.dj(\\"andrea@example.com\\", \\"Andrea\\", \\"password\\")'"
  """
  use Mix.Task

  @requirements ["app.start"]

  @impl true
  def run([email, name, password]) do
    case A2N.Release.create_dj(email, name, password) do
      {:ok, user} -> Mix.shell().info("Account pronto: #{user.email} (#{name})")
      {:error, error} -> Mix.raise("Non riesco a creare l'account: #{inspect(error)}")
    end
  end

  def run(_), do: Mix.raise(~s(Uso: mix a2n.dj email "Nome" password))
end
