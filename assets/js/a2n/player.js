// L'ascolto: audio, coda, indirizzi dei file, schermata di blocco, tastiera e l'orologio di tutto ciò che si muove col
// brano. Vive fuori dalle pagine (layout principale), quindi la musica continua cambiando sezione.
// Cosa si vede sta altrove: now.js (barra in basso, pannello del Mac, riga, fila) e inside.js (dentro il brano).
import {T, fmt, toast} from "./ui.js"
import {barAt, countdown, openShape, secondsAt} from "./wave.js"
import {findTint} from "./tint.js"

const audio = new Audio()
audio.preload = "none"
let cur = null          // brano in ascolto (oggetto dal data-track della riga)
let queue = []          // coda: i brani della lista da cui è partito l'ascolto
let switching = false   // brano scelto, file non ancora partito: la posizione è `startAt`, non quella del brano prima
let attempt = 0         // ogni partenza ha il suo numero: se nel frattempo si cambia brano o ci si ferma, quella vecchia non suona
let loaded = null       // il brano che sta davvero nell'audio: finché non arriva quello nuovo è ancora quello di prima
let waiting = false     // la rete non tiene il passo
let startAt = 0
let guest = null        // la prova del passaggio, mentre l'audio è suo
let offered = null      // Mac, niente in ascolto: il primo brano della pagina, pronto a partire

export const current = () => cur
export const shown = () => cur || offered?.track || null
export function offer(track, list) { offered = track ? {track, list} : null }
// Un file che non si carica lascia l'audio "in riproduzione": per noi è fermo
const stopped = () => audio.paused || !!audio.error
export const isPlaying = () => !!cur && (switching || !stopped())
export const isWaiting = () => !!cur && (switching || (waiting && !stopped()))
const ready = () => !switching && loaded === cur?.id && audio.readyState >= 1
export const position = () => ready() ? audio.currentTime : startAt
// Scelto ma mai partito (rete caduta, fermato prima che arrivasse), o rotto a metà: play lo fa ricominciare da dov'era
export const broken = () => !!cur && !switching && (loaded !== cur.id || !!audio.error)
const moving = () => !!cur && !switching && !waiting && !stopped()

// "track" cambia brano, "state" parte o si ferma, "shape" arriva l'onda, "data" cambiano i dati del brano, "queue" l'ordine di chi
// viene dopo, "tick" il tempo va
const listeners = new Set()
export const listen = fn => listeners.add(fn)
const emit = what => { for (const fn of listeners) fn(what) }

// ---- Il server ----
// Finché la pagina non è collegata le domande aspettano: un brano toccato nel frattempo si accende subito e parte appena
// arriva l'indirizzo, invece di dare errore. Se prima della risposta la pagina cambia o la rete cade, si rifanno alla
// pagina dopo. Quelle senza risposta scadono.
let send = null
const asked = new Set()
export function connect(fn) { send = fn; for (const again of asked) again() }
export const ask = (event, params) => new Promise((resolve, reject) => {
  let timer = 0
  const end = (settle, value) => { clearTimeout(timer); asked.delete(go); settle(value) }
  const go = () => {
    if (!send) return
    clearTimeout(timer); timer = setTimeout(() => end(reject, new Error("timeout")), 12000)
    send(event, params, reply => end(resolve, reply))
  }
  asked.add(go); go()
})

