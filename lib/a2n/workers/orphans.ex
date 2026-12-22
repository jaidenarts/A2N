defmodule A2N.Workers.Orphans do
  @moduledoc """
  Ogni notte toglie dal bucket i file che nessun brano usa: per esempio un file caricato in "Carica"
  e poi tolto con la × prima di salvare (il file era già partito verso il bucket). Occupavano spazio
  dei 5 GB gratuiti senza comparire da nessuna parte.

  Prudenza:
  - solo nelle cartelle dei brani e delle copertine (`audio/`, `covers/`), mai i backup;
  - solo file più vecchi di 2 giorni (un caricamento in corso non si tocca);
  - niente se il database non ha brani (es. durante un ripristino da backup).
  """
  use Oban.Worker, queue: :maintenance, max_attempts: 3
  require Logger

  @prefixes ["audio/", "covers/"]
  @min_age_days 2

  @impl Oban.Worker
  def perform(_job) do
    if A2N.Storage.s3?(), do: run(DateTime.utc_now())
    :ok
  end

  @doc "Toglie i file senza brano più vecchi di 2 giorni. Ritorna `{numero, byte}` tolti."
  def run(now) do
    known = known_keys()

    if MapSet.size(known) == 0 do
      {0, 0}
    else
      cutoff = DateTime.add(now, -@min_age_days, :day)

      removed =
        for prefix <- @prefixes,
            obj <- A2N.Storage.objects(prefix),
            orphan?(obj, known, cutoff),
            A2N.Storage.delete(obj.key) == :ok,
            do: obj.size

      if removed != [],
        do:
          Logger.info(
            "File senza brano tolti dal bucket: #{length(removed)}, #{Enum.sum(removed)} byte"
          )

      {length(removed), Enum.sum(removed)}
    end
  end

  @doc false
  def orphan?(%{key: key, last_modified: at}, known, cutoff) do
    String.starts_with?(key, @prefixes) and not MapSet.member?(known, key) and
      match?(%DateTime{}, at) and DateTime.compare(at, cutoff) == :lt
  end

  @doc false
  def known_keys do
    # In uso sono anche le copie per l'ascolto (audio/…stream.mp3), le copertine alle altre misure e le
    # immagini delle serate (stanno sotto covers/ come le copertine)
    %{rows: rows} =
      A2N.Repo.query!(
        "SELECT file_key, stream_key, cover_key, thumb_key, art_key FROM tracks " <>
          "UNION ALL SELECT cover_key, NULL, NULL, NULL, NULL FROM crates"
      )

    rows |> List.flatten() |> Enum.reject(&(&1 in [nil, ""])) |> MapSet.new()
  end
end
