defmodule A2N.Export.Zip do
  @moduledoc """
  ZIP scritto mentre si scarica, senza file temporanei e con poca memoria (la macchina ha 512 MB).

  I brani sono già compressi (MP3, FLAC, M4A): si salvano così come sono ("store"), quindi il ZIP
  è veloce da creare e da aprire. Il CRC e la dimensione di ogni file si conoscono solo alla fine,
  per questo dopo i dati c'è il "descrittore" (bit 3 dei flag), come fanno macOS e Windows.

  `write/3` riceve le voci `{nome, contenuto}` (contenuto: binario o Enumerable di binari) e una
  funzione `emit.(iodata, acc)` che manda i pezzi al browser: `{:ok, acc}` o `{:error, motivo}`.
  Limite: meno di 4 GiB in tutto (formato ZIP classico, senza ZIP64).
  """
  import Bitwise

  @flags 0x0808
  @max 0xFFFFFFFF

  def max_bytes, do: @max

  @doc "Codice di confronto tra la scaletta visibile e il file richiesto, indipendente dagli ascolti."
  def version(name, tracks) do
    fields = ~w(id file_key file_name title artist genre bpm key type duration_s)a
    manifest = {name, Enum.map(tracks, &Map.take(&1, fields))}

    <<version::binary-size(4), _::binary>> =
      :crypto.hash(:sha256, :erlang.term_to_binary(manifest, [:deterministic]))

    Base.encode16(version)
  end

  @doc "Verifica le dimensioni prima di avviare lo stream, inclusi nomi, indice e fine archivio."
  def check_size(entries) do
    # Header locale, descrittore e record centrale. Il nome UTF-8 è scritto due volte.
    size =
      Enum.reduce(entries, 22, fn {name, bytes}, sum ->
        sum + 30 + 16 + 46 + 2 * IO.iodata_length(name) + bytes
      end)

    if size > @max or length(entries) > 0xFFFF or
         Enum.any?(entries, fn {name, _} -> IO.iodata_length(name) > 0xFFFF end),
       do: {:error, :too_large},
       else: {:ok, size}
  end

  def write(entries, acc, emit, now \\ NaiveDateTime.utc_now()) do
    {time, date} = dos_time(now)

    result =
      Enum.reduce_while(entries, {:ok, acc, 0, []}, fn {name, content},
                                                       {:ok, acc, offset, central} ->
        name = IO.iodata_to_binary(name)

        header =
          <<0x04034B50::little-32, 20::little-16, @flags::little-16, 0::little-16,
            time::little-16, date::little-16, 0::little-32, 0::little-32, 0::little-32,
            byte_size(name)::little-16, 0::little-16, name::binary>>

        with {:ok, acc} <- emit.(header, acc),
             {:ok, acc, crc, size} <- body(content, acc, emit),
             true <- offset + byte_size(header) + size + 16 <= @max || {:error, :too_large},
             {:ok, acc} <-
               emit.(
                 <<0x08074B50::little-32, crc::little-32, size::little-32, size::little-32>>,
                 acc
               ) do
          entry = %{name: name, crc: crc, size: size, offset: offset, time: time, date: date}
          {:cont, {:ok, acc, offset + byte_size(header) + size + 16, [entry | central]}}
        else
          {:error, reason} -> {:halt, {:error, reason}}
        end
      end)

    with {:ok, acc, offset, central} <- result do
      central = Enum.reverse(central)

      dir =
        for e <- central, into: <<>> do
          <<0x02014B50::little-32, 0x031E::little-16, 20::little-16, @flags::little-16,
            0::little-16, e.time::little-16, e.date::little-16, e.crc::little-32,
            e.size::little-32, e.size::little-32, byte_size(e.name)::little-16, 0::little-16,
            0::little-16, 0::little-16, 0::little-16, 0o100644 <<< 16::little-32,
            e.offset::little-32, e.name::binary>>
        end

      n = length(central)

      tail =
        <<0x06054B50::little-32, 0::little-16, 0::little-16, n::little-16, n::little-16,
          byte_size(dir)::little-32, offset::little-32, 0::little-16>>

      if offset + byte_size(dir) + byte_size(tail) <= @max and n <= 0xFFFF,
        do: emit.([dir, tail], acc),
        else: {:error, :too_large}
    end
  end

  defp body(content, acc, emit) when is_binary(content), do: body([content], acc, emit)

  defp body(content, acc, emit) do
    Enum.reduce_while(content, {:ok, acc, 0, 0}, fn chunk, {:ok, acc, crc, size} ->
      case emit.(chunk, acc) do
        {:ok, acc} -> {:cont, {:ok, acc, :erlang.crc32(crc, chunk), size + byte_size(chunk)}}
        {:error, reason} -> {:halt, {:error, reason}}
      end
    end)
  end

  defp dos_time(%NaiveDateTime{} = t) do
    {t.hour <<< 11 ||| t.minute <<< 5 ||| div(t.second, 2),
     (t.year - 1980) <<< 9 ||| t.month <<< 5 ||| t.day}
  end

  @doc "Nome di file sicuro su Mac, Windows e chiavette (FAT32/exFAT)."
  def safe_name(name, max \\ 120) do
    name
    |> to_string()
    |> String.replace(~r{[/\\:*?"<>|\x00-\x1f]}u, " ")
    |> String.replace(~r/\s+/u, " ")
    |> String.trim()
    |> String.trim_trailing(".")
    |> String.trim()
    |> String.slice(0, max)
    |> String.trim()
    |> case do
      "" -> "A2N"
      s -> s
    end
  end
end
