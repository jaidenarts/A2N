defmodule A2N.ProposalsUsageTest do
  @moduledoc "Notifiche delle proposte, pagina Proposte, spazio usato e pulizia dei file orfani."
  use A2NWeb.ConnCase, async: false
  use Oban.Testing, repo: A2N.Repo
  import A2N.Fixtures
  alias A2N.Library

  test "la proposta manda una notifica con brano, dati e messaggio su righe separate" do
    nico = dj("Nico")
    andrea = dj("Andrea")

    t =
      track(nico, :propose, %{
        title: "I Like It",
        artist: "Cardi B",
        bpm: 100,
        key: "9B",
        type: :remix,
        note: "acapella"
      })

    assert_enqueued(worker: A2N.Workers.Push, args: %{"user_id" => andrea.id})
    [job] = all_enqueued(worker: A2N.Workers.Push)
    assert job.args["payload"]["title"] == "Nico ti propone un brano"
    assert job.args["payload"]["body"] == "I Like It — Cardi B\nRemix · 100 BPM · 9B\n“acapella”"
    assert t.proposal_state == :pending
  end

  test "la risposta a chi propone parte dopo e solo se la decisione è ancora quella" do
    nico = dj("Nico")
    andrea = dj("Andrea")
    t = track(nico, :propose)
    {:ok, t} = Ash.get(Library.Track, t.id, actor: andrea)
    {:ok, accepted} = Library.accept_proposal(t, actor: andrea)

    {:ok, _} = A2N.Notify.decision(accepted, andrea)
    # riletto dalla coda (come lo vedrà il worker: chiavi stringa)
    job = [worker: A2N.Workers.Push] |> all_enqueued() |> Enum.find(& &1.args["only_if"])

    assert job.args["only_if"] == %{
             "track_id" => t.id,
             "state" => "accepted",
             "decided_at" => DateTime.to_iso8601(accepted.decided_at)
           }

    assert job.args["user_id"] == nico.id
    assert job.args["payload"]["title"] == "Andrea ha accettato la tua proposta"
    assert DateTime.compare(job.scheduled_at, DateTime.utc_now()) == :gt

    # "Annulla": la proposta torna in attesa e la notifica non deve partire
    {:ok, _} = Library.reopen_proposal(accepted, actor: andrea)
    assert :ok = perform_job(A2N.Workers.Push, job.args)
  end

  test "Proposte: con niente da decidere una riga sola e subito le proposte in attesa", %{
    conn: conn
  } do
    nico = dj("Nico")
    _andrea = dj("Andrea")
    track(nico, :propose, %{title: "Aspetta risposta"})

    html = conn |> log_in(nico) |> get(~p"/proposte") |> html_response(200)
    assert html =~ "Niente da decidere"
    assert html =~ "In attesa"
    assert html =~ "Aspetta risposta"
    refute html =~ ~s(id="deck")
  end

  test "spazio usato: byte per persona, cestino a parte, 5 GB gratuiti" do
    nico = dj("Nico")
    track(nico, :shared, %{size_bytes: 3_000_000})
    t = track(nico, :shared, %{size_bytes: 2_000_000})
    {:ok, _} = Library.trash_track(t, actor: nico)

    u = A2N.Usage.summary()
    assert u.free == 5 * 1024 * 1024 * 1024
    me = Enum.find(u.people, &(&1.owner_id == nico.id))
    assert me.bytes == 5_000_000
    assert me.trash == 2_000_000
    assert me.count == 1
    assert u.total >= 5_000_000
    assert u.cost == 0.0
  end

  test "file orfani: solo brani e copertine senza brano, più vecchi di 2 giorni" do
    now = ~U[2026-12-14 04:00:00Z]
    cutoff = DateTime.add(now, -2, :day)
    known = MapSet.new(["audio/usato.mp3"])
    old = DateTime.add(now, -3, :day)

    assert A2N.Workers.Orphans.orphan?(
             %{key: "audio/mai-salvato.mp3", last_modified: old},
             known,
             cutoff
           )

    assert A2N.Workers.Orphans.orphan?(
             %{key: "covers/vecchia.jpg", last_modified: old},
             known,
             cutoff
           )

    refute A2N.Workers.Orphans.orphan?(
             %{key: "audio/usato.mp3", last_modified: old},
             known,
             cutoff
           )

    refute A2N.Workers.Orphans.orphan?(
             %{key: "audio/appena-caricato.mp3", last_modified: now},
             known,
             cutoff
           )

    refute A2N.Workers.Orphans.orphan?(
             %{key: "backups/a2n-2026.json.gz", last_modified: old},
             known,
             cutoff
           )

    refute A2N.Workers.Orphans.orphan?(
             %{key: "audio/senza-data.mp3", last_modified: nil},
             known,
             cutoff
           )
  end
end
