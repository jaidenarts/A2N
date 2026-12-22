// Cosa mettere dopo: i brani che si mixano con quello in ascolto, la coda, e la prova del passaggio.
import {$, bpmDelta, coverHtml, esc, nearKeys, sheet, titleHtml, toast, use} from "./ui"
import {audioContext} from "./audio_context"
import * as Player from "./player"

// La prova (~60 KB con audio, filtri e time-stretch) si scarica solo al primo uso. Si comincia entrando in un brano, a
// telefono libero, o appena dito o mouse vanno su "Prova": così al tocco di solito è già pronta.
let module = null
export const warmRehearsal = () => (module ||= import("./rehearsal").catch(e => { module = null; throw e }))
for (const ev of ["pointerover", "focusin"]) {
  document.addEventListener(ev, e => { if (e.target.closest?.("[data-trymix]")) warmRehearsal().catch(() => {}) }, {passive: true})
}

// Dipendono da BPM e tonalità: se si correggono in "Info e modifica" si richiedono
const cache = new Map(), keyOf = t => [t?.id, t?.bpm, t?.key].join()
export const mixesOf = t => cache.get(keyOf(t))
export async function loadMixes(t) {
  const key = keyOf(t)
  if (!cache.has(key)) cache.set(key, (await Player.ask("mixable", {id: t.id}))?.tracks || [])
  return cache.get(key)
}
const find = id => (mixesOf(Player.current()) || []).find(t => t.id === id) || Player.inQueue(id)

// Una riga di "Si mixa con" o della coda: tocchi e parte. `extra`: aggiungi a una serata e prova il passaggio
const row = (from, t, extra) => `<li class="row" data-id="${t.id}">
  <button class="go" data-next="${t.id}" aria-label="Ascolta ${esc(t.title)}"></button>${coverHtml(t)}
  <div class="tx"><p class="tt">${titleHtml(t)}</p><p class="ar">${esc(t.artist || "")}</p></div>
  <p class="dt num"><span class="key">${esc(t.key || "")}</span><span class="bpm">${esc(extra ? bpmDelta(from.bpm, t.bpm) : t.bpm ? `${t.bpm} BPM` : "")}</span></p>
  ${extra ? `<button class="ib" data-addnext="${t.id}" aria-label="Aggiungi ${esc(t.title)} a una serata">${use("plus")}</button><button class="ib" data-trymix="${t.id}" aria-label="Prova il passaggio verso ${esc(t.title)}">${use("mix")}</button>` : ""}</li>`
export const rows = (from, list, extra) => `<ol class="mixes">${list.map(t => row(from, t, extra)).join("")}</ol>`

// Senza mixabili non si lascia un vuoto: si dice cosa cercare
export function noMixes(t, but) {
  const near = nearKeys(t.key)
  if (!near.length && !t.bpm) return "Servono BPM o tonalità: aggiungili da Info e modifica."
  const keys = near.length && `in ${near[0]}, ${near[1]} o ${near[2]}`, tempo = t.bpm && `fra ${Math.ceil(t.bpm * .94)} e ${Math.floor(t.bpm * 1.06)} BPM`
  return `Nessun ${but ? "altro " : ""}brano in libreria. Cercane uno ${[keys, tempo].filter(Boolean).join(", ")}.`
}

// Telefono: tutto quello che può venire dopo, in un foglio dal basso
export function openAfter(t) {
  const queued = Player.upcoming(3)
  sheet(`<h2>Dopo “${esc(t.title)}”</h2>
    ${queued.length ? `<h3>In coda</h3>${rows(t, queued, true)}` : ""}
    <h3>Si mixa con</h3><div data-mixes><p class="note">Cerco in libreria…</p></div>`, box => {
    loadMixes(t).then(all => all.filter(m => !queued.some(q => q.id === m.id))).then(list => { $("[data-mixes]", box).innerHTML = list.length ? rows(t, list, true) : `<p class="note">${noMixes(t)}</p>` })
      .catch(() => { $("[data-mixes]", box).innerHTML = `<p class="note">Non riesco a cercarli: riprova quando torni in linea.</p>` })
  })
}

document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-next],[data-trymix],[data-addnext]"); if (!b) return
  if (b.dataset.trymix) return tryMix(b)
  const t = find(b.dataset.next || b.dataset.addnext); if (!t) return
  if (b.dataset.addnext) return window.A2N_PAGE?.crateSub(b, t)
  Player.play(t, Player.inQueue(t.id) ? null : mixesOf(Player.current()))
})

// Il brano in ascolto resta fermo dov'è per tutta la prova
let opening = false
async function tryMix(btn) {
  const a = Player.current(), b = find(btn.dataset.trymix)
  if (Player.lent() || opening || !a || !b || a.id === b.id) return
  // Il motore audio nasce qui, dentro il tocco e prima di ogni attesa: su iPhone, creato dopo il download
  // del modulo (qualche secondo su rete lenta) resterebbe sospeso e la prova sarebbe muta.
  audioContext()
  opening = true
  btn.classList.add("busy")
  let mod
  try { mod = await warmRehearsal() } catch (_) { return toast("Non riesco a caricare la prova del passaggio") } finally {
    opening = false
    btn.classList.remove("busy")
  }
  // Nel frattempo è cambiato brano o si è usciti: niente prova
  if (Player.lent() || Player.current()?.id !== a.id || !btn.isConnected) return
  const {cue, drop, seconds} = Player.entry(b), list = Player.inQueue(b.id) ? null : mixesOf(a)
  let resume = false
  const rehearsal = mod.openRehearsal({
    a, b, source: cue ? {seconds, label: "Cue"} : drop ? {seconds: drop, label: "Drop"} : null,
    urls: () => Player.urlsFor(a, b),
    finish(mode, at) {
      Player.giveBack(resume && mode !== "switch" && mode !== "continue")
      if (mode === "switch") return
      if (mode === "continue") return Player.play(b, list, {seconds: at})
      if (mode === "error") toast("Non riesco a preparare questo passaggio")
      if (btn.isConnected) btn.focus({preventScroll: true})
    }
  })
  resume = Player.lend(rehearsal)
  rehearsal.prepare()
}
