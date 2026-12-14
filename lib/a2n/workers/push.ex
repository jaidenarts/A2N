defmodule A2N.Workers.Push do
  @moduledoc "Invia una notifica a tutti i dispositivi di un utente."
  use Oban.Worker, queue: :push, max_attempts: 5
  require Ash.Query

  @impl Oban.Worker
  def perform(%Oban.Job{args: %{"only_if" => %{"track_id" => id, "state" => state}} = args}) do
    # Notifica di una decisione: parte solo se nel frattempo nessuno ha premuto "Annulla"
    case Ash.get(A2N.Library.Track, id, authorize?: false) do
      {:ok, %{proposal_state: s, decided_at: %DateTime{} = at, trashed_at: nil}} ->
        # I job già in coda prima di questo controllo non hanno decided_at.
        timestamp = args["only_if"]["decided_at"]

        if Atom.to_string(s) == state and
             (is_nil(timestamp) or DateTime.to_iso8601(at) == timestamp),
           do: perform(%Oban.Job{args: Map.delete(args, "only_if")}),
           else: :ok

      _ ->
        :ok
    end
  end

  def perform(%Oban.Job{args: %{"user_id" => user_id, "payload" => payload}}) do
    A2N.Library.PushSubscription
    |> Ash.Query.filter(user_id == ^user_id)
    |> Ash.read!(authorize?: false)
    |> Enum.each(fn sub ->
      case A2N.WebPush.send(sub, payload) do
        {:error, :gone} -> Ash.destroy!(sub, authorize?: false)
        _ -> :ok
      end
    end)

    :ok
  end
end
