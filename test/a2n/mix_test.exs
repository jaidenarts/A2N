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

  describe "passaggio fra due brani della scaletta" do
    test "tonalità vicina e BPM entro il pitch: verde" do
      assert {:good, "8A → 9A · BPM +2%", ""} =
               Mix.transition(%{key: "8A", bpm: 124}, %{key: "9A", bpm: 126})
    end

    test "uno dei due fuori: giallo, e dice quale" do
      assert {:warn, "8A → 10A · tonalità lontana", "tonalità lontana"} =
               Mix.transition(%{key: "8A", bpm: 124}, %{key: "10A", bpm: 124})

      assert {:warn, "8A → 8A · BPM +13%", "BPM +13%"} =
               Mix.transition(%{key: "8A", bpm: 124}, %{key: "8A", bpm: 140})
    end

    test "tutti e due fuori: rosso" do
      assert {:bad, "8A → 3B · tonalità lontana · BPM +21%", "tonalità lontana · BPM +21%"} =
               Mix.transition(%{key: "8A", bpm: 124}, %{key: "3B", bpm: 150})
    end

    test "metà e doppio tempo contano come vicini" do
      assert {:good, _, ""} = Mix.transition(%{key: "8A", bpm: 140}, %{key: "8A", bpm: 70})
    end

    test "senza tonalità né BPM non giudica" do
      assert Mix.transition(%{key: nil, bpm: nil}, %{key: "8A", bpm: 124}) == nil
      assert Mix.transition(nil, %{key: "8A", bpm: 124}) == nil
      assert Mix.trouble(nil, %{key: "8A", bpm: 124}) == nil
      assert Mix.trouble(%{key: nil, bpm: nil}, %{key: "8A", bpm: 124}) == nil
    end

    test "con un dato solo giudica su quello" do
      assert {:good, "BPM +2%", ""} = Mix.transition(%{key: nil, bpm: 124}, %{key: nil, bpm: 126})
    end
  end
end
