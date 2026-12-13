defmodule A2N.Library do
  @moduledoc """
  La libreria condivisa di Nicolò e Andrea: brani, proposte, liste personali e crate.

  Regole di vita di un brano condiviso (vedi `A2N.Library.Lifecycle`):
  72 ore dall'ingresso per essere scaricato o messo "In set", poi 21 giorni senza uso.
  "In set" e la presenza in una crate lo proteggono. I brani personali non scadono.
  Un brano scaduto va nel cestino per 7 giorni, poi il file viene cancellato.
  """
  use Ash.Domain, otp_app: :a2n

  resources do
    resource A2N.Library.Track do
      define :get_track, action: :read, get_by: [:id]
      define :upload_track, action: :upload
      define :download_track, action: :download
      define :toggle_set, action: :toggle_set
      define :set_track_type, action: :set_type, args: [:type]
      define :accept_proposal, action: :accept
      define :pass_proposal, action: :pass
      define :reopen_proposal, action: :reopen
      define :trash_track, action: :trash
      define :restore_track, action: :restore
      define :share_track, action: :share
      define :propose_track, action: :propose
      define :edit_track, action: :edit_meta
    end

    resource A2N.Library.Crate do
      define :get_crate, action: :read, get_by: [:id]
      define :list_crates, action: :read
      define :create_crate, action: :create, args: [:name]
      define :rename_crate, action: :rename, args: [:name]
      define :destroy_crate, action: :destroy
    end

    resource A2N.Library.CrateItem do
      define :add_to_crate, action: :add, args: [:crate_id, :track_id]
      define :remove_from_crate, action: :destroy
    end

    resource A2N.Library.PushSubscription do
      define :subscribe_push, action: :subscribe
    end
  end
end