// Indirizzi firmati già pronti, così al tocco il brano parte senza chiedere niente al server:
// - le prime righe ce l'hanno dentro, le altre lo ricevono in blocco all'apertura della pagina (warmUrls);
// - appena il dito tocca una riga si chiede il suo, se manca (warm): arriva prima del rilascio;
// - mentre ascolti si preparano il brano dopo e quello prima.
// Gli indirizzi valgono un'ora dalla firma; si riusano per 30 minuti.
const urls = new Map()   // id → {p: Promise<url>, at: ms della firma}
const URL_FRESH = 30 * 60 * 1000
const freshUrl = id => { const hit = urls.get(id); return hit && Date.now() - hit.at < URL_FRESH ? hit : null }
function urlFor(id, track) {
  const hit = freshUrl(id); if (hit) return hit.p
  if (track?.url && track.urlAt && Date.now() - track.urlAt * 1000 < URL_FRESH) {
    urls.set(id, {p: Promise.resolve(track.url), at: track.urlAt * 1000}); return urls.get(id).p
  }
  const p = ask("play_url", {id}).then(r => { if (!r?.url) throw new Error("niente file"); return r.url }).catch(e => { urls.delete(id); throw e })
  urls.set(id, {p, at: Date.now()})
  return p
}
export function warm(id) { if (id && !freshUrl(id)) urlFor(id).catch(() => {}) }
let warming = null
export function warmUrls(ids) {
  const missing = [...new Set(ids)].filter(id => id && !freshUrl(id))
  if (!missing.length || warming) return
  warming = ask("urls", {ids: missing.slice(0, 500)}).then(r => {
    const at = r?.at ? r.at * 1000 : Date.now()
    for (const [id, url] of Object.entries(r?.urls || {})) urls.set(id, {p: Promise.resolve(url), at})
  }).catch(() => {}).finally(() => { warming = null })
}

// ---- Struttura e onda ----
// Pesano 5 KB a brano: si chiedono per quello in ascolto e per i vicini in coda, e restano in memoria.
const shapes = new Map()   // id → {p, s}: s è pronta (null se il brano non ha un'onda), o non c'è finché si aspetta
export const shapeOf = id => shapes.get(id)?.s
const awaited = id => shapes.has(id) && shapes.get(id).s === undefined
export function loadShape(t) {
  let hit = shapes.get(t.id)
  if (!hit) {
    hit = {p: ask("wave", {id: t.id}).then(r => {
      hit.s = openShape(r, t.dur)
      if (cur?.id === t.id) { emit("shape"); tick() }
      return hit.s
    }).catch(() => { shapes.delete(t.id) })}
    shapes.set(t.id, hit)
    if (shapes.size > 60) shapes.delete(shapes.keys().next().value)
  }
  return hit.p
}

// ---- Ascoltare ----
export const beside = (id, d) => { const i = queue.findIndex(t => t.id === id); return i < 0 || queue.length < 2 ? null : queue[(i + d + queue.length) % queue.length] }
const around = d => beside(cur?.id, d)
export const next = () => around(1)
export const previous = () => around(-1)
// Chi viene dopo il brano mostrato: prima di suonare, quello dopo nella lista da cui partirebbe
export const following = () => {
  if (cur) return next()
  const {track, list} = offered || {}, i = list?.findIndex(t => t.id === track.id) ?? -1
  return i < 0 || list.length < 2 ? null : list[(i + 1) % list.length]
}
// Il brano mostrato diventa quello scelto, ma non parte: ci si può spostare dentro, o provarne il passaggio
export function choose() {
  if (cur || !offered) return
  queue = offered.list; cur = offered.track; startAt = 0
  emit("track"); align(); tick(); loadShape(cur)
}
// La scaletta da cui si sta ascoltando ha cambiato ordine: dopo viene chi si vede dopo
export function requeue(list) {
  if (!cur || !list.view || queue.view !== list.view || !list.some(t => t.id === cur.id) || list.map(t => t.id).join() === queue.map(t => t.id).join()) return
  queue = list; emit("queue")
}
export const upcoming = n => { const i = queue.findIndex(t => t.id === cur?.id); return i < 0 ? [] : Array.from({length: Math.min(n, queue.length - 1)}, (_, k) => queue[(i + k + 1) % queue.length]) }
export const inQueue = id => queue.find(t => t.id === id)

