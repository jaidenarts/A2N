// Lettore globale: vive nel layout principale, quindi la musica continua cambiando pagina.
// Disco che gira (fisica dal Music Player Widget di 21st.dev), aura dai colori del brano,
// lettore grande su telefono e desktop con trascinamento verso il basso per chiudere.
import {$, $$, esc, use, fmt, isPhone, RM, T, coverHtml, toast, parseKey, keyScore, keyColor, bpmDelta, mixes} from "./ui"
import {drawWave, peaksStore, latestPeaks, decodePeaks} from "./wave"
import {expiryLabel} from "./expiry"
import {audioContext} from "./audio_context"
// La prova del passaggio (~60 KB con audio, filtri e time-stretch) si scarica solo al primo uso:
// all'avvio dell'app non serve. Si comincia a scaricarla all'apertura del lettore grande (a telefono
// libero) o appena dito o mouse vanno su "Prova", così al tocco di solito è già pronta.
let rehearsalModule = null
const loadRehearsal = () => rehearsalModule ||= import("./rehearsal").catch(e => { rehearsalModule = null; throw e })
for (const ev of ["pointerover", "focusin"]) {
  document.addEventListener(ev, e => { if (e.target.closest?.("[data-trymix]")) loadRehearsal().catch(() => {}) }, {passive: true})
}

const audio = new Audio()
audio.preload = "none"
let cur = null          // brano in ascolto (oggetto dal data-track della riga)
let queue = []          // coda: i brani della lista da cui è partito l'ascolto
// Funzione che chiede al server un URL firmato fresco. Finché la pagina non è collegata aspetta: un brano
// toccato nel frattempo si accende subito e parte appena arriva l'indirizzo, invece di dare errore.
let connected
const whenConnected = new Promise(resolve => { connected = resolve })
let fetchUrl = async id => (await whenConnected)(id)

export const current = () => cur
let rehearsal = null
let switching = false
const paused = () => audio.paused && !switching
export const isPlaying = () => !!cur && !paused()

export function setUrlFetcher(fn) { fetchUrl = fn; connected(fn) }

// Indirizzi firmati già pronti, così al tocco il brano parte senza chiedere niente al server:
// - all'apertura di una pagina arrivano in blocco quelli delle prime tracce (warmUrls);
// - appena il dito tocca una riga si chiede il suo, se manca (warm): arriva prima del rilascio;
// - mentre ascolti si preparano il brano dopo e quello prima.
// Gli indirizzi valgono un'ora dalla firma; si riusano per 30 minuti.
const urls = new Map()   // id → {p: Promise<url>, at: ms della firma}
const URL_FRESH = 30 * 60 * 1000
const freshUrl = id => { const hit = urls.get(id); return hit && Date.now() - hit.at < URL_FRESH ? hit : null }
function urlFor(id, track) {
  const hit = freshUrl(id); if (hit) return hit.p
  if (track && track.url && track.urlAt && Date.now() - track.urlAt * 1000 < URL_FRESH) {
    urls.set(id, {p: Promise.resolve(track.url), at: track.urlAt * 1000}); return urls.get(id).p
  }
  const p = fetchUrl(id).catch(e => { urls.delete(id); throw e })
  urls.set(id, {p, at: Date.now()})
  return p
}
export function warm(id) { if (id && fetchUrl && !freshUrl(id)) urlFor(id).catch(() => {}) }
let warming = null
export function warmUrls(ids, ask) {
  const missing = [...new Set(ids)].filter(id => id && !freshUrl(id))
  if (!missing.length || warming) return
  const timeout = new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 8000))
  warming = Promise.race([ask(missing.slice(0, 500)), timeout]).then(r => {
    const at = (r && r.at ? r.at * 1000 : Date.now())
    for (const [id, url] of Object.entries((r && r.urls) || {})) urls.set(id, {p: Promise.resolve(url), at})
  }).catch(() => {}).finally(() => { warming = null })
}
function prefetchAround(id) {
  if (!queue.length || !fetchUrl) return
  const i = queue.findIndex(t => t.id === id); if (i < 0) return
  for (const d of [1, -1]) {
    const t = queue[(i + d + queue.length) % queue.length]
    if (t && t.id !== id) urlFor(t.id, t).catch(() => {})
  }
}

// Il punto più carico del brano, dall'onda: dove l'energia resta alta più a lungo subito dopo una
// salita (il drop), saltando intro e prime battute. Si parte un paio di secondi prima per sentire
// l'attacco. Con un'onda piatta o finta si va a un terzo del brano.
export function dropPoint(peaks) {
  const L = (peaks || []).length; if (L < 40) return 0.3
  const sm = Math.max(1, Math.round(L * 0.008)), e = peaks.map((_, i) => {
    let s = 0, c = 0; for (let k = Math.max(0, i - sm); k <= Math.min(L - 1, i + sm); k++) { s += peaks[k]; c++ } return s / c
  })
  const mean = e.reduce((a, b) => a + b, 0) / L, sd = Math.sqrt(e.reduce((a, b) => a + (b - mean) ** 2, 0) / L)
  if (sd < 2.5) return 0.3
  const w = Math.max(4, Math.round(L * 0.06)), avg = (a, b) => { let s = 0; for (let k = a; k < b; k++) s += e[k]; return s / (b - a) }
  let best = -Infinity, at = Math.round(L * 0.3)
  for (let i = Math.max(w, Math.round(L * 0.12)); i < L - w; i++) {
    const after = avg(i, i + w), before = avg(i - w, i)
    const score = after + 1.3 * (after - before) - (i / L > 0.85 ? 20 : 0)
    if (score > best) { best = score; at = i }
  }
  return Math.max(0, at / L - 0.012)
}

const cueSeconds = text => {
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(text)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}
export const validCue = (text, duration) => {
  const at = cueSeconds(text)
  return at !== null && (!duration || at < duration)
}
export const positionFor = id => cur?.id === id && !switching ? fmt(audio.currentTime) : null

function preview(t) {
  if (t.cue && validCue(t.cue, t.dur)) return {seconds: cueSeconds(t.cue), label: "Da " + t.cue}
  const peaks = latestPeaks(t.id, t.peaks)
  if (peaks.length >= 40 && t.dur > 0) {
    const seconds = Math.floor(dropPoint(peaks) * t.dur)
    return {seconds, label: "Dal drop · " + fmt(seconds)}
  }
  return {seconds: 0, label: "Ascolta dall’inizio"}
}

export const previewLabel = t => preview(t).label

export function playDrop(track, list) {
  if (!track) return
  rehearsal?.close("switch")
  const {seconds, label} = preview(track)
  if (cur?.id === track.id) {
    if (list) queue = list
    audio.currentTime = seconds
    if (audio.paused) audio.play().catch(() => toast("Non riesco a far partire il brano"))
  } else play(track, list, {seconds})
  toast(label)
}

let shownRow = null
function clearRow(id) {
  const cv = document.querySelector(`canvas[data-wave="${id}"]`); if (!cv) return
  cv._prog = 0
  try { drawWave(cv, latestPeaks(id, decodePeaks(cv.dataset.peaks)), 0) } catch (_) {}
}

