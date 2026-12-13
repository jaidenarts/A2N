defmodule A2N.Workers.Push do
  @moduledoc "Invia una notifica a tutti i dispositivi di un utente."
  use Oban.Worker, queue: :push, max_attempts: 5
  require Ash.Query

  @impl Oban.Worker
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