export async function play(track, list, {seconds = 0} = {}) {
  if (!track) return
  guest?.close("switch")
  if (list) queue = list
  if (cur?.id === track.id && !seconds) { toggle(); return }
  const mine = ++attempt
  switching = true; waiting = false; startAt = seconds
  audio.pause()
  // Al primo brano l'indirizzo può arrivare dopo il tocco: load() dentro il gesto fa sì che l'iPhone
  // accetti il play() anche allora
  if (!audio.src) audio.load()
  cur = track
  emit("track"); align(); tick()
  loadShape(track)
  findTint(track).then(found => { if (found && cur?.id === track.id) emit("data") }).catch(() => {})
  try {
    const url = await urlFor(track.id, track)
    if (mine !== attempt) return
    // Partenza da un punto preciso (drop): il frammento #t lo capiscono Safari e Chrome
    audio.src = seconds ? `${url}#t=${seconds}` : url
    loaded = track.id
    waiting = true
    const started = audio.play()
    switching = false
    await started
    setTimeout(() => prepareAround(track.id), 1500)
  } catch (e) {
    // Tocchi veloci su più brani: il play() del brano lasciato viene interrotto dal successivo
    // (AbortError). Non è un errore: l'avviso serve solo se è il brano scelto per ultimo a non partire.
    // NotAllowedError: l'iPhone vuole prima un tocco. Il brano resta scelto col suo play, e il file si toglie: così il prossimo
    // tocco, ovunque sia, sblocca l'audio (qui sotto)
    if (mine === attempt && e?.name === "NotAllowedError") { loaded = null; audio.removeAttribute("src"); audio.load() }
    else if (mine === attempt && e?.name !== "AbortError") toast(navigator.onLine === false ? "Sei offline: il brano non parte" : `Non riesco a far partire “${track.title}”`)
  } finally {
    if (mine === attempt) { switching = false; sync() }
  }
  lockScreen(track)
}
function prepareAround(id) {
  if (cur?.id !== id) return
  for (const t of [around(1), around(-1)]) if (t) urlFor(t.id, t).catch(() => {})
  const after = next()
  if (after) loadShape(after)
  // La copertina grande di chi suona: entrare è il gesto più probabile, e pesa un cinquantesimo del brano
  if (cur.art) new Image().src = cur.art
}

// L'iPhone lascia partire l'audio solo dopo un tocco. load() dentro il primo, qualunque sia, vale per tutta la visita e non fa rumore:
// così una canzone può partire anche quando si fermano le copertine di una serata (covers.js)
for (const ev of ["touchend", "click"]) addEventListener(ev, () => { if (!audio.src) audio.load() }, {capture: true, passive: true})

export function toggle() {
  if (guest) return guest.toggle()
  if (!cur) return offered && play(offered.track, offered.list)
  if (switching) return hush()
  if (broken()) return again()
  audio.paused ? audio.play().catch(() => {}) : audio.pause()
}
// Fermato prima che il file arrivasse: resta scelto e non parte da solo
function hush() { attempt++; switching = false; sync() }
function again() {
  const t = cur, seconds = startAt
  // L'indirizzo che ha dato errore può essere scaduto: se ne chiede uno nuovo
  if (audio.error) { urls.delete(t.id); delete t.url }
  cur = null; play(t, null, {seconds})
}
export function step(d) {
  const t = !guest && around(d)
  if (t) { cur = null; play(t) }
}
export function seek(seconds) {
  if (guest || !cur) return
  if (ready()) audio.currentTime = seconds
  else startAt = seconds
  align(true); tick()
}

