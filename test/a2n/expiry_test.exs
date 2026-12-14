defmodule A2N.ExpiryTest do
  use A2N.DataCase, async: false
  use Oban.Testing, repo: A2N.Repo
  import A2N.Fixtures
  alias A2N.Library
  alias A2N.Library.{Lifecycle, Track}
  alias A2N.Workers.Lifecycle, as: Worker

  setup do
    %{user: dj("Nico")}
  end

  test "tolto dal set, un brano mai scaricato ha 21 giorni pieni", %{user: user} do
    t = track(user, :shared)
    assert DateTime.diff(t.expires_at, t.shared_at) == Lifecycle.first_window()
    {:ok, protected} = Library.toggle_set(t, actor: user)
    assert is_nil(protected.expires_at)
    {:ok, released} = Library.toggle_set(protected, actor: user)
    assert released.downloads_count == 0
    assert DateTime.diff(released.expires_at, released.last_used_at) == 21 * 86_400

    half = DateTime.add(released.expires_at, -div(Lifecycle.idle_window(), 2), :second)
    assert_in_delta Lifecycle.left_fraction(half, released), 0.5, 0.001

    Worker.expire(DateTime.add(t.expires_at, 1, :second))
    assert is_nil(Ash.get!(Track, t.id, actor: user).trashed_at)
  end

  test "il tempo riparte una sola volta, dopo la rimozione dell'ultima protezione", %{user: user} do
    t = track(user, :shared)
    {:ok, first} = Library.create_crate("Prima", actor: user)
    {:ok, last} = Library.create_crate("Ultima", actor: user)
    {:ok, item} = Library.add_to_crate(first.id, t.id, actor: user)
    {:ok, _} = Library.add_to_crate(last.id, t.id, actor: user)
    current = fn -> Ash.get!(Track, t.id, actor: user) end
    assert is_nil(current.().expires_at)
    {:ok, pinned} = Library.toggle_set(current.(), actor: user)
    {:ok, unpinned} = Library.toggle_set(pinned, actor: user)
    assert is_nil(unpinned.expires_at)
    :ok = Ash.destroy(item, actor: user)
    assert is_nil(current.().expires_at)
    before_release = DateTime.utc_now()
    :ok = Library.destroy_crate(last, actor: user)
    released = current.()
    assert DateTime.compare(released.last_used_at, before_release) != :lt
    assert DateTime.diff(released.expires_at, released.last_used_at) == Lifecycle.idle_window()
  end

  test "ogni nuova scadenza permette un unico avviso", %{user: user} do
    t = track(user, :shared)
    warn = fn t -> Worker.warn_expiring(DateTime.add(t.expires_at, -3600, :second)) end
    warn.(t)
    warn.(t)
    assert length(all_enqueued(worker: A2N.Workers.Push)) == 1
    warned = Ash.get!(Track, t.id, actor: user)
    assert warned.warned_at
    {:ok, used} = Library.download_track(warned, actor: user)
    assert is_nil(used.warned_at)
    assert DateTime.diff(used.expires_at, used.last_used_at) == Lifecycle.idle_window()
    warn.(used)
    warn.(used)
    assert length(all_enqueued(worker: A2N.Workers.Push)) == 2
  end

  test "il ripristino senza download conserva la finestra iniziale", %{user: user} do
    {:ok, trashed} = Library.trash_track(track(user, :shared), actor: user)
    {:ok, restored} = Library.restore_track(trashed, actor: user)
    assert DateTime.diff(restored.expires_at, restored.shared_at) == Lifecycle.first_window()
  end
end
