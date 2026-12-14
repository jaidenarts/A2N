defmodule A2N.VisibilityTest do
  @moduledoc "Le regole che contano di più: i brani personali restano personali."
  use A2N.DataCase, async: false
  import A2N.Fixtures
  alias A2N.Library
  alias A2N.Library.{Queries, Track}

  setup do
    %{nico: dj("Nico"), andrea: dj("Andrea")}
  end

  test "un brano personale lo vede solo chi l'ha caricato", %{nico: nico, andrea: andrea} do
    t = track(nico, :personal)

    assert Enum.any?(Queries.mine(nico), &(&1.id == t.id))
    refute Enum.any?(Queries.mine(andrea), &(&1.id == t.id))
    refute Enum.any?(Queries.library(andrea), &(&1.id == t.id))
    assert {:error, _} = Ash.get(Track, t.id, actor: andrea)
  end

  test "l'altro non può modificare, condividere o eliminare un brano personale", %{
    nico: nico,
    andrea: andrea
  } do
    t = track(nico, :personal)

    assert {:error, _} = Library.edit_track(t, %{title: "Rubato"}, actor: andrea)
    assert {:error, _} = Library.share_track(t, actor: andrea)
    assert {:error, _} = Library.trash_track(t, actor: andrea)
  end

  test "un brano condiviso lo vedono entrambi e scade in 72 ore", %{nico: nico, andrea: andrea} do
    t = track(nico, :shared)

    assert Enum.any?(Queries.library(andrea), &(&1.id == t.id))
    assert t.expires_at
    assert_in_delta DateTime.diff(t.expires_at, DateTime.utc_now(), :second) / 3600, 72, 0.1
  end

  test "una proposta la vede solo chi la riceve", %{nico: nico, andrea: andrea} do
    t = track(nico, :propose)

    assert Enum.any?(Queries.inbox(andrea), &(&1.id == t.id))
    refute Enum.any?(Queries.inbox(nico), &(&1.id == t.id))
    refute Enum.any?(Queries.library(andrea), &(&1.id == t.id))
  end

  test "un brano personale dentro una crate condivisa lo vede anche l'altro", %{
    nico: nico,
    andrea: andrea
  } do
    t = track(nico, :personal)
    {:ok, crate} = Library.create_crate("Sabato", actor: nico)
    {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)

    assert {:ok, _} = Ash.get(Track, t.id, actor: andrea)
  end

  test "Metti in libreria: dal personale al condiviso", %{nico: nico, andrea: andrea} do
    t = track(nico, :personal)
    {:ok, shared} = Library.share_track(t, actor: nico)

    assert shared.scope == :shared
    assert Enum.any?(Queries.library(andrea), &(&1.id == t.id))
  end
end