export async function play(track, list, opts = {}) {
  if (!track) return
  rehearsal?.close("switch")
  if (list) queue = list
  if (cur && cur.id === track.id) { audio.paused ? audio.play() : audio.pause(); return }
  track.peaks = latestPeaks(track.id, track.peaks)
  // Il brano di prima riparte comunque dall'inizio: la sua riga torna senza la parte ascoltata
  if (shownRow && shownRow !== track.id) clearRow(shownRow)
  shownRow = track.id
  // Cambio brano: il vecchio si ferma subito e, finché il nuovo non parte, l'avanzamento è a zero
  // (prima il nuovo brano mostrava per un attimo il punto in cui era arrivato il vecchio)
  switching = true
  audio.pause()
  // Al primo brano l'indirizzo può arrivare dopo il tocco: load() dentro il gesto fa sì che l'iPhone
  // accetti il play() anche allora
  if (!audio.src) audio.load()
  cur = track
  setAura(track.pal)
  renderPlayer()
  if ($("#np")) fillNP()
  try {
    const url = await urlFor(track.id, track)
    if (!cur || cur.id !== track.id) return
    switching = false
    // Partenza da un punto preciso (drop): il frammento #t lo capiscono Safari e Chrome
    audio.src = opts.seconds ? `${url}#t=${opts.seconds}` : url
    await audio.play()
    setTimeout(() => prefetchAround(track.id), 1500)
    upgradeWave(track, url)
  } catch (e) {
    // Tocchi veloci su più brani: il play() del brano lasciato viene interrotto dal successivo
    // (AbortError). Non è un errore: l'avviso serve solo se è il brano scelto per ultimo a non partire.
    if (cur && cur.id === track.id && e?.name !== "AbortError") toast("Non riesco a far partire il brano")
  } finally {
    if (cur && cur.id === track.id) { switching = false; syncButtons() }
  }
  lockScreen(track)
}

// ---- Schermata di blocco, Centro di controllo, cuffie e auto ----
// Copertina (o una generata coi colori del brano), titolo, play/pausa, brano precedente e successivo,
// barra per spostarsi nel brano e salti di 10 secondi dove il sistema li mostra.
const MS = "mediaSession" in navigator ? navigator.mediaSession : null
function lockScreen(t) {
  if (!MS || !t) return
  try {
    const art = t.cover ? [{src: new URL(t.cover, location.href).href, sizes: "600x600", type: "image/jpeg"}] : []
    art.push({src: new URL("/images/icon-512.png", location.href).href, sizes: "512x512", type: "image/png"})
    // Senza copertina: quella coi colori del brano si disegna dopo, a telefono libero (non al tocco)
    if (!t.cover && !artCache.has(t.id)) {
      const idle = window.requestIdleCallback || (f => setTimeout(f, 600))
      idle(() => { const gen = generatedArt(t); if (gen && cur && cur.id === t.id) lockScreen(t) })
    } else if (!t.cover) art.unshift({src: artCache.get(t.id), sizes: "320x320", type: "image/jpeg"})
    const ty = T[t.type] || T.original
    MS.metadata = new MediaMetadata({title: t.title, artist: [t.artist, t.bpm && `${t.bpm} BPM`, t.key].filter(Boolean).join(" · "), album: `A2N · ${ty.label}`, artwork: art})
  } catch (_) {}
  const on = (a, f) => {
    try {
      MS.setActionHandler(a, event => {
        if (!rehearsal) return f(event)
        if (a === "play") rehearsal.resume()
        if (a === "pause") rehearsal.pause()
      })
    } catch (_) {}
  }
  on("play", () => audio.play()); on("pause", () => audio.pause())
  on("nexttrack", () => step(1)); on("previoustrack", () => { if (audio.currentTime > 4) audio.currentTime = 0; else step(-1) })
  on("seekto", d => { if (d.seekTime != null) { if (d.fastSeek && "fastSeek" in audio) audio.fastSeek(d.seekTime); else audio.currentTime = d.seekTime; setPos() } })
  on("seekbackward", d => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); setPos() })
  on("seekforward", d => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10)); setPos() })
}
function setPos() {
  if (!MS || !MS.setPositionState || !isFinite(audio.duration) || !audio.duration) return
  try { MS.setPositionState({duration: audio.duration, playbackRate: audio.playbackRate || 1, position: Math.min(audio.duration, audio.currentTime || 0)}) } catch (_) {}
  try { MS.playbackState = audio.paused ? "paused" : "playing" } catch (_) {}
}
for (const ev of ["loadedmetadata", "play", "pause", "seeked", "ratechange"]) audio.addEventListener(ev, setPos)

// Senza copertina: un quadrato coi tre colori del brano e il disco, come nell'app
const artCache = new Map()
function generatedArt(t) {
  if (t.cover) return null
  if (artCache.has(t.id)) return artCache.get(t.id)
  try {
    const S = 320, k = S / 512, c = document.createElement("canvas"); c.width = c.height = S
    const x = c.getContext("2d"), [a, b, d] = t.pal && t.pal.length >= 3 ? t.pal : ["#244be8", "#6d5bd0", "#4e7ce5"]
    x.fillStyle = "#101012"; x.fillRect(0, 0, S, S)
    for (const [col, cx, cy, r] of [[a, 150, 170, 330], [b, 380, 120, 300], [d, 330, 420, 320]]) {
      const g = x.createRadialGradient(cx * k, cy * k, 0, cx * k, cy * k, r * k); g.addColorStop(0, col); g.addColorStop(1, "rgba(16,16,18,0)")
      x.globalAlpha = 0.85; x.fillStyle = g; x.fillRect(0, 0, S, S)
    }
    x.globalAlpha = 1; x.fillStyle = "#101012"; x.beginPath(); x.arc(S / 2, S / 2, 46 * k, 0, Math.PI * 2); x.fill()
    const url = c.toDataURL("image/jpeg", 0.85); artCache.set(t.id, url); return url
  } catch (_) { return null }
}

// I brani caricati prima avevano un'onda a 180 punti fatta sui picchi (piatta). La prima volta che
// qualcuno di voi ascolta il brano, il browser ricava quella precisa (400 punti) e la salva per tutti.
// Sul telefono solo per file fino a 25 MB, e qualche secondo dopo l'avvio, per non farlo scattare.
const upgraded = new Set()
function upgradeWave(track, url) {
  // Sul telefono mai: scaricare e decodificare il file intero rubava rete e processore al brano
  // che stai ascoltando (e a quello che scegli dopo). Lo fa il computer, e vale per tutti e due.
  if (isPhone() || (track.peaks || []).length >= 300 || upgraded.has(track.id) || (track.size || 0) > 60e6) return
  upgraded.add(track.id)
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1))
  setTimeout(() => idle(async () => {
    // cambiato brano o prova del passaggio in corso? niente scaricamenti in più adesso
    if (!cur || cur.id !== track.id || rehearsal) { upgraded.delete(track.id); return }
    try {
      const res = await fetch(url); if (!res.ok) return
      const {decodeAudio, peaksOf} = await import("./tags")
      const peaks = peaksOf(await decodeAudio(await res.arrayBuffer()))
      const page = window.A2N_PAGE; if (!page) return
      page.pushEvent("reshape", {id: track.id, peaks})
      peaksStore.set(track.id, peaks)
      track.peaks = peaks
      const row = document.querySelector(`canvas[data-wave="${track.id}"]`); if (row) { row.dataset.peaks = JSON.stringify(peaks); row._sig = null; row._parsed = null }
      if (cur && cur.id === track.id) { cur.peaks = peaks; for (const cv of waveCanvases()) drawWave(cv, peaks, audio.duration ? audio.currentTime / audio.duration : 0) }
    } catch (_) {}
  }), 4000)
}

