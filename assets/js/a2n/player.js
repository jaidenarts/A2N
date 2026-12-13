// Lettore globale: vive nel layout principale, quindi la musica continua cambiando pagina.
// Disco che gira (fisica dal Music Player Widget di 21st.dev), aura dai colori del brano,
// lettore grande su telefono e desktop con trascinamento verso il basso per chiudere.
import {$, $$, esc, use, fmt, isPhone, RM, T, coverHtml, toast, parseKey, keyScore, keyColor, bpmDelta, mixes} from "./ui"
import {drawWave} from "./wave"

const audio = new Audio()
audio.preload = "none"
let cur = null          // brano in ascolto (oggetto dal data-track della riga)
let queue = []          // coda: i brani della lista da cui è partito l'ascolto
let fetchUrl = null     // funzione che chiede al server un URL firmato fresco

export const current = () => cur
export const isPlaying = () => !!cur && !audio.paused

export function setUrlFetcher(fn) { fetchUrl = fn }

export async function play(track, list) {
  if (!track) return
  if (cur && cur.id === track.id) { audio.paused ? audio.play() : audio.pause(); return }
  if (list && list.length) queue = list
  cur = track
  burst = 1
  setAura(track.pal)
  renderPlayer()
  if ($("#np")) fillNP()
  try {
    const url = await fetchUrl(track.id)
    if (!cur || cur.id !== track.id) return
    audio.src = url
    await audio.play()
  } catch (_) {
    toast("Non riesco a far partire il brano")
  }
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({title: track.title, artist: track.artist || "", album: "A2N", artwork: track.cover ? [{src: track.cover, sizes: "600x600", type: "image/jpeg"}] : []})
      navigator.mediaSession.setActionHandler("nexttrack", () => step(1))
      navigator.mediaSession.setActionHandler("previoustrack", () => step(-1))
    } catch (_) {}
  }
}

export function toggle() { if (cur) audio.paused ? audio.play() : audio.pause() }

export function step(d) {
  if (!queue.length) return
  const i = queue.findIndex(t => t.id === (cur && cur.id))
  const next = queue[(i + d + queue.length) % queue.length]
  if (next) { cur = null; play(next) }
  if ($("#np")) fillNP()
}

export function seek(frac) { if (audio.duration) audio.currentTime = frac * audio.duration }

// Se il brano cambia (tipo, "In set") aggiorna i dati senza interrompere
export function refresh(track) {
  if (cur && track && cur.id === track.id) {
    cur = {...cur, ...track}
    if ("key" in track || "bpm" in track) mixCache.delete(cur.id)
    if ($("#np")) fillNP()
    // Titolo e dati anche nella barra in basso, senza ridisegnare l'onda
    const t = $("#player .now .t"), a = $("#player .now .a")
    if (t) t.textContent = cur.title
    if (a) a.textContent = `${cur.artist || ""}${cur.bpm ? " · " + cur.bpm + " BPM" : ""}${cur.key ? " · " + cur.key : ""}`
  }
}

function setAura(p) {
  if (!p || p.length < 3) return
  const r = document.documentElement.style
  r.setProperty("--a1", p[0]); r.setProperty("--a2", p[1]); r.setProperty("--a3", p[2])
}

const discEl = t => `<div class="disc"><div class="spin">${coverHtml(t)}</div><div class="hole"></div></div>`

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
    playerFor = cur.id
    const t = cur
    p.innerHTML = `
      <button class="now" data-np aria-label="Apri il lettore">${discEl(t)}<div><div class="t">${esc(t.title)}</div><div class="a num">${esc(t.artist || "")}${t.bpm ? " · " + t.bpm + " BPM" : ""}${t.key ? " · " + esc(t.key) : ""}</div></div></button>
      <div class="pmid"><div class="ctl"><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="playbtn" data-toggle aria-label="Riproduci o pausa">${use("pause")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button></div>
        <span class="time num" data-cur>0:00</span><canvas id="pwave" data-seek aria-label="Posizione nel brano"></canvas><span class="time num" data-dur>${fmt(t.dur)}</span></div>
      <div class="pright"><span class="d-only">${vizSvg()}</span><a class="ib d-only" href="/download/${t.id}" aria-label="Scarica">${use("dl")}</a><button class="playbtn m-only" data-toggle aria-label="Riproduci o pausa" style="width:42px;height:42px">${use("pause")}</button></div>
      <div class="mprog"><i></i></div>`
    requestAnimationFrame(() => drawWave($("#pwave"), t.peaks, 0))
  }
  p.classList.remove("idle")
  syncButtons()
}

