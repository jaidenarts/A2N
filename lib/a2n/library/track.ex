defmodule A2N.Library.Track do
  @moduledoc """
  Un brano. Lo stesso record passa da "proposta" a "condiviso" o "personale":
  così "Le tue proposte" conserva la storia di cosa ha deciso l'altro.
  """
  use Ash.Resource,
    otp_app: :a2n,
    domain: A2N.Library,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    notifiers: [Ash.Notifier.PubSub]

  alias A2N.Library.Changes

  @types [:original, :edit, :remix, :mashup, :bootleg, :tool]
  def types, do: @types

  postgres do
    table "tracks"
    repo A2N.Repo

    references do
      reference :owner, on_delete: :delete
      reference :proposed_to, on_delete: :nilify
    end

    custom_indexes do
      index [:scope, :trashed_at]
      index [:expires_at]
      index [:proposed_to_id, :proposal_state]
    end
  end

  attributes do
    uuid_primary_key :id

    attribute :title, :string, allow_nil?: false, public?: true, constraints: [max_length: 200]
    attribute :artist, :string, public?: true, constraints: [max_length: 200]
    attribute :genre, :string, public?: true, constraints: [max_length: 80]
    attribute :bpm, :integer, public?: true, constraints: [min: 0, max: 400]
    attribute :key, :string, public?: true, constraints: [max_length: 8]

    attribute :type, :atom,
      public?: true,
      allow_nil?: false,
      default: :original,
      constraints: [one_of: @types]

    attribute :duration_s, :integer, public?: true, default: 0
    attribute :size_bytes, :integer, public?: true, default: 0

    # Dove sta il file: chiave nel bucket privato (mai un URL pubblico)
    attribute :file_key, :string, allow_nil?: false

    # Copia per l'ascolto senza il tag ID3 pesante in testa (A2N.Workers.StreamCopy); nil se non serve
    attribute :stream_key, :string
    attribute :file_name, :string, public?: true
    attribute :content_type, :string, default: "audio/mpeg"
    attribute :cover_key, :string

    # La stessa copertina alle altre misure (cover_key è a 600 px): 256 px per le righe, un quinto del peso,
    # e fino a 1200 px per il lettore. nil sui brani di prima: si usa quella da 600.
    attribute :thumb_key, :string
    attribute :art_key, :string

    # Tinta della copertina: [croma, angolo, chiarezza] in OKLCH, croma 0 se è in bianco e nero
    attribute :tint, {:array, :float}, public?: true

    # Struttura del brano e onda a tre bande (A2N.Library.Shape). L'onda pesa e serve solo al brano in
    # ascolto: non si legge insieme alle liste, la chiede il lettore.
    attribute :grid, :map, public?: true
    attribute :wave, :string, select_by_default?: false

    # Tre colori della copertina, di prima: ora c'è `tint`. Nessuno la legge né la scrive più, la colonna
    # resta finché non si decide di toglierla
    attribute :palette, {:array, :string}, public?: true, default: []

    # Onda a una banda (400 punti): riconosce i doppioni, e si disegna se manca la struttura
    attribute :peaks, {:array, :integer}, public?: true, default: []

    attribute :scope, :atom,
      public?: true,
      allow_nil?: false,
      default: :shared,
      constraints: [one_of: [:shared, :personal, :proposal]]

    attribute :proposal_state, :atom,
      public?: true,
      constraints: [one_of: [:pending, :accepted, :passed]]

    attribute :note, :string, public?: true, constraints: [max_length: 240]

    # Perché l'altro ha passato la proposta (facoltativo, un tocco dopo "Passa")
    attribute :pass_reason, :atom,
      public?: true,
      constraints: [one_of: [:have_it, :not_my_style, :later]]

    attribute :downloads_count, :integer, public?: true, allow_nil?: false, default: 0
    attribute :in_set, :boolean, public?: true, allow_nil?: false, default: false
    attribute :shared_at, :utc_datetime_usec, public?: true
    attribute :last_used_at, :utc_datetime_usec, public?: true
    attribute :expires_at, :utc_datetime_usec, public?: true
    attribute :warned_at, :utc_datetime_usec
    attribute :decided_at, :utc_datetime_usec, public?: true
    attribute :trashed_at, :utc_datetime_usec, public?: true

    create_timestamp :inserted_at, public?: true
    update_timestamp :updated_at
  end

  relationships do
    belongs_to :owner, A2N.Accounts.User, allow_nil?: false, public?: true
    belongs_to :proposed_to, A2N.Accounts.User, public?: true
    has_many :crate_items, A2N.Library.CrateItem
  end

  actions do
    defaults [:read]

    read :library do
      filter expr(scope == :shared and is_nil(trashed_at))
      prepare build(sort: [shared_at: :desc])
    end

    read :mine do
      filter expr(scope == :personal and owner_id == ^actor(:id) and is_nil(trashed_at))
      prepare build(sort: [inserted_at: :desc])
    end

    read :inbox do
      filter expr(
               scope == :proposal and proposal_state == :pending and proposed_to_id == ^actor(:id) and
                 is_nil(trashed_at)
             )

      prepare build(sort: [inserted_at: :asc])
    end

    read :sent do
      filter expr(owner_id == ^actor(:id) and not is_nil(proposal_state))
      prepare build(sort: [inserted_at: :desc], limit: 30)
    end

    read :trashed do
      filter expr(not is_nil(trashed_at))
      prepare build(sort: [trashed_at: :desc])
    end

    create :upload do
      accept [
        :title,
        :artist,
        :genre,
        :bpm,
        :key,
        :type,
        :duration_s,
        :size_bytes,
        :file_key,
        :file_name,
        :content_type,
        :cover_key,
        :thumb_key,
        :art_key,
        :tint,
        :peaks,
        :grid,
        :wave,
        :note
      ]

      argument :destination, :atom do
        allow_nil? false
        default :shared
        constraints one_of: [:shared, :personal, :propose]
      end

      change relate_actor(:owner)
      change Changes.ApplyDestination
      change Changes.RecomputeExpiry

      # Copia per l'ascolto se il file ha un tag ID3 pesante (il job decide guardando i primi byte)
      change after_action(fn _changeset, track, _context ->
               {:ok, _} = Oban.insert(A2N.Workers.StreamCopy.new(%{track_id: track.id}))
               {:ok, track}
             end)
    end

    # Solo dal job della copia per l'ascolto
    update :set_stream do
      accept [:stream_key]
    end

    update :download do
      require_atomic? false
      accept []
      change {Changes.MarkUsed, increment_downloads: true}
      change Changes.RecomputeExpiry
    end

    update :toggle_set do
      require_atomic? false
      accept []
      change Changes.ToggleSet
      change Changes.RecomputeExpiry
    end

    update :set_type do
      accept [:type]
    end

    update :edit_meta do
      accept [:title, :artist, :genre, :bpm, :key]
    end

    # Forma d'onda, durata e BPM/tonalità stimati che arrivano dal browser dopo il caricamento
    # (succede nelle crate, dove il brano nasce appena finisce l'upload)
    update :set_shape do
      accept [:peaks, :duration_s, :bpm, :key, :grid, :wave, :art_key]
    end

    # Struttura, tinta e misure di copertina rifatte dal file, per un brano caricato prima che ci fossero
    update :remake do
      accept [:peaks, :grid, :wave, :tint, :thumb_key, :art_key]
    end

    # Dalla tua lista alla libreria condivisa (parte la finestra di 72 ore)
    update :share do
      require_atomic? false
      accept []
      validate attribute_equals(:scope, :personal), message: "Questo brano è già condiviso"
      change set_attribute(:scope, :shared)
      change set_attribute(:shared_at, &DateTime.utc_now/0)
      change Changes.RecomputeExpiry
    end

    # Dalla tua lista come proposta all'altro DJ (anche un brano che aveva passato)
    update :propose do
      require_atomic? false
      accept [:note]
      validate attribute_equals(:scope, :personal), message: "Si propone solo dalla tua lista"
      change Changes.ProposeToOther
      change Changes.RecomputeExpiry
    end

    update :accept do
      require_atomic? false
      accept []
      validate attribute_equals(:scope, :proposal), message: "Questa proposta è già stata decisa"

      change filter(
               expr(scope == :proposal and proposal_state == :pending and is_nil(trashed_at))
             )

      change set_attribute(:scope, :shared)
      change set_attribute(:proposal_state, :accepted)
      change set_attribute(:shared_at, &DateTime.utc_now/0)
      change set_attribute(:decided_at, &DateTime.utc_now/0)
      change Changes.RecomputeExpiry
    end

    update :pass do
      require_atomic? false
      accept []
      validate attribute_equals(:scope, :proposal), message: "Questa proposta è già stata decisa"

      change filter(
               expr(scope == :proposal and proposal_state == :pending and is_nil(trashed_at))
             )

      change set_attribute(:scope, :personal)
      change set_attribute(:proposal_state, :passed)
      change set_attribute(:decided_at, &DateTime.utc_now/0)
      change Changes.RecomputeExpiry
    end

    update :set_pass_reason do
      accept [:pass_reason]
      validate attribute_equals(:proposal_state, :passed), message: "La proposta non è passata"
    end

    # "Annulla" dopo Accetta o Passa: riporta la proposta in attesa (solo per pochi minuti)
    update :reopen do
      require_atomic? false
      accept []
      change Changes.Reopen
      change Changes.RecomputeExpiry
    end

    update :trash do
      require_atomic? false
      accept []
      change set_attribute(:trashed_at, &DateTime.utc_now/0)
      change Changes.RecomputeExpiry
    end

    update :restore do
      require_atomic? false
      accept []
      change set_attribute(:trashed_at, nil)
      change set_attribute(:warned_at, nil)
      change {Changes.MarkUsed, reset_shared: true}
      change Changes.RecomputeExpiry
    end

    # Azioni di sistema (lavori pianificati): si chiamano con authorize?: false
    update :recompute_expiry do
      require_atomic? false
      accept []
      change Changes.RecomputeExpiry
    end

    update :mark_warned do
      accept []
      change set_attribute(:warned_at, &DateTime.utc_now/0)
    end

    update :expire do
      require_atomic? false
      accept []
      change set_attribute(:trashed_at, &DateTime.utc_now/0)
      change Changes.RecomputeExpiry
    end

    destroy :purge do
      primary? true
    end
  end

  policies do
    policy action_type(:read) do
      authorize_if expr(scope == :shared)
      authorize_if expr(owner_id == ^actor(:id))
      authorize_if expr(scope == :proposal and proposed_to_id == ^actor(:id))
      authorize_if expr(exists(crate_items, crate.scope == :shared))
    end

    policy action(:upload) do
      authorize_if actor_present()
    end

    policy action(:download) do
      authorize_if expr(scope == :shared)
      authorize_if expr(owner_id == ^actor(:id))
      authorize_if expr(scope == :proposal and proposed_to_id == ^actor(:id))
      authorize_if expr(exists(crate_items, crate.scope == :shared))
    end

    policy action([:toggle_set, :set_type, :edit_meta, :trash, :restore]) do
      authorize_if expr(scope == :shared)
      authorize_if expr(owner_id == ^actor(:id))
    end

    policy action(:set_shape) do
      authorize_if expr(owner_id == ^actor(:id))
    end

    # Dati ricavati dal file, non scelte di chi l'ha caricato: li può rifare chi può ascoltare il brano
    policy action(:remake) do
      authorize_if expr(owner_id == ^actor(:id))
      authorize_if expr(scope == :shared)
    end

    policy action([:share, :propose]) do
      authorize_if expr(owner_id == ^actor(:id))
    end

    policy action([:accept, :pass, :reopen, :set_pass_reason]) do
      authorize_if expr(proposed_to_id == ^actor(:id))
    end

    policy action([:recompute_expiry, :mark_warned, :expire, :purge, :set_stream]) do
      forbid_if always()
    end
  end

  pub_sub do
    module A2NWeb.Endpoint
    prefix "library"
    publish_all :create, "changed"
    publish_all :update, "changed"
    publish_all :destroy, "changed"
  end
end