export function toggle() {
  if (rehearsal) return rehearsal.toggle()
  if (cur) audio.paused ? audio.play() : audio.pause()
}

export function step(d) {
  if (rehearsal || !queue.length) return
  const i = queue.findIndex(t => t.id === (cur && cur.id))
  if (i < 0) return
  const next = queue[(i + d + queue.length) % queue.length]
  if (next) { cur = null; play(next) }
}

export function seek(frac) { if (!rehearsal && audio.duration) audio.currentTime = frac * audio.duration }

// Se il brano cambia (tipo, "In set") aggiorna i dati senza interrompere
export function refresh(track) {
  if (!track) return
  const queued = queue.find(q => q.id === track.id)
  if (queued) Object.assign(queued, track)
  if (cur && cur.id === track.id) {
    cur = {...cur, ...track}
    if ("key" in track || "bpm" in track) mixCache.delete(cur.id)
    if ($("#np")) fillNP()
    // Titolo e dati anche nella barra in basso, senza ridisegnare l'onda
    const t = $("#player .now .t"), a = $("#player .now .a")
    if (t) t.textContent = cur.title
    if (a) a.textContent = `${cur.artist || ""}${cur.bpm ? " · " + cur.bpm + " BPM" : ""}${cur.key ? " · " + cur.key : ""}`
  }
}

// Sharing can change while the bottom player survives a LiveView navigation.
export function syncDetails(root) {
  if (!cur) return
  const row = root.querySelector(`[data-id="${cur.id}"][data-track], [data-card="${cur.id}"][data-track]`)
  if (row) {
    const fresh = JSON.parse(row.dataset.track)
    Object.assign(cur, fresh)
  }
  const life = $("#np .b-life")
  if (life) life.innerHTML = lifeHtml(cur)
}

// I colori del brano vanno solo sugli sfondi colorati (e sul lettore grande), non su tutta la pagina:
// una variabile sulla radice costringeva il telefono a ricalcolare lo stile di ogni elemento.
let auraPal = null
function setAura(p) {
  if (!p || p.length < 3) return
  auraPal = p
  applyAura()
}
export function applyAura(root = document) {
  if (!auraPal) return
  for (const el of root.querySelectorAll(".aura, #np")) {
    if (el._pal === auraPal) continue
    el._pal = auraPal
    el.style.setProperty("--a1", auraPal[0]); el.style.setProperty("--a2", auraPal[1]); el.style.setProperty("--a3", auraPal[2])
  }
}

const discEl = (t, burst = false) => `<div class="disc${!paused() && cur && cur.id === t.id ? " on" : ""}${burst && !RM() ? " burst" : ""}"><div class="spin">${coverHtml(t)}</div><div class="hole"></div></div>`

// Keep the turntable in phase across DOM replacements. Only the artwork and credits change.
function beforeTrackChange(root, id) {
  const step = root.contains(document.activeElement) && document.activeElement.dataset.step
  const changed = root.dataset.song && root.dataset.song !== String(id)
  root.dataset.song = id
  const motion = !RM() && Element.prototype.animate
  const phase = motion && $(".disc .spin", root)?.getAnimations?.()[0]?.currentTime
  const cover = () => $(".sleeve > .cover", root) || $(".disc .spin > .cover", root)
  const old = motion && changed && cover()
  return () => {
    if (step) $(`[data-step="${step}"]`, root)?.focus({preventScroll: true})
    if (phase) {
      const spin = $(".disc .spin", root)?.getAnimations?.()[0]
      if (spin) spin.currentTime = phase
    }
    if (!old) return
    cover()?.after(old)
    const fade = old.animate([{opacity: 1}, {opacity: 0}], {duration: 210, easing: "ease-out"})
    fade.onfinish = fade.oncancel = () => old.remove()
    for (const label of $$(".now .disc + div, .hero > h2, .hero > .a, .b-main > h2, .b-main > .a", root)) {
      label.animate([{opacity: .45, transform: "translateY(4px)"}, {opacity: 1, transform: "none"}],
        {duration: 185, easing: "cubic-bezier(.23,1,.32,1)"})
    }
  }
}

function vizSvg() {
  let s = `<svg class="viz" viewBox="0 0 60 60" aria-hidden="true">`
  for (let c = 0; c < 6; c++) for (let r = 0; r < 6; r++) s += `<circle cx="${5 + c * 10}" cy="${5 + r * 10}" r="3.6" data-c="${c}" data-r="${r}" style="transform-box:fill-box;transform-origin:center"/>`
  return s + "</svg>"
}

let playerFor = null
function renderPlayer() {
  const p = $("#player"); if (!p) return
  if (!cur) { p.classList.add("idle"); playerFor = null; return }
  if (playerFor !== cur.id) {
    const reveal = beforeTrackChange(p, cur.id)
    playerFor = cur.id
    const t = cur
    p.innerHTML = `
      <button class="now" data-np aria-label="Apri il lettore">${discEl(t, p.classList.contains("idle"))}<div><div class="t">${esc(t.title)}</div><div class="a num">${esc(t.artist || "")}${t.bpm ? " · " + t.bpm + " BPM" : ""}${t.key ? " · " + esc(t.key) : ""}</div></div></button>
      <div class="pmid"><div class="ctl"><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="playbtn" data-toggle aria-label="Riproduci o pausa">${use("pause")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button></div>
        <span class="time num" data-cur>0:00</span><canvas id="pwave" data-seek aria-label="Posizione nel brano"></canvas><span class="time num" data-dur>${fmt(t.dur)}</span></div>
      <div class="pright"><span class="d-only">${vizSvg()}</span><a class="ib d-only" href="/download/${t.id}" aria-label="Scarica">${use("dl")}</a><button class="playbtn m-only" data-toggle aria-label="Riproduci o pausa" style="width:42px;height:42px">${use("pause")}</button></div>
      <div class="mprog"><i></i></div>`
    reveal()
    const wave = $("#pwave", p)
    requestAnimationFrame(() => { if (wave.isConnected) drawWave(wave, t.peaks, 0) })
  }
  p.classList.remove("idle")
  syncButtons()
}