export function syncButtons() {
  const on = id => cur && cur.id === id && !audio.paused
  $$("[data-play]").forEach(b => { const u = b.querySelector("use"); if (u) u.setAttribute("href", on(b.dataset.play) ? "#pause" : "#play") })
  $$("[data-toggle] use").forEach(u => u.setAttribute("href", audio.paused ? "#play" : "#pause"))
  $$(".row[data-id]").forEach(r => {
    r.classList.toggle("playing", !!cur && r.dataset.id === cur.id)
    // Mentre ascolti, le righe che si mixano col brano in ascolto si accendono sulla tonalità
    const ok = !!cur && mixes(cur, {id: r.dataset.id, key: r.dataset.key, bpm: r.dataset.bpm})
    r.classList.toggle("mixok", ok)
    if (ok) r.title = `Si mixa con “${cur.title}”`; else r.removeAttribute("title")
  })
  const np = $("#np"); if (np) np.classList.toggle("playing", !!cur && !audio.paused)
}

// ---- Lettore grande ----
// Telefono: disco, titolo, onda e comandi in colonna. Desktop: card (bento) con tutto quello che serve
// a un DJ sul brano in ascolto: BPM a tempo, ruota Camelot, brani che si mixano, stato, coda.
export function openNP() {
  const prev = $("#np"); if (!cur || (prev && !prev.classList.contains("out"))) return
  prev?.remove(); $("#np-scrim")?.remove()
  const el = document.createElement("div"); el.className = "np"; el.id = "np"
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "In riproduzione")
  // Velo scuro dietro: toccandolo (sul telefono resta una striscia in alto) il lettore si chiude
  const scrim = document.createElement("div"); scrim.className = "np-scrim"; scrim.id = "np-scrim"
  scrim.addEventListener("click", () => closeNP())
  document.body.append(scrim, el); fillNP(); bindNPDrag(el)
  // La card sale piano, la pagina dietro arretra (come un foglio di iOS)
  document.body.classList.add("np-open")
  el.addEventListener("animationend", e => { if (e.target === el && e.animationName === "np-rise") el.classList.add("risen") })
  setTimeout(() => $("[data-closenp]", el)?.focus({preventScroll: true}), 700)
}

let npMode = null
export function fillNP() {
  const el = $("#np"), t = cur; if (!el || !t) return
  npMode = isPhone() ? "phone" : "desk"
  el.classList.toggle("bento-on", npMode === "desk")
  if (npMode === "phone") fillPhone(el, t); else fillDesk(el, t)
  el.classList.toggle("playing", !audio.paused)
  requestAnimationFrame(() => drawWave($("#npwave"), t.peaks, audio.duration ? audio.currentTime / audio.duration : 0))
}
// Passando da telefono a desktop (o finestra ridimensionata) il lettore si ridisegna nella forma giusta
matchMedia("(max-width:860px)").addEventListener("change", () => { if ($("#np")) fillNP() })

const aura = `<div class="aura" aria-hidden="true"><div class="blob"></div><div class="grain"></div><div class="shade"></div></div>`
const ctlHtml = () => `<div class="ctl"><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="playbtn" data-toggle aria-label="Riproduci o pausa">${use(audio.paused ? "play" : "pause")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button></div>`
const insetChip = t => t.scope === "shared" ? `<button class="chip ${t.inSet ? "on" : ""}" data-np-inset="${t.id}" aria-pressed="${!!t.inSet}">${use("pin")}In set</button>` : ""

