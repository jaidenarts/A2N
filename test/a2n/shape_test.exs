defmodule A2N.ShapeTest do
  @moduledoc "La struttura del brano arriva dal browser: si salva solo se torna in ogni sua parte."
  use ExUnit.Case, async: true
  alias A2N.Library.Shape

  # 2 battute e 32 sedicesimi, tre bande: mezzo byte a colonna
  @bars Base.encode64(<<0x12, 0x34, 0x56>>)
  @wave Base.encode64(:binary.copy(<<0x9F>>, 48))

  defp shape(changes \\ %{}) do
    Map.merge(
      %{
        "bpm" => 124.5,
        "first" => 0.137,
        "beat1" => 2,
        "sure" => true,
        "dur" => 200.25,
        "drops" => [[16, 31.2], [48, 92.9]],
        "main" => 1,
        "bars" => @bars,
        "m" => 2,
        "wave" => @wave,
        "n" => 32
      },
      changes
    )
  end

  test "una struttura completa si salva: la griglia da una parte, l'onda dall'altra" do
    assert {:ok, %{grid: grid, wave: @wave}} = Shape.cast(shape())
    assert grid["bpm"] == 124.5
    assert grid["drops"] == [[16, 31.2], [48, 92.9]]
    assert grid["m"] == 2 and grid["n"] == 32
    refute Map.has_key?(grid, "wave")
    assert Shape.main_drop(grid) == 92.9
  end

  test "un brano senza drop resta senza" do
    assert {:ok, %{grid: grid}} = Shape.cast(shape(%{"drops" => [], "main" => nil}))
    assert Shape.main_drop(grid) == nil
    assert Shape.main_drop(nil) == nil
  end

  test "se un pezzo non torna si scarta tutto" do
    for change <- [
          %{"bpm" => 0},
          %{"bpm" => "124"},
          %{"beat1" => 4},
          %{"sure" => nil},
          %{"dur" => -1},
          # il drop principale deve essere uno dell'elenco, e ogni drop stare nel brano
          %{"main" => 2},
          %{"drops" => [[16, 900.0]]},
          %{"drops" => List.duplicate([1, 1.0], 40)},
          # la lunghezza dei dati deve corrispondere al numero di colonne
          %{"m" => 9},
          %{"n" => 31_000},
          %{"wave" => "non è base64"},
          %{"wave" => nil}
        ] do
      assert Shape.cast(shape(change)) == :error, inspect(change)
    end

    assert Shape.cast(nil) == :error
    assert Shape.cast(%{}) == :error
  end

  test "la tinta è una terna di numeri dentro i limiti del colore" do
    assert Shape.tint([0.12, 6.1, 0.4]) == [0.12, 6.1, 0.4]
    # bianco e nero: croma zero, un intero va bene
    assert Shape.tint([0, 0, 0.1]) == [0.0, 0.0, 0.1]

    for bad <- [nil, [], [1, 2], [0.9, 0, 0.5], [0.1, 9, 0.5], [0.1, 1, 2], ["a", 1, 1]],
        do: assert(Shape.tint(bad) == nil)
  end
end
