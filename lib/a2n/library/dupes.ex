defmodule A2N.Library.Dupes do
  @moduledoc """
  Avviso doppioni al caricamento. Un file nuovo "c'è già" se, tra i brani che l'utente vede:

  1. **stesso file**: stessa dimensione in byte e durata entro 1 secondo;
  2. **stessa onda**: durata entro 3 secondi e forma d'onda quasi uguale (correlazione ≥ 0,93),
     anche se il file ha un altro nome o un altro bitrate;
  3. **stesso titolo**: stesso titolo e stessi artisti, a meno di maiuscole, accenti, punteggiatura,
     ordine degli artisti, "feat." e "(Original Mix)". Versioni diverse (Extended, Edit, Remix…)
     restano diverse.

  `index/1` prepara i brani una volta; `find/2` controlla un file (dati letti dal browser).
  """

  def index(tracks) do
    Enum.map(tracks, fn t ->
      %{
        id: t.id,
        title: t.title,
        artist: t.artist,
        owner_id: t.owner_id,
        at: Map.get(t, :shared_at) || t.inserted_at,
        size: t.size_bytes,
        duration: t.duration_s,
        name: loose(t.artist, t.title),
        wave: shape(t.peaks)
      }
    end)
  end

  @doc "Aggiunge all'indice i brani appena creati (stesso caricamento, più file)."
  def add(index, tracks), do: index(tracks) ++ index

  @doc """
  `meta`: mappa con "title", "artist", "size" (byte), "duration" (secondi), "peaks".
  Ritorna `{brano, motivo}` (motivo: :same_file, :same_audio, :same_name) o `nil`.
  """
  def find(index, meta) do
    size = int(meta["size"])
    duration = int(meta["duration"])
    wave = shape(meta["peaks"])
    name = loose(meta["artist"], meta["title"])

    Enum.find_value(index, fn e -> if same_file?(e, size, duration), do: {e, :same_file} end) ||
      Enum.find_value(index, fn e -> if same_audio?(e, wave, duration), do: {e, :same_audio} end) ||
      Enum.find_value(index, fn e -> if name && e.name == name, do: {e, :same_name} end)
  end

  defp same_file?(%{size: s, duration: d}, size, duration)
       when is_integer(s) and s > 0 and s == size,
       do: is_nil(duration) or d in [nil, 0] or abs(d - duration) <= 1

  defp same_file?(_, _, _), do: false

  defp same_audio?(%{wave: w, duration: d}, wave, duration)
       when is_list(w) and is_list(wave) and is_integer(d) and d > 0 and is_integer(duration),
       do: abs(d - duration) <= 3 and corr(w, wave) >= 0.93

  defp same_audio?(_, _, _), do: false

  @doc "Titolo e artisti normalizzati (nil se manca il titolo)."
  def loose(artist, title) do
    t = clean(title)

    if t == "" do
      nil
    else
      a = artist |> clean() |> String.split(" ", trim: true) |> Enum.sort() |> Enum.join(" ")
      a <> "|" <> t
    end
  end

  defp clean(nil), do: ""

  defp clean(s) do
    s
    |> to_string()
    |> String.normalize(:nfd)
    |> String.replace(~r/\p{Mn}/u, "")
    |> String.downcase()
    |> String.replace(~r/[\(\[]\s*original mix\s*[\)\]]/u, " ")
    |> String.replace(~r/\b(feat|ft|featuring|vs|x)\b\.?/u, " ")
    |> String.replace(~r/[^\p{L}\p{N}]+/u, " ")
    |> String.trim()
  end

  # Forma d'onda ridotta a 64 punti e normalizzata (media 0, scarto 1): confrontabile tra onde
  # di lunghezza diversa (180 o 400 punti). Onde piatte o finte non contano.
  @points 64
  def shape(peaks) when is_list(peaks) and length(peaks) >= 40 do
    n = length(peaks)
    arr = List.to_tuple(peaks)

    pts =
      for i <- 0..(@points - 1) do
        a = div(i * n, @points)
        b = max(a + 1, div((i + 1) * n, @points))
        vals = for k <- a..(b - 1), do: num(elem(arr, k))
        Enum.sum(vals) / length(vals)
      end

    mean = Enum.sum(pts) / @points
    sd = :math.sqrt(Enum.sum(Enum.map(pts, &((&1 - mean) ** 2))) / @points)
    if sd < 1.5, do: nil, else: Enum.map(pts, &((&1 - mean) / sd))
  end

  def shape(_), do: nil

  defp corr(a, b),
    do: a |> Enum.zip(b) |> Enum.map(fn {x, y} -> x * y end) |> Enum.sum() |> Kernel./(@points)

  defp num(v) when is_number(v), do: v
  defp num(_), do: 0

  defp int(v) when is_integer(v), do: v
  defp int(v) when is_float(v), do: round(v)

  defp int(v) when is_binary(v) do
    case Integer.parse(v) do
      {n, _} -> n
      :error -> nil
    end
  end

  defp int(_), do: nil
end