// Le card sotto il titolo: uguali su desktop (bento) e telefono (in colonna, scorrendo)
const statsCard = t => `<section class="bc b-stats">
    <div class="st"><span class="lb">BPM</span><b class="num">${t.bpm || "—"}</b><i class="beat" aria-hidden="true"></i></div>
    <div class="st" style="--kc:${keyColor(t.key)}"><span class="lb">Tonalità</span><b class="kc">${esc(t.key || "—")}</b></div>
    <div class="st"><span class="lb">Durata</span><b class="num">${fmt(t.dur || audio.duration)}</b></div>
  </section>`
const wheelCard = t => `<section class="bc b-wheel"><h3>Ruota Camelot</h3><div class="wheelbox">${wheel(t.key)}</div><p class="legend">${wheelLegend(t.key)}</p></section>`
const lifeCard = t => `<section class="bc b-life">${lifeHtml(t)}</section>`
const mixCard = (t, withNext = true) => `<section class="bc b-mix">
    <h3>Si mixa con</h3><p class="sub">Tonalità compatibile e BPM entro il 6 %</p>
    <div class="mixlist" data-mixfor="${t.id}">${mixCache.has(t.id) ? mixHtml(t, mixCache.get(t.id)) : `<div class="mixload"><i></i><i></i><i></i></div>`}</div>
    ${withNext ? `<h3 class="nx">In coda</h3><div class="next">${nextHtml(t)}</div>` : ""}
  </section>`
const nextCard = t => `<section class="bc b-next"><h3>In coda</h3><div class="next">${nextHtml(t)}</div></section>`

// Telefono: in alto disco, titolo, onda e comandi (trascina giù da lì per chiudere);
// scorrendo arrivano le stesse card del desktop: BPM, brani che si mixano, ruota, stato, coda.
function fillPhone(el, t) {
  const ty = T[t.type] || T.original
  el.innerHTML = `${aura}
    <div class="npscroll"><div class="hero">
      <div class="grabber grab-zone" aria-hidden="true"><i></i></div>
      <div class="bar1 grab-zone"><button class="ib" data-closenp aria-label="Chiudi">${use("down")}</button><span>${ty.plural}${t.by ? " · da " + esc(t.by) : ""}</span><button class="ib" data-menu-track aria-label="Altre azioni">${use("more")}</button></div>
      <div class="bigdisc grab-zone">${discEl(t)}</div>
      <h2>${esc(t.title)}</h2><div class="a num">${esc(t.artist || "")}${t.bpm ? " · " + t.bpm + " BPM" : ""}${t.key ? " · " + esc(t.key) : ""}</div>
      <canvas id="npwave" data-seek aria-label="Posizione nel brano"></canvas><div class="tm num"><span data-cur>${fmt(audio.currentTime)}</span><span data-dur>${fmt(t.dur || audio.duration)}</span></div>
      ${ctlHtml()}
      <div class="chips2">${insetChip(t)}<button class="chip" data-np-crate>${use("crate")}Crate</button><button class="chip" data-np-edit>${use("edit")}Info</button><a class="chip" href="/download/${t.id}" aria-label="Scarica">${use("dl")}</a></div>
      <div class="more-hint" aria-hidden="true">${use("down")}</div>
    </div>
    <div class="npmore">${statsCard(t)}${mixCard(t, false)}${wheelCard(t)}${lifeCard(t)}${nextCard(t)}</div></div>`
  if (!mixCache.has(t.id)) loadMix(t)
}

