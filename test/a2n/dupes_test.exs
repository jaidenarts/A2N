defmodule A2N.DupesTest do
  use ExUnit.Case, async: true
  alias A2N.Library.Dupes

  defp wave(seed, n) do
    for i <- 0..(n - 1) do
      base = if rem(div(i * 8, n), 3) == 0, do: 30, else: 85
      base + rem(i * seed, 7)
    end
  end

  defp t(attrs) do
    Map.merge(
      %{
        id: "a",
        title: "Yo Perreo Sola",
        artist: "Bad Bunny & KARYO",
        owner_id: "u",
        shared_at: nil,
        inserted_at: ~U[2026-12-10 10:00:00Z],
        size_bytes: 9_000_000,
        duration_s: 166,
        peaks: []
      },
      attrs
    )
  end

  test "stesso file: stessa dimensione e durata" do
    idx = Dupes.index([t(%{})])

    assert {%{id: "a"}, :same_file} =
             Dupes.find(idx, %{"title" => "Altro nome", "size" => 9_000_000, "duration" => 166})
  end

  test "stessa onda anche con nome e dimensione diversi (180 contro 400 punti)" do
    idx = Dupes.index([t(%{peaks: wave(3, 180)})])

    assert {_, :same_audio} =
             Dupes.find(idx, %{
               "title" => "track01",
               "size" => 5,
               "duration" => 167,
               "peaks" => wave(3, 400)
             })

    assert Dupes.find(idx, %{
             "title" => "track01",
             "size" => 5,
             "duration" => 200,
             "peaks" => wave(3, 400)
           }) == nil
  end

  test "stesso titolo con artisti in altro ordine, accenti e Original Mix" do
    idx = Dupes.index([t(%{title: "Café (Original Mix)", artist: "Ana feat. Bo"})])

    assert {_, :same_name} =
             Dupes.find(idx, %{"title" => "CAFE", "artist" => "Bo, Ana", "size" => 1})

    assert Dupes.find(idx, %{
             "title" => "Café (Extended Mix)",
             "artist" => "Ana feat. Bo",
             "size" => 1
           }) == nil
  end

  test "onde piatte non fanno scattare l'avviso" do
    idx = Dupes.index([t(%{peaks: List.duplicate(100, 180)})])

    assert Dupes.find(idx, %{
             "title" => "x",
             "size" => 2,
             "duration" => 166,
             "peaks" => List.duplicate(100, 400)
           }) == nil
  end
end
