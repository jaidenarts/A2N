defmodule A2N.Backup do
  @moduledoc """
  Copia di sicurezza del database, ogni notte nel bucket (cartella `backups/`), oltre ai backup
  automatici di Fly Managed Postgres. Così i dati esistono anche fuori da Fly.

  Cosa contiene: utenti (con la password cifrata, non in chiaro), brani, crate e scalette.
  Non contiene i file audio (sono già nel bucket) né le sessioni e le iscrizioni alle notifiche:
  dopo un ripristino si rientra con la password e si riattivano le notifiche.

  Formato: JSON compresso, una lista di righe per tabella. Il ripristino lascia fare a Postgres
  la conversione dei tipi (`json_populate_recordset`), quindi non dipende dal codice dell'app.
  """
  alias A2N.{Repo, Storage}

  # In ordine di dipendenza: prima chi è riferito, poi chi riferisce
  @tables ~w(users tracks crates crate_items)
  @prefix "backups/"
  @keep 30

  @doc "Esporta e salva nel bucket; tiene gli ultimi #{@keep}."
  def run do
    key =
      @prefix <> "a2n-" <> Calendar.strftime(DateTime.utc_now(), "%Y-%m-%d-%H%M") <> ".json.gz"

    with {:ok, bin} <- export(),
         :ok <- Storage.put_binary(key, bin, "application/gzip") do
      prune()
      {:ok, key}
    end
  end

  @doc "Le copie presenti, dalla più vecchia alla più recente."
  def list, do: Storage.list(@prefix)

  @doc "Tutte le tabelle in un unico file JSON compresso."
  # I nomi di tabella vengono dalla lista fissa @tables, non dall'esterno.
  # sobelow_skip ["SQL.Query"]
  def export do
    tables =
      Map.new(@tables, fn table ->
        %{rows: [[json]]} =
          Repo.query!("SELECT coalesce(json_agg(t), '[]'::json)::text FROM #{table} t")

        {table, Jason.decode!(json)}
      end)

    counts = Map.new(tables, fn {t, rows} -> {t, length(rows)} end)
    doc = %{version: 1, at: DateTime.utc_now(), counts: counts, tables: tables}
    {:ok, doc |> Jason.encode!() |> :zlib.gzip()}
  end

  @doc """
  Ripristina da una copia nel bucket (`key`, es. l'ultima di `list/0`).
  Con `replace: true` svuota prima le tabelle (database nuovo o da riportare indietro);
  senza, aggiunge solo le righe che mancano.
  """
  def restore(key, opts \\ []) do
    with {:ok, bin} <- Storage.get_binary(key), do: restore_binary(bin, opts)
  end

  # Tabelle dalla lista fissa @tables; il file viene dal nostro bucket e lo lancia solo chi ha
  # accesso al server, non arriva mai da una richiesta web.
  # sobelow_skip ["SQL.Query", "DOS.Decompression"]
  def restore_binary(bin, opts \\ []) do
    %{"tables" => tables} = bin |> :zlib.gunzip() |> Jason.decode!()

    Repo.transaction(fn ->
      if opts[:replace] do
        Repo.query!(
          "TRUNCATE crate_items, crates, push_subscriptions, tracks, tokens, users CASCADE"
        )
      end

      Map.new(@tables, fn table ->
        rows = Map.get(tables, table, [])

        inserted =
          if rows == [] do
            0
          else
            %{num_rows: n} =
              Repo.query!(
                "INSERT INTO #{table} SELECT * FROM json_populate_recordset(NULL::#{table}, $1::text::json) ON CONFLICT DO NOTHING",
                [Jason.encode!(rows)]
              )

            n
          end

        {table, inserted}
      end)
    end)
  end

  defp prune do
    keys = list()
    keys |> Enum.take(max(length(keys) - @keep, 0)) |> Enum.each(&Storage.delete/1)
  end
end
