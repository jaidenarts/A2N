defmodule A2N.Export.Id3 do
  @moduledoc """
  Scrive nei tag ID3 dei file MP3 i dati di A2N, così rekordbox e Serato li leggono all'importazione:
  titolo, artista, genere, BPM (TBPM), tonalità in notazione musicale (TKEY, es. "Am") e un commento
  con la tonalità Camelot davanti ("8A · 124 BPM · Remix"), come fa Mixed In Key.

  Il resto del tag originale resta (copertina, frame di Serato e rekordbox). Lavora sullo stream del
  file mentre si scarica: tiene in memoria solo il tag (di solito pochi KB, con la copertina 1–2 MB).
  Tag strani (sincronizzazione, header esteso, ID3 v2.2) si lasciano come sono.
  """
  import Bitwise

  # Oltre questa dimensione il tag non si tocca (non succede con file normali)
  @max_tag 16_000_000
  @replace ~w(TIT2 TPE1 TCON TBPM TKEY COMM)

  @camelot %{
    "1A" => "Abm",
    "2A" => "Ebm",
    "3A" => "Bbm",
    "4A" => "Fm",
    "5A" => "Cm",
    "6A" => "Gm",
    "7A" => "Dm",
    "8A" => "Am",
    "9A" => "Em",
    "10A" => "Bm",
    "11A" => "F#m",
    "12A" => "Dbm",
    "1B" => "B",
    "2B" => "F#",
    "3B" => "Db",
    "4B" => "Ab",
    "5B" => "Eb",
    "6B" => "Bb",
    "7B" => "F",
    "8B" => "C",
    "9B" => "G",
    "10B" => "D",
    "11B" => "A",
    "12B" => "E"
  }

  @doc "Tonalità musicale da Camelot (\"8A\" → \"Am\"); se non è Camelot resta com'è."
  def musical_key(nil), do: nil
  def musical_key(key), do: Map.get(@camelot, String.upcase(String.trim(key)), key)

  @doc """
  Trasforma lo stream di un MP3 (Enumerable di binari) aggiungendo i dati. `info`: mappa con
  :title, :artist, :genre, :bpm, :key (Camelot), :comment.
  """
  def stream(chunks, info) do
    Stream.transform(Stream.concat(chunks, [:eof]), {:head, <<>>}, fn
      :eof, {:head, buf} -> {[rewrite(buf, info)], :done}
      :eof, state -> {[], state}
      chunk, {:head, buf} -> head(buf <> chunk, info)
      chunk, :pass -> {[chunk], :pass}
    end)
  end

  # Si raccoglie l'inizio del file finché c'è tutto il tag, poi si riscrive e si passa il resto
  defp head(buf, _info) when byte_size(buf) < 10, do: {[], {:head, buf}}

  defp head(<<"ID3", _maj, _rev, _flags, s1, s2, s3, s4, _::binary>> = buf, info) do
    total = 10 + syncsafe(s1, s2, s3, s4)

    cond do
      total > @max_tag -> {[buf], :pass}
      byte_size(buf) < total + 10 -> {[], {:head, buf}}
      true -> {[rewrite(buf, info)], :pass}
    end
  end

  defp head(buf, info), do: {[rewrite(buf, info)], :pass}

  @doc "Riscrive l'inizio di un file (tag completo + un po' di audio). Esposta per i test."
  def rewrite(<<"ID3", maj, rev, flags, s1, s2, s3, s4, rest::binary>> = buf, info)
      when maj in [3, 4] do
    size = syncsafe(s1, s2, s3, s4)
    footer = if maj == 4 and (flags &&& 0x10) != 0, do: 10, else: 0

    if (flags &&& 0xC0) != 0 or byte_size(rest) < size + footer do
      buf
    else
      <<frames::binary-size(^size), _footer::binary-size(^footer), audio::binary>> = rest
      kept = frames |> parse(maj) |> Enum.reject(fn {id, _flags, _data} -> id in @replace end)
      body = IO.iodata_to_binary([Enum.map(kept, &frame(&1, maj)), new_frames(info, maj)])
      [header(maj, rev, byte_size(body)), body, audio] |> IO.iodata_to_binary()
    end
  end

  def rewrite(<<"ID3", _::binary>> = buf, _info), do: buf

  # Senza tag (o ID3 v2.2 che nessuno usa più): se ne crea uno nuovo v2.3 davanti all'audio
  def rewrite(buf, info) do
    body = IO.iodata_to_binary(new_frames(info, 3))
    IO.iodata_to_binary([header(3, 0, byte_size(body)), body, buf])
  end

  defp header(maj, rev, size), do: <<"ID3", maj, rev, 0, to_syncsafe(size)::binary>>

  defp parse(
         <<id::binary-size(4), size::binary-size(4), flags::binary-size(2), rest::binary>>,
         maj
       ) do
    n = if maj == 4, do: syncsafe(size), else: :binary.decode_unsigned(size)

    cond do
      id == <<0, 0, 0, 0>> or not (id =~ ~r/^[A-Z0-9]{4}$/) ->
        []

      n > byte_size(rest) ->
        []

      true ->
        <<data::binary-size(^n), more::binary>> = rest
        [{id, flags, data} | parse(more, maj)]
    end
  end

  defp parse(_, _), do: []

  defp frame({id, flags, data}, maj) do
    size = if maj == 4, do: to_syncsafe(byte_size(data)), else: <<byte_size(data)::32>>
    [id, size, flags, data]
  end

  defp new_frames(info, maj) do
    camelot = present(info[:key])
    bpm = info[:bpm]

    comment =
      [camelot, bpm && "#{bpm} BPM", present(info[:comment])]
      |> Enum.reject(&is_nil/1)
      |> Enum.join(" · ")

    [
      text("TIT2", present(info[:title]), maj),
      text("TPE1", present(info[:artist]), maj),
      text("TCON", present(info[:genre]), maj),
      text("TBPM", bpm && Integer.to_string(round(bpm)), maj),
      text("TKEY", camelot && musical_key(camelot), maj),
      comment(if(comment == "", do: nil, else: comment), maj)
    ]
    |> Enum.reject(&is_nil/1)
    |> Enum.map(&frame(&1, maj))
  end

  defp text(_id, nil, _maj), do: nil
  defp text(id, value, maj), do: {id, <<0, 0>>, encode(value, maj)}

  defp comment(nil, _maj), do: nil

  defp comment(value, 4), do: {"COMM", <<0, 0>>, <<3, "eng", 0, value::binary>>}

  defp comment(value, 3) do
    <<1, rest::binary>> = encode(value, 3)
    {"COMM", <<0, 0>>, <<1, "eng", 0xFF, 0xFE, 0, 0, rest::binary>>}
  end

  # v2.4: UTF-8; v2.3: UTF-16 con BOM (l'unica codifica che regge gli accenti in v2.3)
  defp encode(value, 4), do: <<3, value::binary>>

  defp encode(value, 3),
    do: <<1, 0xFF, 0xFE, :unicode.characters_to_binary(value, :utf8, {:utf16, :little})::binary>>

  defp present(nil), do: nil
  defp present(v) when is_binary(v), do: if(String.trim(v) == "", do: nil, else: String.trim(v))
  defp present(v), do: to_string(v)

  defp syncsafe(<<a, b, c, d>>), do: syncsafe(a, b, c, d)

  defp syncsafe(a, b, c, d),
    do: (a &&& 0x7F) <<< 21 ||| (b &&& 0x7F) <<< 14 ||| (c &&& 0x7F) <<< 7 ||| (d &&& 0x7F)

  defp to_syncsafe(n), do: <<n >>> 21 &&& 0x7F, n >>> 14 &&& 0x7F, n >>> 7 &&& 0x7F, n &&& 0x7F>>
end
