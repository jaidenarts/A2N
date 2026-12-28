# A2N

La libreria musicale condivisa di Nicolò e Andrea. Elixir, Phoenix LiveView, Ash, PostgreSQL, Oban; file su Tigris (Fly). Si installa sul telefono come app (PWA).

## Cosa fa

- **Libreria condivisa** con filtri per tipo (Originale, Edit, Remix, Mashup, Bootleg, Tool e acapella) e "In scadenza" in alto.
- **Regole di spazio**: un brano condiviso ha 72 ore per essere scaricato o messo "In set"; dopo il primo download scade dopo 21 giorni senza uso. "In set" e la presenza in una serata lo proteggono. Avviso push 24 ore prima, poi 7 giorni nel cestino, poi il file viene cancellato dal bucket. I brani personali non scadono.
- **Proposte**: carichi con "Proponi", all'altro arriva una notifica; lui ascolta e sceglie Accetta (entra in libreria nella sezione scelta) o Passa (resta nella tua lista). "Annulla" per pochi minuti.
- **La mia lista**: solo tua, non scade.
- **Serate** (nel codice: crate): in alto le copertine grandi, da scorrere: dove ti fermi parte la canzone. Sul Mac, al loro posto, chi suona sta in testa con la sua onda larga, e ogni riga della scaletta ha la sua in piccolo. Condivise o solo tue; si riempiono dalla libreria, dalla tua lista o caricando i file dentro; scaletta riordinabile; "Scarica tutta", ZIP, playlist M3U per rekordbox o Serato e "Copia tracklist".
- **Carica**: trascini i file sul computer o li scegli dal telefono; titolo, artista, BPM, tonalità (in Camelot) e copertina si leggono dai tag MP3.
- **Lettore**: il primo tocco fa partire un brano, il secondo ci entra. Sul telefono è una card: si tira su dalla barra in basso, si trascina giù per chiuderla, di lato si cambia brano, toccando la copertina si ferma e riparte. L'onda scorre sotto un cursore fermo: col dito si viaggia nel brano. Sotto c'è cosa viene dopo, con la prova del passaggio; toccando BPM e tonalità si apre cosa ci si mixa. Continua cambiando pagina; sul Mac chi suona sta in testa alle liste (Libreria, La mia lista, serate), con una barra in basso quando si scorre; nelle altre pagine resta a fianco.
- **Struttura del brano** (battute, drop, onda): la calcola il browser quando carichi un file. I brani caricati prima si completano da soli, alla prima visita da un computer.

## Primo avvio sul Mac

Serve PostgreSQL (con OrbStack: `docker run -d --name a2n-db -e POSTGRES_PASSWORD=postgres -p 5433:5432 postgres:17`).

```
mix setup                 # dipendenze, database, migrazioni, asset
mix a2n.dj tua@email.it "Nicolò" una-password-lunga
mix a2n.dj andrea@email.it "Andrea" un-altra-password
mix phx.server            # http://localhost:4000
```

Senza bucket configurato i file vanno in `priv/storage` (solo per provare in locale).

## Pubblicazione su Fly

```
fly launch --no-deploy                      # crea l'app (regione consigliata: fra)
fly mpg create                              # Postgres gestito, piano Development
fly mpg attach <id-del-cluster>             # imposta DATABASE_URL
fly storage create                          # bucket Tigris privato: imposta AWS_* e BUCKET_NAME
mix a2n.gen.vapid                           # stampa il comando per le chiavi delle notifiche
fly secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:tua@email.it
fly deploy
fly ssh console -C "/app/bin/a2n eval 'A2N.Release.cors(\"https://a2n-dj.fly.dev\")'"
fly ssh console -C "/app/bin/a2n eval 'A2N.Release.dj(\"tua@email.it\", \"Nicolò\", \"password\")'"
fly ssh console -C "/app/bin/a2n eval 'A2N.Release.dj(\"andrea@email.it\", \"Andrea\", \"password\")'"
```