function fillDesk(el, t) {
  const ty = T[t.type] || T.original
  const pos = queue.findIndex(q => q.id === t.id)
  el.innerHTML = `${aura}
    <div class="bar1"><button class="ib" data-closenp aria-label="Chiudi (Esc)">${use("down")}</button>
      <span>In riproduzione${queue.length > 1 && pos >= 0 ? ` · <span class="num">${pos + 1} di ${queue.length}</span>` : ""}</span>
      <button class="ib" data-menu-track aria-label="Altre azioni">${use("more")}</button></div>
    <div class="bento">
      <section class="bc b-cover" aria-hidden="true">
        <div class="vinyl">${discEl(t)}</div>
        <div class="sleeve">${coverHtml(t)}</div>
      </section>
      <section class="bc b-main">
        <div class="who"><span class="tp" style="--tc:${ty.c}"><i></i>${ty.label}</span>
          <span class="by"><span class="av sm" style="--pc:${t.byColor || "var(--ink-3)"}">${esc((t.by || "?").charAt(0))}</span>${esc(t.by || "")}${t.added ? ` · ${esc(t.added)}` : ""}</span></div>
        <h2>${esc(t.title)}</h2>
        <div class="a">${esc(t.artist || "Artista sconosciuto")}${t.genre ? ` · ${esc(t.genre)}` : ""}</div>
        <div class="wv"><canvas id="npwave" data-seek aria-label="Posizione nel brano"></canvas>
          <div class="tm num"><span data-cur>${fmt(audio.currentTime)}</span><span data-dur>${fmt(t.dur || audio.duration)}</span></div></div>
        <div class="row2">${ctlHtml()}
          <div class="chips2">${insetChip(t)}
            <button class="chip" data-np-crate>${use("crate")}Crate</button>
            <button class="chip" data-np-edit>${use("edit")}Info</button>
            <a class="chip" href="/download/${t.id}">${use("dl")}Scarica</a></div></div>
      </section>
      ${statsCard(t)}${wheelCard(t)}${lifeCard(t)}${mixCard(t)}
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
  let head, cls = "safe"
  if (t.scope !== "shared") head = ["Nella tua lista", "Lo vedi solo tu e non scade."]
  else if (t.inSet) head = ["In set", "Non scade finché resta spuntato."]
  else if (t.inCrate) head = ["In una crate", "Non scade finché resta in una crate."]
  else if (t.left) { head = [`Scade tra ${t.left}`, "Scaricalo o mettilo in set per tenerlo."]; cls = t.hot ? "hot" : "warn" }
  else head = ["In libreria", "Si tiene se qualcuno lo usa."]
  return `<h3>Stato</h3><div class="lstate ${cls}"><b>${esc(head[0])}</b><span>${esc(head[1])}</span></div>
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

function mixHtml(t, list) {
  if (!list.length) return `<p class="none">${parseKey(t.key) || t.bpm ? "Nessun brano compatibile in libreria o nella tua lista, per ora." : "Servono BPM o tonalità: aggiungili da <b>Info</b>."}</p>`
  return list.map(m => `<button class="mx" data-mixplay="${m.id}">
    <span class="art">${coverHtml(m)}</span>
    <span class="tx"><b>${esc(m.title)}</b><span>${esc(m.artist || "")}</span></span>
    <span class="kk" style="--kc:${keyColor(m.key)}">${esc(m.key || "")}</span>
    <span class="dd num">${bpmDelta(t.bpm, m.bpm)}</span></button>`).join("")
}

function nextHtml(t) {
  const i = queue.findIndex(q => q.id === t.id)
  const up = queue.length > 1 ? [1, 2, 3].map(d => queue[(i + d + queue.length) % queue.length]).filter(q => q && q.id !== t.id) : []
  const seen = new Set(); const list = up.filter(q => !seen.has(q.id) && seen.add(q.id))
  if (!list.length) return `<p class="none">Avvia un brano da una lista per avere la coda.</p>`
  return list.map(q => `<button class="mx" data-qplay="${q.id}"><span class="art">${coverHtml(q)}</span><span class="tx"><b>${esc(q.title)}</b><span>${esc(q.artist || "")}</span></span><span class="kk" style="--kc:${keyColor(q.key)}">${esc(q.key || "")}</span><span class="dd num">${q.bpm ? q.bpm + " BPM" : ""}</span></button>`).join("")
}

export function playFromNP(kind, id) {
  if (kind === "q") { const q = queue.find(x => x.id === id); if (q) { cur = null; play(q) } }
  else { const list = mixCache.get(cur && cur.id) || []; const m = list.find(x => x.id === id); if (m) { cur = null; play(m) } }
}

export function closeNP(instant) {
  const el = $("#np"); if (!el || el.classList.contains("out")) return
  document.body.classList.remove("np-open")
  const scrim = $("#np-scrim")
  if (instant || RM()) { el.remove(); scrim?.remove(); return }
  // Scende dal punto in cui si trova (anche a metà di un trascinamento)
  const cs = getComputedStyle(el).transform
  const from = el.style.transform || (cs && cs !== "none" ? cs : "translateY(0)")
  el.style.animation = "none"; el.style.transform = from; el.getBoundingClientRect()
  el.classList.add("out")
  el.style.transition = "transform .48s cubic-bezier(.4,0,.2,1), border-radius .48s ease"
  el.style.transform = "translateY(102%)"
  scrim?.classList.add("out")
  setTimeout(() => { el.remove(); scrim?.remove() }, 500)
}

function bindNPDrag(el) {
  // Come i fogli di iOS: la card segue il dito, la pagina dietro torna avanti man mano,
  // e basta un gesto deciso (anche corto) o metà strada per chiuderla
  let y0 = 0, dy = 0, on = false, lastY = 0, lastT = 0, vel = 0
  const app = () => document.getElementById("app"), scrim = () => $("#np-scrim")
  el.addEventListener("pointerdown", e => {
    if (e.target.closest("button,canvas,a") || el.classList.contains("bento-on") || !e.target.closest(".grab-zone") || ($(".npscroll", el)?.scrollTop || 0) > 4) return
    on = true; y0 = lastY = e.clientY; lastT = performance.now(); vel = 0
    el.setPointerCapture(e.pointerId); el.style.transition = "none"; el.style.animation = "none"; el.classList.add("risen")
  })
  el.addEventListener("pointermove", e => {
    if (!on) return
    const now = performance.now(), raw = e.clientY - y0
    vel = vel * 0.6 + ((e.clientY - lastY) / Math.max(1, now - lastT)) * 0.4; lastY = e.clientY; lastT = now
    dy = raw > 0 ? raw : raw / 6
    el.style.transform = `translateY(${dy}px)`
    const p = Math.min(1, Math.max(0, dy) / innerHeight)
    const s = scrim(); if (s) { s.style.transition = "none"; s.style.opacity = 1 - p * 1.3 }
    const a = app(); if (a && !RM()) { a.style.transition = "none"; a.style.transform = `translateY(calc(var(--st) * ${1 - p})) scale(${0.94 + 0.06 * Math.min(1, p * 1.6)})` }
  })
  const end = () => {
    if (!on) return; on = false
    const a = app(); if (a) { a.style.transition = ""; a.style.transform = "" }
    if (dy > innerHeight * 0.28 || (vel > 0.45 && dy > 16)) closeNP()
    else {
      el.style.transition = "transform .55s var(--ease-drawer)"; el.style.transform = ""
      const s = scrim(); if (s) { s.style.transition = "opacity .4s ease"; s.style.opacity = "" }
    }
    dy = 0
  }
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end)
}

