// Cosa mettere dopo: i brani che si mixano con quello in ascolto, la coda, e la prova del passaggio.
import {$, bpmDelta, closeMenu, coverHtml, esc, nearKeys, passage, sheet, titleHtml, toast, use} from "./ui"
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
  <p class="dt num">${[["key", t.key], ["bpm", extra ? bpmDelta(from.bpm, t.bpm) : t.bpm && `${t.bpm} BPM`]].map(([name, value]) => value ? `<span class="${name}">${esc(value)}</span>` : "").join("")}</p>
  ${extra ? `<button class="ib" data-addnext="${t.id}" aria-label="Aggiungi ${esc(t.title)} a una serata">${use("plus")}</button><button class="ib" data-trymix="${t.id}" aria-label="Prova il passaggio verso ${esc(t.title)}">${use("mix")}</button>` : ""}</li>`
export const rows = (from, list, extra) => `<ol class="mixes">${list.map(t => row(from, t, extra)).join("")}</ol>`

// Chi viene dopo `t`, come suona il passaggio, e la prova. Si accende solo ciò che crea il problema
export function thenHtml(t, n) {
  const {level, key, bpm} = passage(t, n), text = [key, bpm].filter(Boolean).join(" · ") || ["Si mixa", n.bpm && `${n.bpm} BPM`, n.key].filter(Boolean).join(" · ")
  return `<button class="go" data-next="${n.id}" aria-label="Passa a ${esc(n.title)}"></button>${coverHtml(n)}
      <div class="tx"><p class="tt"><span>Poi</span> ${titleHtml(n)}</p><p class="dt num ${level}">${esc(text)}</p></div><button class="ghost" data-trymix="${n.id}" aria-label="Prova il passaggio verso ${esc(n.title)}">${use("mix")}Prova</button>`
}

// Senza mixabili non si lascia un vuoto: si dice cosa cercare
export function noMixes(t, but) {
  const near = nearKeys(t.key)
  if (!near.length && !t.bpm) return "Servono BPM o tonalità: aggiungili da Info e modifica."
  const keys = near.length && `in ${near[0]}, ${near[1]} o ${near[2]}`, tempo = t.bpm && `fra ${Math.ceil(t.bpm * .94)} e ${Math.floor(t.bpm * 1.06)} BPM`
  return `Nessun ${but ? "altro " : ""}brano in libreria. Cercane uno ${[keys, tempo].filter(Boolean).join(", ")}.`
}

// Nella card del telefono non c'è posto per l'elenco: è un foglio, coi numeri entro cui il passaggio regge
let shut = null
// Lo stesso elenco sul Mac sta in un riquadro accanto ai BPM (stage.js)
export function mixList(m, t) {
  const near = nearKeys(t.key), range = [t.bpm && `Da ${Math.ceil(t.bpm * .94)} a ${Math.floor(t.bpm * 1.06)} BPM`, near.length && [near[0], near[1], t.key].join(", ") + ` o ${near[2]}`].filter(Boolean).join(" · ")
  $("h2", m).insertAdjacentHTML("afterend", `${range ? `<p class="num">${esc(range)}</p>` : ""}<div data-mixed><p class="note">Cerco in libreria…</p></div>`)
  const box = $("[data-mixed]", m), show = list => { box.innerHTML = list.length ? rows(t, list, true) : `<p class="note">${noMixes(t)}</p>` }
  if (mixesOf(t)) show(mixesOf(t)); else loadMixes(t).then(show).catch(() => { $(".note", box).textContent = "Non riesco a cercarli: riprova quando torni in linea." })
}
export function mixSheet(t) {
  sheet("<h2>Si mixa con</h2>", (m, close) => {
    mixList(m, t)
    shut = close
    // Il menu delle serate esce dal basso anche lui: uno alla volta
    m.addEventListener("click", e => { if (e.target.closest("[data-addnext]")) close() })
  })
}
Player.listen(what => { if (what === "track") { shut?.(); shut = null } })

document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-next],[data-trymix],[data-addnext]"); if (!b) return
  // Prima di suonare la serata mostra già cosa viene dopo: il brano mostrato diventa quello da cui si passa
  if ($("#stage")) Player.choose()
  if (b.dataset.trymix) return tryMix(b)
  const t = find(b.dataset.next || b.dataset.addnext); if (!t) return
  // Il menu delle serate prende il posto del riquadro da cui si sceglie: si apre dallo stesso pulsante
  if (b.dataset.addnext) {
    const from = b.closest(".pop") && $("[data-mixpop]")
    if (from) closeMenu(true)
    return window.A2N_PAGE?.crateSub(from || b, t)
  }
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
    opener: btn,
    urls: () => Player.urlsFor(a, b), shapes: () => Promise.all([a, b].map(t => Player.loadShape(t))),
    finish(mode, at) {
      Player.giveBack(resume && mode !== "switch" && mode !== "continue")
      if (mode === "switch") return
      if (mode === "continue") return Player.play(b, list, {seconds: at})
      if (mode === "error") toast("Non riesco a preparare questo passaggio")
    }
  })
  resume = Player.lend(rehearsal)
  rehearsal.prepare()
}