La macchina resta sempre accesa (`min_machines_running = 1`): serve per gli avvisi e la pulizia di ogni ora. Fly controlla `/healthz` ogni 30 secondi (stato con `fly checks list -a a2n-dj`).

## Backup

- **Automatici di Fly**: il Postgres gestito fa le sue copie.
- **Nostri, ogni notte alle 2:41 (UTC)**: copia di utenti, brani e serate nel bucket, cartella `backups/`, ultime 30 copie. Non contiene i file audio (sono già nel bucket).
- Copia adesso: `fly ssh console -C "/app/bin/a2n eval 'A2N.Release.backup()'"`
- Elenco: `fly ssh console -C "/app/bin/a2n eval 'A2N.Release.backups() |> IO.inspect()'"`
- Ripristino su database vuoto: `fly ssh console -C "/app/bin/a2n eval 'A2N.Release.restore(\"backups/a2n-AAAA-MM-GG-HHMM.json.gz\", replace: true)'"` (con `replace: true` cancella i dati attuali).

## Errori

Facoltativo, ma senza non si vede nessun errore di produzione. L'app è già pronta (gestore dei log, dati della richiesta con le password oscurate, contesto delle LiveView): manca solo la chiave.

1. Su sentry.io crea un progetto di tipo **Elixir** e copia il **DSN** (Settings → Client Keys).
2. `fly secrets set SENTRY_DSN=<il DSN> -a a2n-dj` (la macchina riparte da sola).
3. Prova: `fly ssh console -a a2n-dj -C "/app/bin/a2n rpc 'Sentry.capture_message(\"Prova da A2N\", result: :sync) |> IO.inspect()'"`. Deve stampare `{:ok, ...}` e il messaggio compare su sentry.io.

Senza `SENTRY_DSN` l'app funziona uguale e Sentry non manda niente.

## Test

`mix test` (serve il database di prova sulla porta 5433, lo stesso container). Controllano soprattutto che i brani personali non si vedano dall'altro, le scadenze, i brani mixabili e il ripristino dei backup.

## Su iPhone

Apri il sito in Safari → Condividi → "Aggiungi alla schermata Home". Le notifiche push su iPhone arrivano solo così; poi nella barra laterale (o dal profilo) tocca "Attiva notifiche".

## Sicurezza

- Bucket privato: si scarica e si ascolta solo con URL firmati che durano un'ora (il lettore li riusa per 30 minuti).
- Nessuna registrazione aperta: gli account si creano con `mix a2n.dj` o `A2N.Release.dj`.
- Le regole di visibilità sono nelle policy Ash (`lib/a2n/library/*.ex`): i brani personali li vede solo chi li ha caricati, tranne quando sono dentro una crate condivisa.
- HTTPS forzato in produzione (`force_ssl`), password con bcrypt (AshAuthentication).

## Dove sta cosa

| Cartella | Contenuto |
| --- | --- |
| `lib/a2n/library/` | Brani, crate, regole di scadenza, notifiche |
| `lib/a2n/workers/` | Lavori di Oban: avvisi, cestino, notifiche push |
| `lib/a2n_web/live/` | Le pagine (LiveView) |
| `assets/js/a2n/` | `player.js` (motore), `now.js` (chi suona, nella pagina), `stage.js` (le liste sul Mac), `card.js` (dentro il brano, sul telefono), `inside.js` (dentro il brano, su Mac, iPad e in orizzontale), `wave.js` (l'onda), `profile.js` (il profilo), `touch.js` (i gesti col dito), `analysis.js` (la struttura), `rehearsal.js` (prova del passaggio: `mix_wave.js` le due onde, `mix_editor.js` come si regola, `transition.js` il suono), `hooks.js` (menu, finestre, liste) |
| `assets/css/` | `a2n.css` (la scala, in cima, e le pagine), `player.css`, `stage.css` (le liste sul Mac), `library.css` (la Libreria sul telefono), `rehearsal.css`, `profile.css` (il profilo) |
| `design/` | Prototipo e file del marchio |
