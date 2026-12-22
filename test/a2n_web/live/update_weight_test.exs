defmodule A2NWeb.UpdateWeightTest do
  @moduledoc "Quanto manda il server quando cambia un brano solo: la riga toccata, non tutta la lista."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2N.Library

  test "In set su un brano della serata manda solo quella riga", %{conn: conn} do
    nico = dj("Nico")
    {:ok, crate} = Library.create_crate("Sabato", %{scope: :shared}, actor: nico)

    tracks =
      for i <- 1..40, do: track(nico, :shared, %{title: "Brano #{i}", bpm: 120, key: "8A"})

    for t <- tracks, do: {:ok, _} = Library.add_to_crate(crate.id, t.id, actor: nico)
    {:ok, view, _} = conn |> log_in(nico) |> live("/crate/#{crate.id}")

    one = Enum.at(tracks, 20)
    sent = sent_bytes(view, fn -> render_hook(view, "toggle_set", %{"id" => one.id}) end)

    assert has_element?(view, ~s(#t-#{one.id} [data-inset][aria-pressed="true"]))
    # Prima erano 105 KB, tutta la serata: una riga pesa circa 3 KB e si porta dietro quella dopo
    assert sent < 8_000
  end

  # Peso in JSON di ciò che la pagina manda al browser mentre `fun` lavora, ricaricamento compreso
  defp sent_bytes(view, fun) do
    :erlang.trace(view.pid, true, [:send])
    fun.()
    total = collect(0)
    :erlang.trace(view.pid, false, [:send])
    total
  end

  defp collect(total) do
    receive do
      {:trace, _, :send, %Phoenix.Socket.Message{payload: payload}, _} ->
        collect(total + weigh(payload))

      {:trace, _, :send, %Phoenix.Socket.Reply{payload: payload}, _} ->
        collect(total + weigh(payload))

      # Il resto sono messaggi fra processi del server (PubSub, database): non viaggiano
      {:trace, _, :send, _, _} ->
        collect(total)
    after
      400 -> total
    end
  end

  defp weigh(payload), do: payload |> Phoenix.json_library().encode!() |> byte_size()
end