// Icone play/pausa, righe accese e dischi: si tocca il DOM solo dove qualcosa cambia davvero
// (prima ogni chiamata riscriveva tutte le righe e il telefono ricalcolava la lista intera)
const setHref = (u, v) => { if (u && u.getAttribute("href") !== v) u.setAttribute("href", v) }
const mixMemo = new Map()
export function syncButtons() {
  const pl = !paused(), curId = cur && cur.id
  for (const b of document.querySelectorAll("[data-play]")) setHref(b.querySelector("use"), curId === b.dataset.play && pl ? "#pause" : "#play")
  for (const b of document.querySelectorAll("[data-toggle]")) {
    setHref(b.querySelector("use"), pl ? "#pause" : "#play")
    b.setAttribute("aria-label", pl ? "Pausa" : "Riproduci")
  }
  for (const b of document.querySelectorAll("[data-step]")) b.disabled = queue.length < 2
  if (mixMemo.get("_cur") !== curId) { mixMemo.clear(); mixMemo.set("_cur", curId) }
  for (const r of document.querySelectorAll(".row[data-id]")) {
    const id = r.dataset.id
    r.classList.toggle("playing", curId === id)
    // Mentre ascolti, le righe che si mixano col brano in ascolto si accendono sulla tonalità
    let ok = mixMemo.get(id)
    if (ok === undefined) { ok = !!cur && mixes(cur, {id, key: r.dataset.key, bpm: r.dataset.bpm}); mixMemo.set(id, ok) }
    r.classList.toggle("mixok", ok)
    const title = ok ? `Si mixa con “${cur.title}”` : null
    if (r.getAttribute("title") !== title) { if (title) r.setAttribute("title", title); else r.removeAttribute("title") }
  }
  for (const d of document.querySelectorAll(".disc")) d.classList.toggle("on", pl)
  const np = document.getElementById("np"); if (np) np.classList.toggle("playing", !!cur && pl)
}

// ---- Lettore grande ----
// Telefono: disco, titolo, onda e comandi in colonna. Desktop: card (bento) con tutto quello che serve
// a un DJ sul brano in ascolto: BPM a tempo, ruota Camelot, brani che si mixano, stato, coda.
let npExitTimer
export function openNP() {
  const prev = $("#np"); if (!cur || (prev && !prev.classList.contains("out"))) return
  if (prev) {
    // Reverse the running exit without replacing the controls or losing scroll.
    clearTimeout(npExitTimer)
    prev.classList.remove("out"); prev.classList.add("risen")
    prev.style.transform = ""
    const scrim = $("#np-scrim"), app = $("#app")
    if (scrim) scrim.style.opacity = ""
    if (app) app.style.transition = ""
    document.body.classList.add("np-open")
    $("[data-closenp]", prev)?.focus({preventScroll: true, focusVisible: false})
    return
  }
  const el = document.createElement("div"); el.className = "np"; el.id = "np"
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "In riproduzione")
  // Velo scuro dietro: toccandolo (sul telefono resta una striscia in alto) il lettore si chiude
  const scrim = document.createElement("div"); scrim.className = "np-scrim"; scrim.id = "np-scrim"
  scrim.addEventListener("click", () => closeNP())
  // Keep the color layer mounted so the palette can interpolate between tracks.
  el.innerHTML = `${aura}<div class="np-content"></div>`
  document.body.append(scrim, el); fillNP(); bindNPDrag(el)
  // La card sale piano, la pagina dietro arretra (come un foglio di iOS)
  document.body.classList.add("np-open")
  el.addEventListener("animationend", e => { if (e.target === el && e.animationName === "np-rise") el.classList.add("risen") })
  $("[data-closenp]", el)?.focus({preventScroll: true, focusVisible: false})
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1200))
  idle(() => loadRehearsal().catch(() => {}))
}

let npMode = null
export function fillNP() {
  const el = $("#np"), t = cur; if (!el || !t) return
  const reveal = beforeTrackChange(el, t.id)
  const scroll = !switching && $(".npscroll", el)?.scrollTop
  npMode = isPhone() ? "phone" : "desk"
  el.classList.toggle("bento-on", npMode === "desk")
  const content = $(".np-content", el)
  if (npMode === "phone") fillPhone(content, t); else fillDesk(content, t)
  applyAura(document)
  el.classList.toggle("playing", !paused())
  if (scroll && isPhone()) $(".npscroll", el).scrollTop = scroll
  reveal()
  beatPhase()
  const wave = $("#npwave", el)
  requestAnimationFrame(() => {
    if (wave.isConnected) drawWave(wave, t.peaks, !switching && audio.duration ? audio.currentTime / audio.duration : 0)
  })
}
// Passando da telefono a desktop (o finestra ridimensionata) il lettore si ridisegna nella forma giusta
matchMedia("(max-width:860px)").addEventListener("change", () => { if ($("#np")) fillNP() })

const aura = `<div class="aura" aria-hidden="true"><div class="blob"></div><div class="grain"></div><div class="shade"></div></div>`
const ctlHtml = () => `<div class="ctl"><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="playbtn" data-toggle aria-label="Riproduci o pausa">${use(paused() ? "play" : "pause")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button></div>`
// Azioni del brano: icone con la parola sotto, senza capsule (come le app di musica)
const npActs = t => `<div class="npacts">${t.scope === "shared" ? `<button class="na ${t.inSet ? "on" : ""}" data-np-inset="${t.id}" aria-pressed="${!!t.inSet}">${use("pin", "o")}${use("pin-on", "f")}<span>In set</span></button>` : ""}<button class="na" data-np-crate>${use("crate")}<span>Serata</span></button><button class="na" data-np-edit>${use("edit")}<span>Info</span></button><a class="na" href="/download/${t.id}">${use("dl")}<span>Scarica</span></a></div>`

// Le card sotto il titolo: uguali su desktop (bento) e telefono (in colonna, scorrendo)
const statsCard = t => `<section class="bc b-stats">
    <div class="st"><span class="lb">BPM</span><b class="num">${t.bpm || "—"}</b><i class="beat" style="--beat-period:${(t.bpm ? 60 / t.bpm : .5).toFixed(4)}s" aria-hidden="true"></i></div>
    <div class="st" style="--kc:${keyColor(t.key)}"><span class="lb">Tonalità</span><b class="kc">${esc(t.key || "—")}</b></div>
    <div class="st"><span class="lb">Durata</span><b class="num" data-dur>${fmt(t.dur || (!switching && audio.duration))}</b></div>
  </section>`
// Sul telefono la ruota è ripiegata (da sola occupa mezzo schermo): resta la riga con le tonalità
// che vanno bene, e chi la apre la ritrova aperta al brano dopo.
let wheelOpen = false
document.addEventListener("toggle", e => { if (e.target.matches?.(".b-wheel details")) wheelOpen = e.target.open }, true)
const wheelCard = (t, fold = false) => fold
  ? `<section class="bc b-wheel fold"><details ${wheelOpen ? "open" : ""}><summary><h3>Ruota Camelot</h3>${use("down")}</summary><div class="wheelbox">${wheel(t.key)}</div></details><p class="legend">${wheelLegend(t.key)}</p></section>`
  : `<section class="bc b-wheel"><h3>Ruota Camelot</h3><div class="wheelbox">${wheel(t.key)}</div><p class="legend">${wheelLegend(t.key)}</p></section>`
