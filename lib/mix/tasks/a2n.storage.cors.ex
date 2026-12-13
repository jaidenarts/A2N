defmodule Mix.Tasks.A2n.Storage.Cors do
  @shortdoc "Permette al browser di caricare e ascoltare i file del bucket (CORS)"
  @moduledoc """
      mix a2n.storage.cors https://a2n.fly.dev

  Va eseguito una volta, con le variabili del bucket (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY,
  AWS_ENDPOINT_URL_S3, BUCKET_NAME) nell'ambiente. In produzione: `A2N.Release.cors("https://...")`.
  """
  use Mix.Task

  @requirements ["app.config"]

  @impl true
  def run([origin]) do
    Application.ensure_all_started(:ex_aws)

    case A2N.Release.cors(origin) do
      :ok -> Mix.shell().info("CORS impostato per #{origin}")
      {:error, e} -> Mix.raise("Errore: #{inspect(e)}")
    end
  end

  def run(_), do: Mix.raise("Uso: mix a2n.storage.cors https://il-tuo-dominio")
end
