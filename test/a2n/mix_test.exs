defmodule A2N.MixTest do
  use ExUnit.Case, async: true
  alias A2N.Library.Mix

  test "legge la notazione Camelot" do
    assert Mix.parse("8A") == {8, "A"}
    assert Mix.parse(" 12b ") == {12, "B"}
    assert Mix.parse("13A") == nil
    assert Mix.parse("Am") == nil
    assert Mix.parse(nil) == nil
  end

  test "tonalità compatibili sulla ruota" do
    assert Mix.key_score("8A", "8A") == 3
    assert Mix.key_score("8A", "8B") == 2
    assert Mix.key_score("8A", "9A") == 2
    assert Mix.key_score("8A", "7A") == 2
    assert Mix.key_score("12A", "1A") == 2
    assert Mix.key_score("8A", "10A") == 0
    assert Mix.key_score("8A", "9B") == 0
  end

  test "BPM: conta anche metà e doppio tempo" do
    assert Mix.bpm_gap(128, 64) == 0.0
    assert_in_delta Mix.bpm_gap(124, 126), 0.016, 0.001
    assert Mix.bpm_gap(nil, 120) == nil
  end

  test "suggerimenti: prima la stessa tonalità, poi le vicine, mai il brano stesso" do
    t = %{id: 1, key: "8A", bpm: 124}

    pool = [
      t,
      %{id: 2, key: "8B", bpm: 126},
      %{id: 3, key: "3A", bpm: 124},
      %{id: 4, key: "8A", bpm: 140},
      %{id: 6, key: "8A", bpm: 123}
    ]

    assert [{%{id: 6}, "same"}, {%{id: 2}, "near"}] = Mix.suggestions(t, pool)
  end
end
