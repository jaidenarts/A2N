defmodule A2N.LifecycleTest do
  use ExUnit.Case, async: true
  alias A2N.Library.Lifecycle

  @now DateTime.utc_now()

  defp hours(at), do: DateTime.diff(at, @now, :second) / 3600

  test "condiviso e mai scaricato: 72 ore dall'ingresso" do
    at =
      Lifecycle.expires_at(
        %{scope: :shared, in_set: false, trashed_at: nil, shared_at: @now, downloads_count: 0},
        false
      )

    assert_in_delta hours(at), 72, 0.01
  end

  test "scaricato: 21 giorni dall'ultimo uso" do
    at =
      Lifecycle.expires_at(
        %{
          scope: :shared,
          in_set: false,
          trashed_at: nil,
          shared_at: @now,
          last_used_at: @now,
          downloads_count: 1
        },
        false
      )

    assert_in_delta hours(at), 21 * 24, 0.01
  end

  test "in set, in una crate, personale o nel cestino: non scade" do
    base = %{scope: :shared, in_set: false, trashed_at: nil, shared_at: @now, downloads_count: 0}
    assert Lifecycle.expires_at(%{base | in_set: true}, false) == nil
    assert Lifecycle.expires_at(base, true) == nil
    assert Lifecycle.expires_at(%{base | scope: :personal}, false) == nil
    assert Lifecycle.expires_at(%{base | trashed_at: @now}, false) == nil
  end

  test "etichette brevi del tempo che resta" do
    assert Lifecycle.left_label(nil) == nil
    assert Lifecycle.left_label(DateTime.add(@now, 5 * 3600 + 120, :second)) == "5 h"
  end
end
