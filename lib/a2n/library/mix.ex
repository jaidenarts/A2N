defmodule A2N.Library.Mix do
  @moduledoc """
  Brani che si mixano con quello in ascolto, come "Find Mixable Tracks" di Lexicon.

  Tonalità sulla ruota Camelot: stessa chiave, stessa cifra sull'altro anello (relativa
  maggiore/minore) oppure un passo a destra o a sinistra sullo stesso anello.
  BPM: entro il 6 % (quanto si sposta col pitch), contando anche metà e doppio tempo.
  """

  @bpm_window 0.06

  @doc "\"8A\" → {8, \"A\"}; nil se la tonalità non è in notazione Camelot."
  def parse(key) when is_binary(key) do
    case Regex.run(~r/^(\d{1,2})([AB])$/, key |> String.trim() |> String.upcase()) do
      [_, n, ring] ->
        n = String.to_integer(n)
        if n in 1..12, do: {n, ring}, else: nil

      _ ->
        nil
    end
  end

  def parse(_), do: nil

  @doc "3 stessa tonalità, 2 vicina o relativa, 0 non compatibile."
  def key_score(a, b) do
    case {parse(a), parse(b)} do
      {{n, ring}, {n, ring}} -> 3
      {{n, _}, {n, _}} -> 2
      {{n1, ring}, {n2, ring}} -> if abs(n1 - n2) in [1, 11], do: 2, else: 0
      _ -> 0
    end
  end

  @doc "Distanza relativa tra due BPM (0.02 = 2 %), contando metà e doppio tempo."
  def bpm_gap(a, b) when is_number(a) and is_number(b) and a > 0 and b > 0 do
    [b, b * 2, b / 2] |> Enum.map(&(abs(&1 - a) / a)) |> Enum.min()
  end

  def bpm_gap(_, _), do: nil

  @doc """
  I brani di `pool` più adatti a seguire `track`, al massimo `limit`.
  Restituisce `{brano, relazione}` con relazione `"same"`, `"near"` o `"bpm"`.
  """
  def suggestions(track, pool, limit \\ 6) do
    has_key? = parse(track.key) != nil

    pool
    |> Enum.uniq_by(& &1.id)
    |> Enum.reject(&(&1.id == track.id))
    |> Enum.map(fn c -> {c, key_score(track.key, c.key), bpm_gap(track.bpm, c.bpm)} end)
    |> Enum.filter(fn {_c, k, gap} ->
      if has_key?,
        do: k > 0 and (is_nil(gap) or gap <= @bpm_window),
        else: not is_nil(gap) and gap <= @bpm_window / 2
    end)
    |> Enum.sort_by(fn {_c, k, gap} -> {-k, gap || 1.0} end)
    |> Enum.take(limit)
    |> Enum.map(fn {c, k, _gap} -> {c, relation(k)} end)
  end

  @doc """
  Come suona il passaggio da `prev` a `next` nella scaletta: `{:good | :warn | :bad, testo}`,
  `nil` se mancano sia la tonalità sia il BPM. Giallo vuol dire che uno dei due va gestito
  (pitch o salto di tonalità), rosso tutti e due.
  """
  def transition(prev, next) do
    if t = trouble(prev, next) do
      keys = t.keys? && "#{String.upcase(prev.key)} → #{String.upcase(next.key)}"
      bpm = bpm_gap(prev.bpm, next.bpm) && "BPM #{shift(prev.bpm, next.bpm)}"
      problems = Enum.filter([t.far? && "tonalità lontana", t.shift && bpm], & &1)
      shown = if problems == [], do: [keys, bpm], else: [keys | problems]
      {t.level, shown |> Enum.filter(& &1) |> Enum.join(" · "), Enum.join(problems, " · ")}
    end
  end

  @doc """
  Cosa va gestito passando da `prev` a `next`: `level` come in `transition/2`, `far?` se la tonalità è
  lontana, `shift` di quanto cambia il tempo (`"+24%"`) se è oltre il pitch. `nil` se non si può dire.
  """
  def trouble(nil, _next), do: nil

  def trouble(prev, next) do
    keys? = parse(prev.key) != nil and parse(next.key) != nil
    gap = bpm_gap(prev.bpm, next.bpm)
    far? = keys? and key_score(prev.key, next.key) == 0
    shift = if gap && gap > @bpm_window, do: shift(prev.bpm, next.bpm)

    if keys? or gap do
      level = Enum.at([:good, :warn, :bad], Enum.count([far?, shift], & &1))
      %{level: level, keys?: keys?, far?: far?, shift: shift}
    end
  end

  # Differenza col tempo più vicino (anche metà o doppio), col segno
  defp shift(a, b) do
    target = Enum.min_by([b, b * 2, b / 2], &abs(&1 - a))
    pct = round((target - a) / a * 100)
    "#{if pct >= 0, do: "+", else: "−"}#{abs(pct)}%"
  end

  defp relation(3), do: "same"
  defp relation(2), do: "near"
  defp relation(_), do: "bpm"
end