// Dove si comincia ad ascoltare: il punto scritto nella nota, se c'è, o una battuta prima del drop
const cueSeconds = text => { const m = /^(\d{1,3}):([0-5]\d)$/.exec(text); return m ? m[1] * 60 + +m[2] : null }
export const validCue = (text, duration) => { const at = cueSeconds(text); return at !== null && (!duration || at < duration) }
export const positionFor = id => cur?.id === id && !switching ? fmt(audio.currentTime) : null
export const entry = t => t.cue && validCue(t.cue, t.dur) ? {seconds: cueSeconds(t.cue), label: "Da " + t.cue, cue: true}
  : t.drop > 0 ? {seconds: Math.max(0, t.drop - (t.bpm ? 240 / t.bpm : 2)), label: "Dal drop · " + fmt(t.drop), drop: t.drop}
    : {seconds: 0, label: "Ascolta dall’inizio"}
export function playDrop(track, list) {
  if (!track) return
  const {seconds, label} = entry(track)
  if (cur?.id === track.id) {
    guest?.close("switch")
    if (list) queue = list
    seek(seconds)
    if (!isPlaying()) toggle()
  } else play(track, list, {seconds})
  toast(label)
}

// La prova del passaggio prende l'audio e lo rende. Ritorna se il brano stava suonando.
export function lend(g) { const was = isPlaying(); if (switching) hush(); guest = g; audio.pause(); return was }
export function giveBack(resume) {
  guest = null
  if (resume) broken() ? again() : audio.play().catch(() => toast("Premi play per riprendere il brano"))
}
export const lent = () => !!guest
export const urlsFor = (...tracks) => Promise.all(tracks.map(t => urlFor(t.id, t)))

// Se il brano cambia (tipo, "In set", condivisione) si aggiornano i dati senza interrompere
export function refresh(track) {
  if (!track) return
  const queued = inQueue(track.id), known = cur?.id === track.id ? cur : queued
  // La struttura è arrivata adesso (analisi finita, o rifatta da un computer): l'onda in memoria è quella vecchia
  if (known && (known.drop !== track.drop || String(known.tint) !== String(track.tint))) shapes.delete(track.id)
  if (queued) Object.assign(queued, track)
  if (cur?.id !== track.id) return
  const before = JSON.stringify(cur)
  cur = {...cur, ...track}
  if (JSON.stringify(cur) !== before) { emit("data"); loadShape(cur) }
}

// ---- L'orologio ----
// Barre, onda e tessere sono animazioni lunghe quanto il brano: le esegue la scheda grafica, anche a pagina occupata.
// Qui si rimettono d'accordo con l'audio: a ogni partenza, pausa o salto, e quando si staccano di più di 45 ms.
// Ritorna come staccarsi: chi esce di scena si ferma dov'è, non salta all'inizio del brano nuovo.
const riders = new Set()
// `stops`: le tappe in mezzo, [a che punto del brano, dove]
export function ride(el, from, to, seconds, stops = []) {
  const a = el.animate([{transform: from}, ...stops.map(([offset, transform]) => ({offset, transform})), {transform: to}], {duration: Math.max(1, seconds * 1000), fill: "both"})
  a.pause()
  riders.add(a)
  follow(a, true)
  return () => { if (!riders.delete(a)) return; if (el.isConnected) el.style.transform = getComputedStyle(el).transform; a.cancel() }
}
let held = null // mentre si trascina la linea del brano: il punto sotto il dito
function follow(a, force) {
  // Una barra nascosta sta ferma: la scheda grafica non la prende, e per farla camminare il browser ricalcolerebbe la pagina
  // a ogni fotogramma. Si rimette in pari quando ricompare (now.js)
  if (!a.effect.target.getClientRects().length) { if (a.playState === "running") a.pause(); return }
  const want = (held ?? position()) * 1000
  if (force || Math.abs((a.currentTime || 0) - want) > 45) a.currentTime = want
  if (moving() && held === null) { if (a.playState !== "running") a.play() } else if (a.playState === "running") a.pause()
}
export function align(force) {
  for (const a of riders) {
    if (a.effect?.target?.isConnected) follow(a, force)
    else { a.cancel(); riders.delete(a) }
  }
}

