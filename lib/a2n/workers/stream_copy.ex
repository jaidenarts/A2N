defmodule A2N.Workers.StreamCopy do
  @moduledoc """
  Copia per l'ascolto di un MP3 con un tag ID3 pesante in testa (di solito la copertina incorporata).

  Safari e Chrome scaricano tutto il tag prima del primo frame audio: in 4G ~0,95 s per MB (misurato nel
  simulatore iOS 27 il 17/12/2026; in produzione c'erano tag da 1,2, 2,3 e 10,2 MB). Se il tag supera
  `@min_tag` byte si salva accanto al file una copia che parte dal primo frame (`stream_key`): il lettore usa
  quella, il file caricato resta intatto per gli scaricamenti (copertina incorporata compresa).

  Parte dopo ogni caricamento (azione `:upload`) e per i brani già caricati con `A2N.Release.stream_copies/0`.
  """
  use Oban.Worker, queue: :maintenance, max_attempts: 3, unique: [period: 3600, keys: [:track_id]]
  require Logger
  alias A2N.{Library.Track, Storage}

  @min_tag 512 * 1024

  @impl Oban.Worker
  def perform(%Oban.Job{args: %{"track_id" => id}}) do
    case Ash.get(Track, id, authorize?: false) do
      {:ok, track} -> copy(track)
      # Brano tolto nel frattempo: niente da fare
      {:error, _} -> :ok
    end
  end

  @doc "Crea la copia se serve. Ritorna `:ok` (fatta o non necessaria) o `{:error, motivo}`."
  def copy(%Track{stream_key: key}) when is_binary(key), do: :ok

  def copy(%Track{} = track) do
    with true <- mp3?(track),
         {:ok, tag} <- id3_size(track.file_key),
         true <- tag >= @min_tag,
         # Dopo il tag deve cominciare un frame MPEG: se no il file è strano e si lascia com'è
         {:ok, <<0xFF, b, _::binary>>} when b >= 0xE0 <-
           Storage.read_range(track.file_key, tag, tag + 3),
         dest =
           String.replace_suffix(track.file_key, Path.extname(track.file_key), "") <>
             ".stream.mp3",
         :ok <- Storage.copy_from(track.file_key, tag, track.size_bytes, dest, "audio/mpeg"),
         {:ok, _} <-
           Ash.update(track, %{stream_key: dest}, action: :set_stream, authorize?: false) do
      Logger.info("Copia per l'ascolto: #{track.id}, tag ID3 di #{tag} byte saltato")
      :ok
    else
      {:error, reason} -> {:error, reason}
      _ -> :ok
    end
  end

  @doc "Byte del tag ID3v2 in testa al file (0 se non c'è)."
  def id3_size(key) do
    case Storage.read_range(key, 0, 9) do
      {:ok, <<"ID3", _major, _rev, flags, a, b, c, d>>} ->
        size =
          Bitwise.bsl(Bitwise.band(a, 127), 21) + Bitwise.bsl(Bitwise.band(b, 127), 14) +
            Bitwise.bsl(Bitwise.band(c, 127), 7) + Bitwise.band(d, 127)

        # bit 4 dei flag: c'è anche un piè di pagina da 10 byte
        footer = if Bitwise.band(flags, 0x10) != 0, do: 10, else: 0
        {:ok, 10 + size + footer}

      {:ok, _} ->
        {:ok, 0}

      {:error, reason} ->
        {:error, reason}
    end
  end

  defp mp3?(track),
    do:
      track.content_type in ["audio/mpeg", "audio/mp3"] or
        String.downcase(Path.extname(track.file_key)) == ".mp3"
end