const lifeCard = t => `<section class="bc b-life">${lifeHtml(t)}</section>`
const mixCard = (t, withNext = true) => `<section class="bc b-mix">
    <h3>Si mixa con</h3>
    <div class="mixlist" data-mixfor="${t.id}">${mixCache.has(t.id) ? mixHtml(t, mixCache.get(t.id)) : `<div class="mixload"><i></i><i></i><i></i></div>`}</div>
    ${withNext ? `<h3 class="nx">In coda</h3><div class="next">${nextHtml(t)}</div>` : ""}
  </section>`
const nextCard = t => `<section class="bc b-next"><h3>In coda</h3><div class="next">${nextHtml(t)}</div></section>`

// Telefono: in alto disco, titolo, onda e comandi (trascina giù da lì per chiudere);
// scorrendo arrivano le stesse card del desktop: BPM, brani che si mixano, ruota, stato, coda.
function fillPhone(el, t) {
  const ty = T[t.type] || T.original
  el.innerHTML = `<div class="npscroll"><div class="hero">
      <div class="grabber grab-zone" aria-hidden="true"><i></i></div>
      <div class="bar1 grab-zone"><button class="ib" data-closenp aria-label="Chiudi">${use("down")}</button><span>${ty.plural}${t.by ? " · da " + esc(t.by) : ""}</span><button class="ib" data-menu-track aria-label="Altre azioni">${use("more")}</button></div>
      <div class="bigdisc grab-zone">${discEl(t)}</div>
      <h2>${esc(t.title)}</h2><div class="a num">${esc(t.artist || "")}${t.bpm ? " · " + t.bpm + " BPM" : ""}${t.key ? " · " + esc(t.key) : ""}</div>
      <canvas id="npwave" data-seek aria-label="Posizione nel brano"></canvas><div class="tm num"><span data-cur>${fmt(switching ? 0 : audio.currentTime)}</span><span data-dur>${fmt(t.dur || (!switching && audio.duration))}</span></div>
      ${ctlHtml()}
      ${npActs(t)}
      ${nextShortcut(t)}
    </div>
    <div class="npmore">${statsCard(t)}${mixCard(t, false)}${wheelCard(t, true)}${lifeCard(t)}${nextCard(t)}</div></div>`
  if (!mixCache.has(t.id)) loadMix(t)
}

function fillDesk(el, t) {
  const ty = T[t.type] || T.original
  const pos = queue.findIndex(q => q.id === t.id)
  el.innerHTML = `<div class="bar1"><button class="ib" data-closenp aria-label="Chiudi (Esc)">${use("down")}</button>
      <span>In riproduzione${queue.length > 1 && pos >= 0 ? ` · <span class="num">${pos + 1} di ${queue.length}</span>` : ""}</span>
      <button class="ib" data-menu-track aria-label="Altre azioni">${use("more")}</button></div>
    <div class="bento"><div class="bcol c1">
      <section class="bc b-cover" aria-hidden="true">
        <div class="vinyl">${discEl(t)}</div>
        <div class="sleeve">${coverHtml(t)}</div>
      </section>
      ${statsCard(t)}${lifeCard(t)}</div>
      <div class="bcol c2"><section class="bc b-main">
        <div class="who"><span class="tp" style="--tc:${ty.c}">${ty.label}</span>
          <span class="by"><span class="av sm" style="--pc:${t.byColor || "var(--ink-3)"}">${esc((t.by || "?").charAt(0))}</span>${esc(t.by || "")}${t.added ? ` · ${esc(t.added)}` : ""}</span></div>
        <h2>${esc(t.title)}</h2>
        <div class="a">${esc(t.artist || "Artista sconosciuto")}${t.genre ? ` · ${esc(t.genre)}` : ""}</div>
        <div class="wv"><canvas id="npwave" data-seek aria-label="Posizione nel brano"></canvas>
          <div class="tm num"><span data-cur>${fmt(switching ? 0 : audio.currentTime)}</span><span data-dur>${fmt(t.dur || (!switching && audio.duration))}</span></div></div>
        <div class="row2">${ctlHtml()}
          ${npActs(t)}</div>
      </section>
      ${wheelCard(t)}</div>
      <div class="bcol c3">${mixCard(t)}</div>
    </div>`
  if (!mixCache.has(t.id)) loadMix(t)
}

// Ruota Camelot: anello esterno maggiori (B), interno minori (A). Acceso il brano, a metà i compatibili.
function wheel(key) {
  const p = parseKey(key)
  const pt = (r, a) => `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`
  let s = `<svg class="wheel" viewBox="0 0 200 200" role="img" aria-label="${p ? `Ruota Camelot: ${esc(key)} e le tonalità compatibili` : "Ruota Camelot"}">`
  for (const ring of ["B", "A"]) {
    const [r0, r1] = ring === "B" ? [67, 98] : [36, 64]
    for (let n = 1; n <= 12; n++) {
      const c = ((n % 12) * 30 - 90) * Math.PI / 180, a0 = c - 14 * Math.PI / 180, a1 = c + 14 * Math.PI / 180
      const k = `${n}${ring}`, sc = p ? keyScore(key, k) : 0, col = keyColor(k)
      const fill = sc === 3 ? col : sc === 2 ? `color-mix(in srgb,${col} 38%,#1c1c1f)` : "#1c1c1f"
      const ink = sc === 3 ? "#101012" : sc === 2 ? "#f7f4ef" : "#6b6b6a"
      const rm = (r0 + r1) / 2
      s += `<path class="seg${sc === 3 ? " cur" : sc === 2 ? " ok" : ""}" d="M${pt(r1, a0)} A${r1} ${r1} 0 0 1 ${pt(r1, a1)} L${pt(r0, a1)} A${r0} ${r0} 0 0 0 ${pt(r0, a0)} Z" style="fill:${fill}"/>`
      s += `<text x="${(100 + rm * Math.cos(c)).toFixed(1)}" y="${(100 + rm * Math.sin(c)).toFixed(1)}" style="fill:${ink}">${k}</text>`
    }
  }
  return s + `<text class="mid" x="100" y="100" style="fill:${p ? keyColor(key) : "#6b6b6a"}">${p ? esc(key.toUpperCase()) : "?"}</text></svg>`
}

function wheelLegend(key) {
  const p = parseKey(key)
  if (!p) return "Tonalità sconosciuta: aggiungila da <b>Info</b> per vedere i brani compatibili."
  const other = p.ring === "A" ? "B" : "A", up = p.n % 12 + 1, down = (p.n + 10) % 12 + 1
  return `Vanno bene <b>${down}${p.ring}</b>, <b>${up}${p.ring}</b> e <b>${p.n}${other}</b>. Un passo a destra alza l'energia.`
}

