// Le liste sul Mac (Libreria, La mia lista, serate): chi suona sta in testa alla pagina, largo, con la copertina intera che prosegue sfocata accanto all'onda.
// Sotto c'è la lista, e ogni riga ha la sua onda in piccolo. Quando scorrendo la testata esce, una barra in basso ne tiene comandi e onda.
//
// È la card del telefono (card.js) girata in orizzontale: stessi colori, stesso disegno dell'onda. Qui però sta tutta nello schermo e si
// muove il cursore. I riquadri li mette il server (stage e dock in a2n_components.ex); nelle altre pagine c'è il pannello (now.js).
import {$, $$, coverHtml, closeMenu, esc, fmt, openPop, RM, still, titleHtml, trackOf, typeLine, use} from "./ui"
import * as Player from "./player"
import {rowShape, secondsAt, wideWave} from "./wave"
import {findTint, stage as colors, tintOf} from "./tint"
import {mixList, thenHtml} from "./mixes"
import {echo} from "./echo"

const wide = matchMedia("(min-width:1280px) and (min-height:501px)")
const OUT = "cubic-bezier(.23,1,.32,1)", SHOW = 200
const here = () => wide.matches ? $("#stage") : null
const palette = t => colors(tintOf(t), t.who)

const CTL = `<div class="ctl"><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="play" data-toggle aria-label="Ascolta">${use("play")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button></div>`
const LINE = `<div class="lane" data-scrub data-whole role="slider" tabindex="0" aria-label="Posizione nel brano" aria-valuemin="0" aria-valuenow="0"><div class="strips"></div><p class="clock num" aria-hidden="true"><span data-now>0:00</span><i data-left></i></p><i class="aim num" aria-hidden="true" hidden><b></b></i></div>`
const STAGE = `<div class="lights"></div>
  <div class="shot"><div class="photos"></div><button class="go" data-enter></button></div>
  <div class="now"><div class="top"><div class="who"></div><button class="nums num" data-mixpop aria-haspopup="dialog" aria-expanded="false"></button></div>
    ${LINE}<div class="foot">${CTL}<div class="then"></div></div></div>`
const DOCK = `<div class="photos"></div><button class="names" data-totop aria-label="Torna al brano in ascolto"></button>${CTL}${LINE}`

// ---- L'onda larga, in testata e nella barra ----
function lane(box, t) {
  const s = Player.shapeOf(t.id), on = Player.current()?.id === t.id, c = palette(t), dur = s?.dur || t.dur || 0
  const key = [t.id, on, !!s, s?.drops.length, dur, box.clientWidth, box.clientHeight, c.accent].join()
  if (!box.clientWidth || box.key === key) return
  box.key = key; box.shape = s; box.dur = dur
  wideWave($(".strips", box), s, c, {ride: on && Player.ride})
  // Il tempo sta sul cursore, che è il trattino fra i due numeri; ai bordi si ferma, per non uscire dall'onda
  const clock = $(".clock", box), w = box.clientWidth
  clock.style.width = ""; $("[data-now]", box).textContent = fmt(dur); $("[data-left]", box).textContent = "−" + fmt(dur)
  const wideClock = Math.ceil(clock.offsetWidth), edge = Math.min(.5, wideClock / 2 / w), end = `translateX(${w - wideClock}px)`
  clock.style.width = wideClock + "px"; $("[data-now]", box).textContent = "0:00"; clock.style.transform = "none"
  if (on && dur) Player.ride(clock, "none", end, dur, [[edge, "none"], [1 - edge, end]])
  box.setAttribute("aria-valuemax", Math.round(dur))
}
// Passandoci sopra si legge dove si andrebbe. Vicino a un drop ci si aggancia, una battuta prima
function aim(e) {
  const box = e.target.closest?.("#stage .lane,#dock .lane"); if (!box?.dur) return
  const r = box.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), at = f * box.dur
  const to = box.shape ? secondsAt(box.shape, f, r.width) : at, caught = !!box.shape?.drops.length && Math.abs(to - at) > .001 && at < box.dur - .5
  const mark = $(".aim", box); mark.hidden = false
  mark.classList.toggle("caught", caught); mark.style.transform = `translateX(${to / box.dur * r.width}px)`; mark.firstChild.textContent = caught ? "Drop" : fmt(to)
}
document.addEventListener("pointermove", aim, {passive: true})
// Prima di suonare si vede il brano che partirebbe: spostarcisi lo sceglie, senza farlo partire (player.js poi segue il gesto)
document.addEventListener("pointerdown", e => { if (e.button === 0 && e.target.closest?.("#stage .lane,#dock .lane")) Player.choose() }, true)