// I testi cambiano quando scatta il secondo o comincia una battuta: ci si sveglia lì, non sessanta volte al secondo
let timer = 0
const put = (sel, write) => { for (const el of document.querySelectorAll(sel)) write(el) }
export function tick() {
  clearTimeout(timer)
  if (!cur) return
  const t = held ?? position(), s = shapeOf(cur.id), length = s?.dur || cur.dur || audio.duration || 0
  // Finché l'onda non arriva non si sa se c'è un drop: meglio niente che una frase che cambia dopo un attimo
  const [say, much] = awaited(cur.id) ? ["", ""] : countdown(s, t, length)
  const now = fmt(t), left = "−" + fmt(length - t)
  put("[data-count]", el => { if (el._said !== say + much) { el._said = say + much; el.innerHTML = say && `${say}<b>${much}</b>` } })
  put("[data-now]", el => { if (el.textContent !== now) el.textContent = now })
  put("[data-left]", el => { if (el.textContent !== left) el.textContent = left })
  put("[data-scrub]", el => { el.setAttribute("aria-valuemax", Math.round(length)); el.setAttribute("aria-valuenow", Math.round(t)); el.setAttribute("aria-valuetext", `${now} di ${fmt(length)}`) })
  emit("tick")
  if (!moving() || held !== null || document.hidden) return
  let wait = 1 - t % 1
  if (s?.sure) { const n = barAt(s, t) + .02; wait = Math.min(wait, (Math.ceil(n + 1e-3) - n) * s.bar) }
  timer = setTimeout(tick, Math.max(40, wait * 1000 + 8))
}
export function hold(seconds) { held = seconds; align(true); tick() }
// Il dito si stacca: il brano salta lì, o resta dov'era se il gesto non vale
export function release(to) { held = null; if (to !== null) seek(to); else { align(true); tick() } }

function sync() { align(); tick(); emit("state") }
audio.addEventListener("waiting", () => { waiting = true; sync() })
audio.addEventListener("playing", () => { waiting = false; sync() })
audio.addEventListener("play", sync)
audio.addEventListener("pause", sync)
audio.addEventListener("seeked", () => { align(true); tick() })
audio.addEventListener("timeupdate", () => { if (ready()) startAt = audio.currentTime; align() })
audio.addEventListener("error", sync)
audio.addEventListener("ended", () => step(1))
document.addEventListener("visibilitychange", () => { if (!document.hidden) { align(true); tick() } })

// ---- Schermata di blocco, Centro di controllo, cuffie e auto ----
// Copertina, titolo, play/pausa, brano precedente e successivo, barra per spostarsi e salti di 10 secondi.
const MS = "mediaSession" in navigator ? navigator.mediaSession : null
function lockScreen(t) {
  if (!MS || !t) return
  try {
    const image = (src, size, type) => ({src: new URL(src, location.href).href, sizes: `${size}x${size}`, type})
    const artwork = [t.cover && image(t.cover, 600, "image/jpeg"), image("/images/icon-512.png", 512, "image/png")].filter(Boolean)
    MS.metadata = new MediaMetadata({title: t.title, artist: [t.artist, t.bpm && `${t.bpm} BPM`, t.key].filter(Boolean).join(" · "), album: `A2N · ${(T[t.type] || T.original).label}`, artwork})
  } catch (_) {}
  const on = (action, run) => {
    try {
      MS.setActionHandler(action, event => {
        if (!guest) return run(event)
        if (action === "play") guest.resume()
        if (action === "pause") guest.pause()
      })
    } catch (_) {}
  }
  on("play", () => { if (!isPlaying()) toggle() }); on("pause", () => { if (isPlaying()) toggle() })
  on("nexttrack", () => step(1)); on("previoustrack", () => { if (audio.currentTime > 4) seek(0); else step(-1) })
  on("seekto", d => { if (d.seekTime != null) seek(d.seekTime) })
  on("seekbackward", d => seek(Math.max(0, audio.currentTime - (d.seekOffset || 10))))
  on("seekforward", d => seek(Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10))))
}
function setPos() {
  if (!MS?.setPositionState || !isFinite(audio.duration) || !audio.duration) return
  try { MS.setPositionState({duration: audio.duration, playbackRate: audio.playbackRate || 1, position: Math.min(audio.duration, audio.currentTime || 0)}) } catch (_) {}
  try { MS.playbackState = audio.paused ? "paused" : "playing" } catch (_) {}
}
for (const ev of ["loadedmetadata", "play", "pause", "seeked", "ratechange"]) audio.addEventListener(ev, setPos)
// Chi ha spostato il punto prima che il file arrivasse lo ritrova dove l'ha messo
audio.addEventListener("loadedmetadata", () => { if (loaded === cur?.id && startAt && Math.abs(audio.currentTime - startAt) > .5) audio.currentTime = startAt })