function lifeHtml(t) {
  let head, title = "Stato", cls = "safe"
  const expiry = expiryLabel(t.expiresAt)
  const crates = (window.A2N_PAGE?.crates() || []).filter(c => c.ids.includes(t.id))
  const shared = crates.filter(c => !c.personal).map(c => esc(c.name))
  if (t.scope === "proposal") head = ["In proposta", "Visibile a entrambi in Proposte."]
  else if (t.scope === "personal" && shared.length) head = ["In serata condivisa", "Entrambi potete ascoltare e scaricare il brano in “" + shared.join("”, “") + "”."]
  else if (t.scope === "personal") head = t.mine ? ["Nella tua lista", "Solo per te. Non scade."] : ["Brano personale", "La disponibilità dipende dalla serata condivisa."]
  else if (t.inSet) head = ["In set", "Non scade finché resta spuntato."]
  else if (crates.length) head = ["In una serata", "Non scade finché resta in una serata."]
  else if (expiry) {
    title = expiry.expired ? "Scaduto" : "Scadenza"
    head = [expiry.date, expiry.expired ? "Controlla se è già nel cestino." : "Mettilo in set per conservarlo o scaricalo per rinnovare la scadenza."]
    if (expiry.hot) cls = "hot"
  }
  else head = ["In libreria", "Si tiene se qualcuno lo usa."]
  return `<h3>${title}</h3><div class="lstate ${cls}"><b>${esc(head[0])}</b><span>${esc(head[1])}</span></div>
    ${t.note ? `<p class="proposal-note">${esc(t.note)}</p>` : ""}
    <dl><div><dt>Caricato da</dt><dd>${esc(t.by || "—")}${t.added ? ` · ${esc(t.added)}` : ""}</dd></div>
    <div><dt>Scaricato</dt><dd class="num">${t.dl ? `${t.dl} ${t.dl === 1 ? "volta" : "volte"}` : "mai"}</dd></div></dl>`
}

const mixCache = new Map()
function loadMix(t) {
  const page = window.A2N_PAGE; if (!page) return
  page.pushEvent("mixable", {id: t.id}, r => {
    if (!r) return
    mixCache.set(r.id, r.tracks || [])
    const box = $(`[data-mixfor="${r.id}"]`); if (box && cur && cur.id === r.id) box.innerHTML = mixHtml(cur, mixCache.get(r.id))
  })
}

function mixRow(t, m, queued) {
  const delta = queued ? (m.bpm ? m.bpm + " BPM" : "") : bpmDelta(t.bpm, m.bpm)
  return `<div class="mxrow">
    <button class="mx" ${queued ? "data-qplay" : "data-mixplay"}="${m.id}">
      <span class="art">${coverHtml(m)}</span>
      <span class="tx"><b>${esc(m.title)}</b><span>${esc(m.artist || "")}</span></span>
      <span class="kk" style="--kc:${keyColor(m.key)}">${esc(m.key || "")}</span>
      <span class="dd num">${esc(delta)}</span>
    </button>
    ${queued ? "" : `<button class="tryx" data-np-add="${m.id}" aria-label="Aggiungi ${esc(m.title)} a una serata" title="Aggiungi a una serata">${use("plus")}</button>`}
    <button class="tryx" data-trymix="${m.id}" ${queued ? "data-queued" : ""} aria-label="Prova il passaggio verso ${esc(m.title)}" title="Prova il passaggio">${use("mix")}</button>
  </div>`
}

function mixHtml(t, list) {
  if (!list.length) return `<p class="none">${parseKey(t.key) || t.bpm ? "Nessun brano compatibile in libreria o nella tua lista, per ora." : "Servono BPM o tonalità: aggiungili da <b>Info</b>."}</p>`
  return list.map(m => mixRow(t, m, false)).join("")
}

function upcoming(t) {
  const i = queue.findIndex(q => q.id === t.id)
  if (i < 0) return []
  return Array.from({length: Math.min(3, queue.length - 1)}, (_, n) => queue[(i + n + 1) % queue.length])
}

function nextShortcut(t) {
  const next = upcoming(t)[0]
  if (!next) return `<div class="more-hint" aria-hidden="true">${use("down")}</div>`
  return `<button class="pass-shortcut" data-trymix="${next.id}" data-queued>${use("mix")}<span>Prova con <b>${esc(next.title)}</b></span></button>`
}

function nextHtml(t) {
  const list = upcoming(t)
  if (!list.length) return `<p class="none">Avvia un brano da una lista per avere la coda.</p>`
  return list.map(q => mixRow(t, q, true)).join("")
}

// Un brano delle liste del lettore grande (mixabili o coda), per le azioni sulla sua riga
export const npTrack = id => (mixCache.get(cur && cur.id) || []).find(x => x.id === id) || queue.find(x => x.id === id)

export function playFromNP(kind, id) {
  if (kind === "q") { const q = queue.find(x => x.id === id); if (q) { cur = null; play(q) } }
  else { const list = mixCache.get(cur && cur.id) || []; const m = list.find(x => x.id === id); if (m) { cur = null; play(m, list) } }
}

export function closeNP(instant, speed = 0) {
  const el = $("#np"); if (!el || el.classList.contains("out")) return
  rehearsal?.close()
  const scrim = $("#np-scrim"), app = document.getElementById("app")
  if (instant || RM()) {
    if (app) { app.style.transition = ""; app.style.transform = "" }
    document.body.classList.remove("np-open"); el.remove(); scrim?.remove(); return
  }
  // Scende dal punto in cui si trova (anche a metà di un trascinamento) e, dopo un gesto veloce,
  // continua alla stessa velocità del dito: niente scatti tra il trascinamento e la chiusura
  const cs = getComputedStyle(el).transform
  const from = cs && cs !== "none" ? cs : "translateY(0)"
  const y = new DOMMatrixReadOnly(cs && cs !== "none" ? cs : undefined).m42 || 0
  const left = Math.max(0, innerHeight - y)
  const ms = Math.round(Math.min(320, Math.max(150, speed > 0.3 ? left / speed : left / innerHeight * 320)))
  el.style.transition = "none"; el.style.animation = "none"; el.style.transform = from; el.getBoundingClientRect()
  el.classList.add("out")
  el.style.transition = `transform ${ms}ms cubic-bezier(.2,.6,.35,1)`
  el.style.transform = "translateY(102%)"
  if (app) { app.style.transition = `transform ${ms}ms cubic-bezier(.2,.6,.35,1)`; app.style.transform = "" }
  document.body.classList.remove("np-open")
  if (scrim) { scrim.style.transition = `opacity ${ms}ms ease`; scrim.style.opacity = "0" }
  npExitTimer = setTimeout(() => { el.remove(); scrim?.remove(); if (app) app.style.transition = "" }, ms + 30)
}

