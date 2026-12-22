defmodule A2NWeb.SameRulesTest do
  @moduledoc """
  Quattro regole vivono sia qui sia nel browser: il titolo e la sua versione, cosa va gestito in un passaggio,
  le tonalità vicine, quando scade un brano. I casi stanno in `test/support/same_rules.json` e li legge anche
  `test/js/same_rules_test.mjs`: se una delle due parti cambia da sola, un test diventa rosso.
  """
  use ExUnit.Case, async: true

  alias A2N.Library.Mix
  alias A2NWeb.Present

  @cases "test/support/same_rules.json" |> File.read!() |> Jason.decode!()

  test "titolo e versione" do
    for [title, bpm, name, version] <- @cases["titles"] do
      assert Present.split_title(%{title: title, bpm: bpm}) == {name, version}
    end
  end

  test "cosa va gestito in un passaggio" do
    for [a, b, level, far, shift] = row <- @cases["passages"] do
      trouble = Mix.trouble(side(a), side(b))

      assert {if(trouble.level == :good, do: "", else: to_string(trouble.level)),
              trouble.far? || nil, trouble.shift} == {level, far, shift},
             inspect(row)
    end
  end

  test "le tonalità che reggono il passaggio" do
    for [key, near] <- @cases["near"], n <- 1..12, ring <- ~w(A B), other = "#{n}#{ring}" do
      trouble = Mix.trouble(%{key: key, bpm: nil}, %{key: other, bpm: nil})
      assert trouble.far? == other not in [key | near], "#{key} → #{other}"
    end
  end

  test "quando scade un brano, con l'ora italiana d'inverno e d'estate" do
    for [at, now, label] <- @cases["expiries"] do
      assert Present.expiry_label(time(at), time(now)) == label, "#{at} visto alle #{now}"
    end
  end

  defp side(%{"key" => key, "bpm" => bpm}), do: %{key: key, bpm: bpm}

  defp time(iso) do
    {:ok, at, 0} = DateTime.from_iso8601(iso)
    at
  end
end
