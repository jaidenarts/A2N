defmodule A2N.ExportTest do
  use ExUnit.Case, async: true
  alias A2N.Export.{Id3, Zip}

  @info %{
    title: "Midnight Pressure",
    artist: "Nova",
    genre: "House",
    bpm: 126,
    key: "8A",
    comment: "Remix"
  }

  defp syncsafe(n),
    do:
      <<Bitwise.band(Bitwise.bsr(n, 21), 0x7F), Bitwise.band(Bitwise.bsr(n, 14), 0x7F),
        Bitwise.band(Bitwise.bsr(n, 7), 0x7F), Bitwise.band(n, 0x7F)>>

  defp v23_tag(frames),
    do: <<"ID3", 3, 0, 0, syncsafe(byte_size(frames))::binary, frames::binary>>

  defp v23_frame(id, data), do: <<id::binary, byte_size(data)::32, 0, 0, data::binary>>

  defp frames(<<"ID3", maj, _, _, a, b, c, d, rest::binary>>) do
    size =
      Bitwise.bor(
        Bitwise.bor(Bitwise.bsl(a, 21), Bitwise.bsl(b, 14)),
        Bitwise.bor(Bitwise.bsl(c, 7), d)
      )

    <<body::binary-size(^size), audio::binary>> = rest
    {walk(body, maj), audio}
  end

  defp walk(<<id::binary-size(4), size::binary-size(4), _f::binary-size(2), rest::binary>>, maj)
       when id != <<0, 0, 0, 0>> do
    n =
      if maj == 4,
        do: (fn <<a, b, c, d>> -> a * 2_097_152 + b * 16_384 + c * 128 + d end).(size),
        else: :binary.decode_unsigned(size)

    <<data::binary-size(^n), more::binary>> = rest
    [{id, data} | walk(more, maj)]
  end

  defp walk(_, _), do: []

  defp utf16(<<1, 0xFF, 0xFE, s::binary>>),
    do: :unicode.characters_to_binary(s, {:utf16, :little}, :utf8)

  test "tonalità Camelot in notazione musicale" do
    assert Id3.musical_key("8A") == "Am"
    assert Id3.musical_key("11b") == "A"
    assert Id3.musical_key("Fm") == "Fm"
  end

  test "un MP3 senza tag riceve un tag nuovo davanti all'audio" do
    audio = <<0xFF, 0xFB, 0x90, 0x00>> <> :binary.copy(<<1>>, 5000)
    out = [audio] |> Id3.stream(@info) |> Enum.join()
    {fr, rest} = frames(out)
    assert rest == audio
    ids = Map.new(fr)
    assert utf16(ids["TBPM"]) == "126"
    assert utf16(ids["TKEY"]) == "Am"
    assert utf16(ids["TIT2"]) == "Midnight Pressure"
    assert ids["COMM"] =~ "eng"
  end

  test "il tag esistente tiene la copertina e perde solo i campi che riscriviamo, anche a pezzi" do
    apic = v23_frame("APIC", :binary.copy(<<7>>, 3000))

    old =
      v23_tag(
        v23_frame("TBPM", <<0, "90">>) <>
          apic <> v23_frame("TIT2", <<0, "Vecchio">>) <> :binary.copy(<<0>>, 200)
      )

    audio = :binary.copy(<<9>>, 4000)
    file = old <> audio
    # spezzato in pezzi piccoli, come arriva dal bucket
    chunks =
      for <<c::binary-size(97) <- binary_part(file, 0, div(byte_size(file), 97) * 97)>>, do: c

    chunks =
      chunks ++ [binary_part(file, div(byte_size(file), 97) * 97, rem(byte_size(file), 97))]

    out = chunks |> Id3.stream(@info) |> Enum.join()
    {fr, rest} = frames(out)
    assert rest == audio
    assert Enum.count(fr, fn {id, _} -> id == "TBPM" end) == 1
    assert {"APIC", :binary.copy(<<7>>, 3000)} in fr
    assert utf16(Map.new(fr)["TIT2"]) == "Midnight Pressure"
  end

  test "lo zip si apre e contiene i file nell'ordine" do
    files = [
      {"Crate/01 - Uno.mp3", ["ab", "cd"]},
      {"Crate/02 - Due è.mp3", "efg"},
      {"Crate/Crate.m3u8", "#EXTM3U\n"}
    ]

    {:ok, parts} = Zip.write(files, [], fn data, acc -> {:ok, [acc, data]} end)
    bin = IO.iodata_to_binary(parts)
    sizes = Enum.map(files, fn {name, content} -> {name, IO.iodata_length(content)} end)
    assert Zip.check_size(sizes) == {:ok, byte_size(bin)}
    {:ok, list} = :zip.unzip(bin, [:memory])

    assert list == [
             {~c"Crate/01 - Uno.mp3", "abcd"},
             {String.to_charlist("Crate/02 - Due è.mp3"), "efg"},
             {~c"Crate/Crate.m3u8", "#EXTM3U\n"}
           ]
  end

  test "il limite ZIP comprende il nome UTF-8, le intestazioni e l'indice" do
    {:ok, overhead} = Zip.check_size([{"è.mp3", 0}])
    max = Zip.max_bytes()
    assert {:ok, ^max} = Zip.check_size([{"è.mp3", max - overhead}])
    assert {:error, :too_large} = Zip.check_size([{"è.mp3", max - overhead + 1}])
    assert {:error, :too_large} = Zip.check_size([{String.duplicate("è", 32_768), 0}])
  end

  test "la versione dipende dall'ordine e dai tag esportati, non dai contatori" do
    a = %{id: "a", title: "Prima", bpm: 132, downloads_count: 0}
    b = %{id: "b", title: "Seconda"}
    version = Zip.version("Sabato", [a, b])
    assert version == Zip.version("Sabato", [%{a | downloads_count: 3}, b])
    refute version == Zip.version("Sabato", [b, a])
    refute version == Zip.version("Sabato", [%{a | bpm: 130}, b])
  end

  test "nomi di file sicuri per chiavette" do
    assert Zip.safe_name(~s(AC/DC: "Back" <In> Black?.)) == "AC DC Back In Black"
    assert Zip.safe_name("   ") == "A2N"
  end
end
