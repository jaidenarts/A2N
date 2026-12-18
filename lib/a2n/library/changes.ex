defmodule A2N.Library.Changes.RecomputeExpiry do
  @moduledoc "Ricalcola `expires_at` con i valori finali del brano, prima di salvarlo."
  use Ash.Resource.Change
  require Ash.Query

  @impl true
  def change(changeset, _opts, _context) do
    Ash.Changeset.before_action(changeset, fn changeset ->
      get = &Ash.Changeset.get_attribute(changeset, &1)

      attrs = %{
        scope: get.(:scope),
        in_set: get.(:in_set) || false,
        trashed_at: get.(:trashed_at),
        shared_at: get.(:shared_at),
        last_used_at: get.(:last_used_at),
        downloads_count: get.(:downloads_count) || 0
      }

      in_crate? =
        case changeset.action_type do
          :create -> false
          _ -> in_crate?(changeset.data.id)
        end

      # La rimozione dell'ultima crate non modifica il brano direttamente.
      released? =
        changeset.action.name == :recompute_expiry and is_nil(changeset.data.expires_at) and
          attrs.scope == :shared and is_nil(attrs.trashed_at) and not attrs.in_set and
          not in_crate?

      changeset =
        if released? do
          Ash.Changeset.force_change_attribute(changeset, :last_used_at, DateTime.utc_now())
        else
          changeset
        end

      attrs = %{attrs | last_used_at: Ash.Changeset.get_attribute(changeset, :last_used_at)}
      expiry = A2N.Library.Lifecycle.expires_at(attrs, in_crate?)
      changeset = Ash.Changeset.force_change_attribute(changeset, :expires_at, expiry)

      if changeset.data.expires_at != expiry do
        Ash.Changeset.force_change_attribute(changeset, :warned_at, nil)
      else
        changeset
      end
    end)
  end

  def in_crate?(track_id) do
    A2N.Library.CrateItem
    |> Ash.Query.filter(track_id == ^track_id)
    |> Ash.exists?(authorize?: false)
  end
end

defmodule A2N.Library.Changes.MarkUsed do
  @moduledoc "Un download (o un ripristino) conta come uso: riparte la finestra di 21 giorni."
  use Ash.Resource.Change

  @impl true
  def change(changeset, opts, _context) do
    now = DateTime.utc_now()
    changeset = Ash.Changeset.force_change_attribute(changeset, :last_used_at, now)

    changeset =
      if opts[:increment_downloads] do
        count = Ash.Changeset.get_attribute(changeset, :downloads_count) || 0
        Ash.Changeset.force_change_attribute(changeset, :downloads_count, count + 1)
      else
        changeset
      end

    if opts[:reset_shared] do
      Ash.Changeset.force_change_attribute(changeset, :shared_at, now)
    else
      changeset
    end
  end
end

defmodule A2N.Library.Changes.ToggleSet do
  @moduledoc "Mette o toglie un brano dal set. Toglierlo fa ripartire i 21 giorni."
  use Ash.Resource.Change

  @impl true
  def change(changeset, _opts, _context) do
    current = Ash.Changeset.get_attribute(changeset, :in_set) || false

    changeset
    |> Ash.Changeset.force_change_attribute(:in_set, !current)
    |> Ash.Changeset.force_change_attribute(:last_used_at, DateTime.utc_now())
  end
end

defmodule A2N.Library.Changes.Reopen do
  @moduledoc "\"Annulla\" una decisione presa da poco: la proposta torna in attesa."
  use Ash.Resource.Change

  @window_seconds 15 * 60

  @impl true
  def change(changeset, _opts, _context) do
    track = changeset.data
    decided_at = track.decided_at

    recent? =
      not is_nil(decided_at) and
        DateTime.diff(DateTime.utc_now(), decided_at, :second) in 0..@window_seconds

    decided? =
      {track.proposal_state, track.scope} in [{:accepted, :shared}, {:passed, :personal}]

    if decided? and recent? and track.downloads_count == 0 and is_nil(track.trashed_at) do
      # Anche una nuova proposta dello stesso brano può avere la stessa risposta.
      changeset
      |> Ash.Changeset.filter(
        scope: track.scope,
        proposal_state: track.proposal_state,
        proposed_to_id: track.proposed_to_id,
        decided_at: decided_at,
        updated_at: track.updated_at,
        downloads_count: 0,
        trashed_at: [is_nil: true]
      )
      |> Ash.Changeset.force_change_attribute(:scope, :proposal)
      |> Ash.Changeset.force_change_attribute(:proposal_state, :pending)
      |> Ash.Changeset.force_change_attribute(:decided_at, nil)
      |> Ash.Changeset.force_change_attribute(:shared_at, nil)
      |> Ash.Changeset.force_change_attribute(:pass_reason, nil)
    else
      Ash.Changeset.add_error(changeset,
        field: :proposal_state,
        message: "Non si può più annullare"
      )
    end
  end
end

defmodule A2N.Library.Changes.ApplyDestination do
  @moduledoc """
  Dove va un brano caricato:
    * `:shared`   → libreria condivisa (parte la finestra di 72 ore);
    * `:personal` → solo nella lista di chi carica, non scade;
    * `:propose`  → proposta all'altro DJ, che riceve una notifica.
  """
  use Ash.Resource.Change
  require Ash.Query

  @impl true
  def change(changeset, _opts, context) do
    actor = context.actor

    case Ash.Changeset.get_argument(changeset, :destination) do
      :personal ->
        changeset
        |> Ash.Changeset.force_change_attribute(:scope, :personal)
        |> Ash.Changeset.force_change_attribute(:note, nil)

      :propose ->
        propose(changeset, actor)

      _shared ->
        changeset
        |> Ash.Changeset.force_change_attribute(:scope, :shared)
        |> Ash.Changeset.force_change_attribute(:shared_at, DateTime.utc_now())
        |> Ash.Changeset.force_change_attribute(:note, nil)
    end
  end

  @doc "Trasforma il brano in una proposta per l'altro DJ e gli manda la notifica."
  def propose(changeset, actor) do
    case other_user(actor) do
      nil ->
        Ash.Changeset.add_error(changeset,
          field: :destination,
          message: "Non c'è nessuno a cui proporlo"
        )

      other ->
        changeset
        |> Ash.Changeset.force_change_attribute(:scope, :proposal)
        |> Ash.Changeset.force_change_attribute(:proposal_state, :pending)
        |> Ash.Changeset.force_change_attribute(:proposed_to_id, other.id)
        |> Ash.Changeset.force_change_attribute(:decided_at, nil)
        |> Ash.Changeset.force_change_attribute(:pass_reason, nil)
        |> Ash.Changeset.after_action(fn _changeset, track ->
          A2N.Notify.proposal(track, actor, other)
          {:ok, track}
        end)
    end
  end

  def other_user(nil), do: nil

  def other_user(actor) do
    A2N.Accounts.User
    |> Ash.Query.filter(id != ^actor.id)
    |> Ash.Query.limit(1)
    |> Ash.read_one!(authorize?: false)
  end
end

defmodule A2N.Library.Changes.ProposeToOther do
  @moduledoc "Proponi un brano della tua lista all'altro DJ."
  use Ash.Resource.Change

  @impl true
  def change(changeset, _opts, context) do
    A2N.Library.Changes.ApplyDestination.propose(changeset, context.actor)
  end
end
