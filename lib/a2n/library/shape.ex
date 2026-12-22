defmodule A2N.Library.Shape do
  @moduledoc """
  La struttura di un brano ricavata dal file nel browser (`assets/js/a2n/analysis.js`): BPM esatto,
  dove cade il primo battito, quale battito è l'uno, i drop, e l'onda a tre bande.

  Arriva dal browser, quindi qui si controlla: o torna in ogni parte, o non si salva niente. Il lettore
  può fidarsi di quello che trova.

    * `grid`: ciò che serve a contare le battute e a disegnare il brano intero (circa 0,5 KB)
    * `wave`: tre bande per mezzo byte a ogni sedicesimo (circa 3,5 KB), solo per il brano in ascolto
  """

  @max_drops 24
  # Un'ora a 200 BPM: 12.000 sedicesimi l'ora per ogni 50 BPM
  @max_columns 48_000

  @doc "Controlla la struttura mandata dal browser: `{:ok, %{grid: mappa, wave: testo}}` oppure `:error`."
  def cast(%{"bpm" => bpm, "first" => first, "beat1" => beat1, "sure" => sure, "dur" => dur} = s)
      when is_number(bpm) and bpm >= 40 and bpm <= 250 and is_number(first) and first > -2 and
             beat1 in 0..3 and is_boolean(sure) and is_number(dur) and dur > 0 and dur < 14_400 do
    with {:ok, drops, main} <- drops(s["drops"], s["main"], dur),
         :ok <- columns(s["bars"], s["m"]),
         :ok <- columns(s["wave"], s["n"]) do
      grid =
        s
        |> Map.take(~w(bpm first beat1 sure dur bars m n))
        |> Map.merge(%{"drops" => drops, "main" => main})

      {:ok, %{grid: grid, wave: s["wave"]}}
    end
  end

  def cast(_), do: :error

  @doc "Secondo in cui entra il drop principale, o nil."
  def main_drop(%{"drops" => drops, "main" => main}) when is_integer(main) do
    case Enum.at(drops, main) do
      [_bar, at] -> at
      _ -> nil
    end
  end

  def main_drop(_), do: nil

  @doc "Tinta della copertina, `[croma, angolo, chiarezza]` in OKLCH, o nil se non è valida."
  def tint([c, h, l]) when is_number(c) and is_number(h) and is_number(l) do
    if c >= 0 and c <= 0.5 and h >= 0 and h < 6.2832 and l >= 0 and l <= 1,
      do: [c * 1.0, h * 1.0, l * 1.0]
  end

  def tint(_), do: nil

  defp drops([], nil, _dur), do: {:ok, [], nil}

  defp drops(drops, main, dur)
       when is_list(drops) and length(drops) <= @max_drops and is_integer(main) and main >= 0 and
              main < length(drops) do
    valid? = fn
      [bar, at] -> is_integer(bar) and bar >= 0 and is_number(at) and at >= 0 and at <= dur
      _ -> false
    end

    if Enum.all?(drops, valid?), do: {:ok, drops, main}, else: :error
  end

  defp drops(_, _, _), do: :error

  # Tre bande in fila, mezzo byte a colonna: la lunghezza deve tornare con il numero di colonne
  defp columns(data, n) when is_binary(data) and is_integer(n) and n > 0 and n <= @max_columns do
    case Base.decode64(data) do
      {:ok, bin} when byte_size(bin) == 3 * div(n + 1, 2) -> :ok
      _ -> :error
    end
  end

  defp columns(_, _), do: :error
end