// ---- Comandi, su ogni pagina ----
document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-toggle],[data-step]"); if (!b) return
  if (b.dataset.step) step(+b.dataset.step); else toggle()
})
// La linea del brano: si trascina senza staccare il dito, il brano salta lì al rilascio. Un tocco secco salta subito.
// Dal computer anche con le frecce: una battuta alla volta. Nella card del telefono è l'onda che scorre sotto un cursore fermo, e il
// dito lo segue card.js.
let scrub = null
const fractionOf = e => { const r = scrub.el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) }
const timeAt = f => { const s = shapeOf(cur.id); return s && "whole" in scrub.el.dataset ? secondsAt(s, f, scrub.el.clientWidth) : f * (s?.dur || cur.dur || audio.duration || 0) }
document.addEventListener("pointerdown", e => {
  const el = e.target.closest?.("[data-scrub]:not(.long)"); if (!el || !cur || e.button > 0) return
  e.preventDefault()
  try { el.setPointerCapture(e.pointerId) } catch (_) {}
  scrub = {el, id: e.pointerId}
  el.classList.add("held"); el.focus?.({preventScroll: true, focusVisible: false})
  hold(timeAt(fractionOf(e)))
})
document.addEventListener("pointermove", e => { if (scrub?.id === e.pointerId) hold(timeAt(fractionOf(e))) })
for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, e => {
  if (scrub?.id !== e.pointerId) return
  const to = held
  scrub.el.classList.remove("held"); scrub = null
  release(ev === "pointerup" ? to : null)
})
// Dopo un clic il pulsante resta a fuoco: per chi usa il mouse lo spazio è comunque play e pausa, non un altro clic
let mouse = false
addEventListener("pointerdown", () => { mouse = true }, true)
addEventListener("keydown", e => { if (e.key === "Tab") mouse = false }, true)
// Tastiera: spazio play/pausa, ← → brano precedente e successivo, / cerca. F ed Esc stanno in inside.js
document.addEventListener("keydown", e => {
  if (guest || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !(e.target instanceof Element)) return
  const line = cur && e.target.closest("[data-scrub]"), by = line && {ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1}[e.key]
  if (by) { e.preventDefault(); return seek(Math.max(0, position() + by * (shapeOf(cur.id)?.bar || 5))) }
  if (e.target.closest("#deck, input, textarea, select, [contenteditable], [data-grip]") || document.querySelector(".menu,.sheet,.modal")) return
  if (e.target.closest("[role=dialog]") && !e.target.closest("#np")) return
  if (e.code === "Space" && shown() && (mouse || !e.target.closest("button,a"))) { e.preventDefault(); if (!e.repeat) toggle() }
  else if (e.key === "ArrowRight" && cur) { e.preventDefault(); step(1) }
  else if (e.key === "ArrowLeft" && cur) { e.preventDefault(); step(-1) }
  else if (e.key === "/" && document.getElementById("q")) { e.preventDefault(); document.getElementById("q").focus() }
})
