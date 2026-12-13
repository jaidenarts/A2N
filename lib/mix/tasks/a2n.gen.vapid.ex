defmodule Mix.Tasks.A2n.Gen.Vapid do
  @shortdoc "Genera le chiavi VAPID per le notifiche push"
  @moduledoc """
      mix a2n.gen.vapid

  Stampa il comando per salvarle come secret su Fly.
  """
  use Mix.Task

  @impl true
  def run(_) do
    {public, private} = A2N.WebPush.generate_keys()

    Mix.shell().info("""
    Chiavi VAPID generate. Su Fly:

      fly secrets set VAPID_PUBLIC_KEY=#{public} VAPID_PRIVATE_KEY=#{private} VAPID_SUBJECT=mailto:TUA-EMAIL

    In locale (per provare le notifiche) esportale prima di avviare il server:

      export VAPID_PUBLIC_KEY=#{public}
      export VAPID_PRIVATE_KEY=#{private}
    """)
  end
end
