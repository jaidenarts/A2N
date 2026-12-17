defmodule A2N.Storage.FileCache do
  @moduledoc """
  Copia su disco, nella macchina, delle copertine lette dal bucket.

  Senza copia ogni copertina era un viaggio dalla macchina a Tigris (nei log di produzione del 13-17/12/2026:
  p50 138 ms, p95 446 ms per `/cover`, fino a 1,4 s per `/crate-cover`, contro 52 ms di una pagina). Le chiavi
  sono immutabili (una copertina nuova ha una chiave nuova), quindi la copia non diventa mai vecchia e non
  serve invalidarla. Il disco della macchina si svuota a ogni deploy: la copia si rifà alla prima richiesta.
  """

  @doc "Percorso del file su disco con il contenuto di `key`, scaricato dal bucket se manca."
  def path(key) do
    dest = cache_path(key)

    if File.regular?(dest) do
      {:ok, dest}
    else
      with {:ok, bin} <- A2N.Storage.get_binary(key) do
        File.mkdir_p!(Path.dirname(dest))
        # scrittura atomica: due richieste insieme non leggono mai un file a metà
        tmp = dest <> ".#{System.unique_integer([:positive])}.tmp"
        :ok = File.write(tmp, bin)
        :ok = File.rename(tmp, dest)
        {:ok, dest}
      end
    end
  end

  @doc "Toglie la copia (quando il file viene cancellato dal bucket)."
  def drop(key) do
    _ = File.rm(cache_path(key))
    :ok
  end

  defp cache_path(key) do
    name = :crypto.hash(:sha256, key) |> Base.url_encode64(padding: false)
    Path.join([root(), String.slice(name, 0, 2), name])
  end

  defp root do
    Application.get_env(:a2n, __MODULE__, [])[:dir] ||
      Path.join(System.tmp_dir!(), "a2n-file-cache")
  end
end