function bindNPDrag(el) {
  // Come SoundCloud e i fogli di iOS: la card segue il dito 1:1 da qualunque punto della parte alta
  // (quando la card è in cima), la pagina dietro torna avanti man mano; si chiude con un gesto
  // deciso anche corto, o portandola a un quarto di schermo, altrimenti torna su morbida.
  let y0 = 0, dy = 0, on = false, lastY = 0, lastT = 0, vel = 0
  const app = () => document.getElementById("app"), scrim = () => $("#np-scrim")
  const scroller = () => $(".npscroll", el)
  const start = y => {
    on = true; y0 = lastY = y; lastT = performance.now(); vel = 0; dy = 0
    el.style.transition = "none"; el.style.animation = "none"; el.classList.add("risen")
  }
  const move = y => {
    const now = performance.now(), raw = y - y0
    vel = vel * 0.5 + ((y - lastY) / Math.max(1, now - lastT)) * 0.5; lastY = y; lastT = now
    dy = raw > 0 ? raw : raw / 6
    el.style.transform = `translate3d(0,${dy}px,0)`
    const p = Math.min(1, Math.max(0, dy) / innerHeight)
    const s = scrim(); if (s) { s.style.transition = "none"; s.style.opacity = 1 - p * 1.3 }
    const a = app(); if (a && !RM()) { a.style.transition = "none"; a.style.transform = `translateY(calc(var(--st) * ${1 - p})) scale(${0.94 + 0.06 * Math.min(1, p * 1.6)})` }
  }
  const end = () => {
    if (!on) return; on = false
    if (performance.now() - lastT > 90) vel = 0 // dito fermo prima di lasciare: conta solo la distanza
    if (dy > innerHeight * 0.25 || (vel > 0.4 && dy > 12)) return closeNP(false, vel)
    const spring = RM() ? "none" : "transform .32s var(--np-ease)"
    el.style.transition = spring; el.style.transform = ""
    const a = app(); if (a) { a.style.transition = spring; a.style.transform = "" }
    const s = scrim(); if (s) { s.style.transition = RM() ? "none" : "opacity .24s ease"; s.style.opacity = "" }
    dy = 0
  }

  // Dito (telefono): si decide al primo movimento se è un trascinamento della card o uno scorrimento
  let tY = 0, tX = 0, mode = null
  el.addEventListener("touchstart", e => {
    if (e.touches.length !== 1 || el.classList.contains("bento-on") || el.classList.contains("out")) { mode = "no"; return }
    const t = e.touches[0]; tY = t.clientY; tX = t.clientX
    mode = e.target.closest("canvas,input,.menu") ? "no" : null
  }, {passive: true})
  el.addEventListener("touchmove", e => {
    if (mode === "no" || mode === "scroll") return
    const t = e.touches[0], ddy = t.clientY - tY, ddx = t.clientX - tX
    if (mode === null) {
      if (Math.abs(ddy) < 6 && Math.abs(ddx) < 6) return
      const atTop = (scroller()?.scrollTop || 0) <= 0
      const grab = !!e.target.closest(".grab-zone")
      if (Math.abs(ddx) > Math.abs(ddy) || !(grab || (atTop && ddy > 0))) { mode = "scroll"; return }
      mode = "drag"; start(tY)
    }
    e.preventDefault(); move(t.clientY)
  }, {passive: false})
  const tend = () => { if (mode === "drag") end(); mode = null }
  el.addEventListener("touchend", tend); el.addEventListener("touchcancel", tend)

  // Mouse (finestra stretta sul computer): solo dalla maniglia, dal disco o dalla barra in alto
  el.addEventListener("pointerdown", e => {
    if (e.pointerType !== "mouse" || e.target.closest("button,canvas,a") || el.classList.contains("bento-on") || !e.target.closest(".grab-zone")) return
    el.setPointerCapture(e.pointerId); start(e.clientY)
  })
  el.addEventListener("pointermove", e => { if (on && e.pointerType === "mouse") move(e.clientY) })
  el.addEventListener("pointerup", e => { if (e.pointerType === "mouse") end() })
}

// ---- Animazione: disco, punti a tempo con i BPM, avanzamento ----
// Leggera per il telefono: da fermo non fa niente; le onde si ridisegnano 12 volte al secondo
// (si spostano di un pixel ogni tanto, non serve di più) e i minuti 4 volte al secondo.
// Così il processore resta libero per i tocchi.
let lastWave = 0, lastText = 0, resting = false
function loop(n) {
  requestAnimationFrame(loop)
  const playing = !audio.paused && !switching && !!cur
  if (!playing) { if (!resting) { rest(); resting = true } return }
  resting = false
  const reduce = RM(), np = document.getElementById("np")

  // I punti pulsano a tempo: niente analisi dell'audio, così funziona anche con i file nel bucket.
  // Il puntino del lettore grande è un'animazione CSS (beatPhase la mette in fase): scritto da qui a ogni
  // frame costringeva la pagina a ridisegnarsi 60 volte al secondo.
  const beat = cur.bpm ? 60 / cur.bpm : 0.5, t = audio.currentTime || 0
  const phase = 1 - ((t % beat) / beat)
  // I puntini del mini lettore si vedono solo sul computer
  if (!reduce && !isPhone()) for (const svg of document.querySelectorAll(".viz")) for (const ci of svg.children) {
    const c = +ci.dataset.c, r = +ci.dataset.r
    const wave = 0.5 + 0.5 * Math.sin(t * 3.2 - c * 0.7 + r * 0.5)
    const e = Math.pow(phase, 3) * (1 - c / 9)
    ci.style.transform = `scale(${(0.3 + e * 0.7 * (0.55 + wave * 0.45)).toFixed(3)})`
    ci.style.opacity = (0.4 + e * 0.6).toFixed(3)
  }

  if (n - lastWave > 80 && !scrub) {
    lastWave = n
    const pr = audio.duration ? audio.currentTime / audio.duration : 0
    drawWave(document.getElementById("pwave"), cur.peaks, pr)
    if (np) drawWave(document.getElementById("npwave"), cur.peaks, pr)
    const rc = document.querySelector(`canvas[data-wave="${cur.id}"]`); if (rc && rc.clientWidth) { rc._prog = pr; drawWave(rc, cur.peaks, pr) }
    // barretta del mini lettore su telefono: scala (scheda grafica) invece della larghezza (ricalcolo)
    for (const el of document.querySelectorAll(".mprog i")) el.style.transform = `scaleX(${pr.toFixed(4)})`
  }
  if (n - lastText > 250 && !scrub) {
    lastText = n
    const txt = fmt(audio.currentTime)
    for (const el of document.querySelectorAll("[data-cur]")) if (el.textContent !== txt) el.textContent = txt
  }
}
// In pausa: punti a riposo, una volta sola
function rest() {
  for (const svg of document.querySelectorAll(".viz")) for (const ci of svg.children) { ci.style.transform = "scale(.32)"; ci.style.opacity = .35 }
}
requestAnimationFrame(loop)