// ---- La testata ----
// Il nuovo sale sopra il vecchio, che poi se ne va: cambiando ancora a metà non si vede un buco
function over(box, el, soft) {
  const old = [...box.children]; box.append(el)
  if (!soft || RM() || !old.length) return old.forEach(x => x.remove())
  el.animate([{opacity: 0}, {opacity: 1}], {duration: SHOW, easing: OUT}).finished.then(() => old.forEach(x => x.remove()), () => {})
}
// Prima la miniatura, che la lista ha già scaricato: la foto c'è dal primo istante e si affina da sola
async function sharpen(photo, t) {
  for (const src of [t.cover, t.art]) {
    if (!src) continue
    const img = new Image(); img.src = src; img.alt = ""
    try { await img.decode() } catch (_) { continue }
    if (!photo.isConnected) return
    photo.append(img)
  }
}
function light(t, c) {
  const el = document.createElement("i"); el.className = "light"
  el.style.setProperty("--top", c.top); el.style.setProperty("--base", c.base)
  echo(t, true).then(url => el.style.setProperty("--light", url), () => {})
  return el
}

function draw() {
  const box = here(); if (!box) return
  const t = Player.shown()
  if (!t) { box.replaceChildren(); box.key = box.id_ = null; return }
  if (!box.firstElementChild) box.innerHTML = STAGE
  const n = Player.following(), c = palette(t), key = JSON.stringify([t, c, n])
  if (box.key !== key) {
    const changed = box.id_ && box.id_ !== t.id, fresh = box.id_ !== t.id, focus = $(".then", box).contains(document.activeElement)
    if (fresh || box.cover !== t.cover || box.base !== c.base) {
      const photo = still(t)
      over($(".photos", box), photo, changed); over($(".lights", box), light(t, c), changed); sharpen(photo, t)
    }
    box.key = key; box.id_ = t.id; box.cover = t.cover; box.base = c.base
    for (const [name, value] of Object.entries(c)) box.style.setProperty(`--${name}`, value)
    $("[data-enter]", box).setAttribute("aria-label", `Entra in ${t.title}`)
    $(".who", box).innerHTML = `<h2 title="${esc(t.title)}">${titleHtml(t)}</h2><p class="ar">${typeLine(t)}</p>`
    const facts = [t.bpm && `${t.bpm} BPM`, t.key].filter(Boolean)
    $(".nums", box).innerHTML = `${facts.map(x => `<b>${esc(x)}</b>`).join("")}<span>Si mixa con</span>${use("down")}`
    const then = $(".then", box); then.hidden = !n; if (n) then.innerHTML = thenHtml(t, n)
    // Chi è passato a quello dopo da tastiera non perde il posto: quella riga non c'è più, il play sì
    if (focus && !document.activeElement?.closest?.("#stage")) $("[data-toggle]", box).focus({preventScroll: true})
    if (changed && !RM()) for (const e of [$(".who", box), $(".strips", box)]) e.animate([{opacity: .3}, {opacity: 1}], {duration: SHOW, easing: OUT})
  }
  lane($(".lane", box), t); watch(box)
  if (!Player.shapeOf(t.id)) Player.loadShape(t).then(() => { if (Player.shown()?.id === t.id) { const b = here(), d = $("#dock"); if (b?.firstElementChild) lane($(".lane", b), t); if (d && !d.hidden) lane($(".lane", d), t) } })
  findTint(t).then(found => { if (found && Player.shown()?.id === t.id) draw() }).catch(() => {})
  drawDock(t, c)
}