// ---- Animazione: disco, punti a tempo con i BPM, avanzamento ----
// Leggera per il telefono: da fermo non fa niente; le onde si ridisegnano 12 volte al secondo
// (si spostano di un pixel ogni tanto, non serve di più) e i minuti 4 volte al secondo.
// Così il processore resta libero per i tocchi.
let rot = 0, vel = 0, burst = 0, last = performance.now(), lastWave = 0, lastText = 0, resting = false
function loop(n) {
  requestAnimationFrame(loop)
  const dt = Math.min(64, n - last); last = n
  const playing = !audio.paused && !!cur, reduce = RM()
  if (!playing && vel < 0.003 && burst <= 0) { if (!resting) { rest(); resting = true } return }
  resting = false
  vel = playing && !reduce ? vel + (0.4375 - vel) * 0.2 : vel * 0.96
  rot += vel * dt / 16.7
  if (burst > 0) burst = Math.max(0, burst - dt / 620)
  const b = burst > 0 && !reduce ? -360 * Math.pow(burst, 3) : 0
  for (const el of document.querySelectorAll(".disc .spin")) el.style.transform = `rotate(${rot + b}deg)`
  if (!playing) return

  // I punti pulsano a tempo: niente analisi dell'audio, così funziona anche con i file nel bucket
  const beat = cur.bpm ? 60 / cur.bpm : 0.5, t = audio.currentTime || 0
  const phase = 1 - ((t % beat) / beat)
  // Solo sul puntino: una variabile sul lettore intero ricalcolerebbe gli stili di tutta la pagina a ogni fotogramma
  for (const el of document.querySelectorAll("#np .beat")) el.style.setProperty("--beat", reduce ? 0 : Math.pow(phase, 4).toFixed(3))
  if (!reduce) for (const svg of document.querySelectorAll(".viz")) for (const ci of svg.children) {
    const c = +ci.dataset.c, r = +ci.dataset.r
    const wave = 0.5 + 0.5 * Math.sin(t * 3.2 - c * 0.7 + r * 0.5)
    const e = Math.pow(phase, 3) * (1 - c / 9)
    ci.style.transform = `scale(${(0.3 + e * 0.7 * (0.55 + wave * 0.45)).toFixed(3)})`
    ci.style.opacity = (0.4 + e * 0.6).toFixed(3)
  }

  if (n - lastWave > 80) {
    lastWave = n
    const pr = audio.duration ? audio.currentTime / audio.duration : 0
    drawWave($("#pwave"), cur.peaks, pr); drawWave($("#npwave"), cur.peaks, pr)
    const rc = document.querySelector(`canvas[data-wave="${cur.id}"]`); if (rc && rc.clientWidth) drawWave(rc, cur.peaks, pr)
    for (const el of document.querySelectorAll(".mprog i")) el.style.width = pr * 100 + "%"
  }
  if (n - lastText > 250) {
    lastText = n
    const txt = fmt(audio.currentTime)
    for (const el of document.querySelectorAll("[data-cur]")) if (el.textContent !== txt) el.textContent = txt
  }
}
// In pausa: punti a riposo, una volta sola
function rest() {
  for (const el of document.querySelectorAll("#np .beat")) el.style.setProperty("--beat", 0)
  for (const svg of document.querySelectorAll(".viz")) for (const ci of svg.children) { ci.style.transform = "scale(.32)"; ci.style.opacity = .35 }
}
requestAnimationFrame(loop)