// Il colpo del puntino cade sui secondi interi del battito, come prima: lo si rimette in fase a ogni
// partenza o salto (fra l'uno e l'altro l'animazione CSS tiene il tempo da sola)
function beatPhase() {
  if (!cur) return
  const t = switching ? 0 : audio.currentTime || 0
  for (const el of document.querySelectorAll("#np .beat")) {
    const period = parseFloat(el.style.getPropertyValue("--beat-period")) || .5
    el.style.animationDelay = `${-(t % period).toFixed(3)}s`
  }
}
audio.addEventListener("play", beatPhase)
audio.addEventListener("seeked", beatPhase)
audio.addEventListener("play", syncButtons)
audio.addEventListener("pause", syncButtons)
audio.addEventListener("ended", () => step(1))
audio.addEventListener("loadedmetadata", () => { $$("[data-dur]").forEach(el => { el.textContent = fmt(audio.duration) }) })

// The original player stays parked at its current position throughout the rehearsal.
let rehearsalOpening = false
async function tryMix(btn) {
  if (rehearsal || rehearsalOpening || !cur || switching) return
  const a = cur, id = btn.dataset.trymix
  const list = btn.hasAttribute("data-queued") ? queue : mixCache.get(a.id) || []
  const b = list.find(x => x.id === id)
  if (!b || a.id === b.id) return
  // Il motore audio nasce qui, dentro il tocco e prima di ogni attesa: su iPhone, creato dopo il download
  // del modulo (qualche secondo su rete lenta) resterebbe sospeso e la prova sarebbe muta.
  audioContext()
  // Primo uso: si scarica il modulo. Intanto il brano continua a suonare.
  rehearsalOpening = true
  btn.classList.add("busy")
  let mod
  try { mod = await loadRehearsal() } catch (_) { return toast("Non riesco a caricare la prova del passaggio") } finally {
    rehearsalOpening = false
    btn.classList.remove("busy")
  }
  // Nel frattempo è cambiato brano o si è chiuso il lettore grande: niente prova
  if (rehearsal || !cur || cur.id !== a.id || !$("#np")) return
  const wasPlaying = !audio.paused
  const cue = validCue(b.cue, b.dur) ? {seconds: cueSeconds(b.cue), label: "Cue"} : null
  const peaks = latestPeaks(b.id, b.peaks)
  const source = cue || (peaks.length >= 40 && b.dur && peaks.some(x => Math.abs(x - peaks[0]) > 5)
    ? {seconds: Math.floor(dropPoint(peaks) * b.dur), label: "Drop stimato"} : null)
  audio.pause()
  rehearsal = mod.openRehearsal({
    a, b, source,
    urls: () => Promise.all([urlFor(a.id, a), urlFor(b.id, b)]),
    finish(mode, position) {
      rehearsal = null
      if (mode === "switch" || a.id !== cur?.id) return
      if (mode === "continue") {
        const nextQueue = queue.some(q => q.id === id) ? queue : list
        play(b, nextQueue, {seconds: position})
        $("#np .npscroll")?.scrollTo(0, 0)
        $("#np [data-toggle]")?.focus({preventScroll: true})
        return
      }
      if (mode === "error") toast("Non riesco a preparare questo passaggio")
      const trigger = btn.isConnected ? btn : $(`#np [data-trymix="${id}"]`) || $("#np [data-closenp]")
      trigger?.focus({preventScroll: true})
      if (wasPlaying) audio.play().catch(() => toast("Premi play per riprendere il brano"))
    }
  })
  rehearsal.prepare()
}

// Comandi globali del lettore (funzionano su ogni pagina)
document.addEventListener("click", e => {
  const tm = e.target.closest("[data-trymix]")
  if (tm) return tryMix(tm)
  const m = e.target.closest("[data-mixplay],[data-qplay]")
  if (m) return playFromNP(m.dataset.qplay ? "q" : "m", m.dataset.qplay || m.dataset.mixplay)
  const b = e.target.closest("[data-toggle],[data-step],[data-np],[data-closenp]"); if (!b) return
  if ("toggle" in b.dataset) toggle()
  else if (b.dataset.step) step(+b.dataset.step)
  else if ("np" in b.dataset) openNP()
  else if ("closenp" in b.dataset) closeNP()
})
// Scorrere sull'onda senza staccare il dito: il punto segue il dito, i minuti si aggiornano,
// e il brano salta lì quando lasci (come SoundCloud). Un tocco secco salta subito.
let scrub = null
document.addEventListener("pointerdown", e => {
  const c = e.target.closest("canvas[data-seek]"); if (!c || !cur || e.button > 0) return
  if (c.dataset.wave && c.dataset.wave !== cur.id) return
  e.preventDefault()
  try { c.setPointerCapture(e.pointerId) } catch (_) {}
  scrub = {c, id: e.pointerId, f: 0}
  document.body.classList.add("scrubbing"); c.classList.add("scrub")
  moveScrub(e)
})
function moveScrub(e) {
  if (!scrub || e.pointerId !== scrub.id) return
  const r = scrub.c.getBoundingClientRect()
  scrub.f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
  const t = scrub.f * (audio.duration || cur.dur || 0)
  for (const cv of waveCanvases()) drawWave(cv, cur.peaks, 0, scrub.f)
  for (const el of document.querySelectorAll("[data-cur]")) el.textContent = fmt(t)
}
function endScrub(e) {
  if (!scrub || e.pointerId !== scrub.id) return
  const f = scrub.f; scrub.c.classList.remove("scrub"); scrub = null
  document.body.classList.remove("scrubbing")
  seek(f)
  for (const cv of waveCanvases()) drawWave(cv, cur.peaks, f)
}
const waveCanvases = () => [$("#pwave"), $("#npwave"), cur && document.querySelector(`canvas[data-wave="${cur.id}"]`)].filter(c => c && c.clientWidth)
document.addEventListener("pointermove", moveScrub)
document.addEventListener("pointerup", endScrub)
document.addEventListener("pointercancel", endScrub)
// Tastiera: spazio play/pausa, ← → brano precedente/successivo, F lettore grande, / cerca, Esc chiude
document.addEventListener("keydown", e => {
  if (rehearsal || e.defaultPrevented || e.target.closest("#deck")) return
  if (e.key === "Escape" && $("#np") && !document.querySelector(".menu,.sheet,.modal")) closeNP()
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.target.closest("input,textarea,select,[contenteditable]") || document.querySelector(".menu,.sheet,.modal")) return
  if (e.target.closest("[role=dialog]") && !e.target.closest("#np")) return
  if (e.code === "Space" && cur && !e.target.closest("button,a,[tabindex]")) { e.preventDefault(); toggle() }
  else if (e.key === "ArrowRight" && cur && !e.target.closest("[data-grip]")) { e.preventDefault(); step(1) }
  else if (e.key === "ArrowLeft" && cur && !e.target.closest("[data-grip]")) { e.preventDefault(); step(-1) }
  else if ((e.key === "f" || e.key === "F") && cur && !e.repeat) { e.preventDefault(); $("#np:not(.out)") ? closeNP() : openNP() }
  else if (e.key === "/" && $("#q")) { e.preventDefault(); $("#q").focus() }
})
