defmodule A2N.BackupTest do
  use A2N.DataCase, async: false
  import A2N.Fixtures
  alias A2N.Library.Queries

  test "esporta, svuota e ripristina: tornano utenti, brani e crate" do
    nico = dj("Nico")
    andrea = dj("Andrea")
    shared = track(nico, :shared, %{title: "Condiviso", bpm: 124, key: "8A", peaks: [10, 50, 90]})
    _mine = track(andrea, :personal, %{title: "Solo mio"})
    {:ok, crate} = A2N.Library.create_crate("Sabato", actor: nico)
    {:ok, _} = A2N.Library.add_to_crate(crate.id, shared.id, actor: nico)

    {:ok, bin} = A2N.Backup.export()
    Repo.query!("TRUNCATE crate_items, crates, push_subscriptions, tracks, tokens, users CASCADE")
    assert Queries.library(nico) == []

    {:ok, counts} = A2N.Backup.restore_binary(bin)
    assert counts["users"] == 2
    assert counts["tracks"] == 2
    assert counts["crates"] == 1
    assert counts["crate_items"] == 1

    [back] = Queries.library(nico)
    assert back.title == "Condiviso"
    assert back.bpm == 124
    assert back.peaks == [10, 50, 90]
    assert [%{title: "Solo mio"}] = Queries.mine(andrea)
  end

  test "un secondo ripristino non duplica niente" do
    nico = dj("Nico")
    track(nico, :shared)
    {:ok, bin} = A2N.Backup.export()

    assert {:ok, %{"tracks" => 0, "users" => 0}} = A2N.Backup.restore_binary(bin)
  end
end