audio.addEventListener("play", syncButtons)
audio.addEventListener("pause", syncButtons)
audio.addEventListener("ended", () => step(1))
audio.addEventListener("loadedmetadata", () => { $$("[data-dur]").forEach(el => { el.textContent = fmt(audio.duration) }) })

// Comandi globali del lettore (funzionano su ogni pagina)
document.addEventListener("click", e => {
  const m = e.target.closest("[data-mixplay],[data-qplay]")
  if (m) return playFromNP(m.dataset.qplay ? "q" : "m", m.dataset.qplay || m.dataset.mixplay)
  const b = e.target.closest("[data-toggle],[data-step],[data-np],[data-closenp]"); if (!b) return
  if ("toggle" in b.dataset) toggle()
  else if (b.dataset.step) step(+b.dataset.step)
  else if ("np" in b.dataset) openNP()
  else if ("closenp" in b.dataset) closeNP()
})
document.addEventListener("pointerdown", e => {
  const c = e.target.closest("canvas[data-seek]"); if (!c || !cur) return
  if (c.dataset.wave && c.dataset.wave !== cur.id) return
  const r = c.getBoundingClientRect()
  seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)))
})
// Tastiera: spazio play/pausa, ← → brano precedente/successivo, F lettore grande, / cerca, Esc chiude
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && $("#np") && !document.querySelector(".menu,.sheet,.modal")) closeNP()
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.target.closest("input,textarea,select,[contenteditable]") || document.querySelector(".menu,.sheet,.modal")) return
  if (e.target.closest("[role=dialog]") && !e.target.closest("#np")) return
  if (e.code === "Space" && cur && !e.target.closest("button,a,[tabindex]")) { e.preventDefault(); toggle() }
  else if (e.key === "ArrowRight" && cur && !e.target.closest("[data-grip]")) { e.preventDefault(); step(1) }
  else if (e.key === "ArrowLeft" && cur && !e.target.closest("[data-grip]")) { e.preventDefault(); step(-1) }
  else if ((e.key === "f" || e.key === "F") && cur) { e.preventDefault(); $("#np") ? closeNP() : openNP() }
  else if (e.key === "/" && $("#q")) { e.preventDefault(); $("#q").focus() }
})