// ---- La barra in basso ----
// C'è solo quando l'onda della testata non si vede. Nascosta non si muove niente (player.js), quindi ricomparendo si rimette in pari
let gone = false, watched = null, eye = null
function watch(box) {
  const line = $(".lane", box); if (watched === line) return
  eye?.disconnect(); watched = line; gone = false
  eye = new IntersectionObserver(([e]) => { gone = !e.isIntersecting; showDock() }, {root: $("#main"), threshold: .25})
  eye.observe(line)
}
function drawDock(t, c) {
  const dock = $("#dock"); if (!dock) return
  if (!dock.firstElementChild) dock.innerHTML = DOCK
  const key = JSON.stringify([t, c])
  if (dock.key !== key) {
    dock.key = key
    for (const [name, value] of Object.entries(c)) dock.style.setProperty(`--${name}`, value)
    $(".photos", dock).innerHTML = coverHtml(t)
    $(".names", dock).innerHTML = `<span class="tt">${titleHtml(t)}</span><span class="ar">${typeLine(t)}</span>`
  }
  showDock()
}
function showDock() {
  const dock = $("#dock"), t = here() && Player.shown(); if (!dock) return
  const on = gone && !!t
  if (on === !dock.hidden && !dock.leaving) { if (on) lane($(".lane", dock), t); return }
  dock.leaving?.cancel(); dock.leaving = null
  document.body.classList.toggle("has-dock", on)
  if (on) { dock.hidden = false; lane($(".lane", dock), t); return Player.align(true) }
  if (RM()) { dock.hidden = true; return }
  const out = dock.leaving = dock.animate([{}, {opacity: 0, transform: "translateY(12px)"}], {duration: 120, easing: "ease"})
  out.finished.then(() => { dock.leaving = null; dock.hidden = true }, () => {})
}

// ---- Le onde nelle righe ----
// Una colonna per battuta, circa mezzo KB a brano: si chiedono tutte insieme e si disegnano quelle vicine allo schermo
const rows = new Map() // id → {s, old}: old se il brano non è mai stato analizzato, e l'analisi può ancora arrivare
let asking = false, seen = null, seenIn = null
function rowWave(box) {
  const row = box.closest(".row"), hit = rows.get(row?.dataset.id); if (!hit || !box.clientWidth) return
  const t = trackOf(row), on = Player.current()?.id === t.id, c = palette(t), key = [on, hit.old, box.clientWidth, c.accent].join()
  if (box.key === key && box.firstChild) return
  box.key = key; wideWave(box, hit.s, c, {soft: true, ride: on && Player.ride})
}
function syncWaves(root) {
  const boxes = wide.matches ? $$("#list .rwave", root) : []
  // Da una serata all'altra la pagina è nuova, e con lei il riquadro che scorre
  if (!boxes.length || seenIn !== $("#main")) { seen?.disconnect(); seen = null }
  if (!boxes.length) return
  seenIn = $("#main")
  seen ||= new IntersectionObserver(all => { for (const e of all) { e.target.near = e.isIntersecting; if (e.isIntersecting) rowWave(e.target) } }, {root: seenIn, rootMargin: "400px 0px"})
  for (const b of boxes) { if (b.near === undefined) { b.near = false; seen.observe(b) } else if (b.near) rowWave(b) }
  const missing = boxes.map(b => b.closest(".row")).filter(r => { const hit = rows.get(r.dataset.id); return !hit || (hit.old && !r.hasAttribute("data-old")) })
  if (!missing.length || asking) return
  asking = true
  const lengths = new Map(missing.map(r => [r.dataset.id, trackOf(r)?.dur]))
  Player.ask("waves", {ids: [...lengths.keys()]}).then(r => {
    for (const w of r?.waves || []) rows.set(w.id, {s: rowShape(w, lengths.get(w.id)), old: !w.grid})
    // Quello che il server non ha dato non si richiede a ogni aggiornamento
    for (const id of lengths.keys()) if (!rows.has(id)) rows.set(id, {s: null, old: false})
    for (const b of $$("#list .rwave")) if (b.near) rowWave(b)
  }).catch(() => {}).finally(() => { asking = false })
}

// Dopo ogni aggiornamento della pagina (now.js)
export function syncStage(root) {
  if (!$("#stage", root)) { eye?.disconnect(); eye = watched = null; gone = false; document.body.classList.remove("has-dock"); return }
  draw(); syncWaves(root)
}

Player.listen(what => {
  if (!here()) return
  if (what === "track") { closeMenu(); syncWaves(document) }
  if (["track", "data", "shape", "queue"].includes(what)) draw()
})
let settle = 0
const again = () => { syncStage(document); showDock(); Player.align(true); Player.tick() }
addEventListener("resize", () => { clearTimeout(settle); settle = setTimeout(again, 150) })
wide.addEventListener("change", again)

document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-mixpop],[data-totop]"); if (!b) return
  if ("totop" in b.dataset) return $("#main").scrollTo({top: 0, behavior: RM() ? "instant" : "smooth"})
  const t = Player.shown(); if (t) openPop(b, "Si mixa con", box => mixList(box, t))
})
