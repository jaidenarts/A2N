// Il brano in ascolto fuori dal lettore: la barra in basso, il pannello a fianco della lista (Mac), la riga. Le copertine della
// serata stanno in covers.js. Una regola sola: primo tocco ascolti, secondo tocco entri.
import {$, $$, coverHtml, esc, figures, fmt, nearKeys, RM, titleHtml, typeLine, use} from "./ui"
import * as Player from "./player"
import {enter, pull} from "./inside"
import {loadMixes, mixesOf, noMixes, rows} from "./mixes"
import {deep, stage, tintOf, vivid} from "./tint"
import {trackWave, wideWave} from "./wave"
import {drag} from "./touch"
import {follow, syncCovers} from "./covers"
import {syncStage} from "./stage"

const wide = matchMedia("(min-width:1280px) and (min-height:501px)")
// Un brano che non è partito si riprova, non ci si entra
export const tap = (track, list, from) => { if (Player.current()?.id === track.id && !Player.broken()) enter(from); else Player.play(track, list) }

// Riscrivere un riquadro toglierebbe il fuoco a chi va avanti da tastiera: torna sullo stesso comando
function redraw(box, html) {
  const on = box.contains(document.activeElement) && document.activeElement
  box.innerHTML = html
  if (!on) return
  const name = ["data-step", "data-toggle", "data-scrub", "data-enter"].find(n => on.hasAttribute(n))
  const same = (name && $(`[${name}="${on.getAttribute(name)}"]`, box)) || $("[data-toggle]", box)
  same?.focus({preventScroll: true})
}

// ---- Barra in basso ----
// C'è appena suona qualcosa. In una serata c'è da subito, col brano che partirebbe: le copertine in alto si scorrono, i comandi
// stanno sempre qui. Si toglie solo se a suonare è la proposta da decidere: ha già foto, onda e play, e se la barra comparisse la
// card si accorcerebbe sotto il dito.
let mini = null
function drawMini(t) {
  mini = $("#mini"); if (!mini || !t) return
  const on = Player.current()?.id === t.id, key = [on, Player.shapeOf(t.id)?.dur, JSON.stringify(t)].join()
  if (mini.key === key) return
  mini.key = key
  handle(mini)
  const tone = stage(tintOf(t), t.who)
  mini.style.setProperty("--c", vivid(tintOf(t))); mini.style.setProperty("--deep", deep(tintOf(t))); mini.style.setProperty("--accent", tone.accent)
  // In cima alla Libreria la pagina prende il colore di chi suona (library.css)
  document.body.style.setProperty("--playing", tone.top)
  redraw(mini, `<div class="line"><i></i></div><button class="go" data-enter aria-label="Apri ${esc(t.title)}"></button>${coverHtml(t)}
    <div class="tx"><p class="tt">${titleHtml(t)}</p><p class="ar">${typeLine(t)}</p></div>
    <button class="play small" data-toggle aria-label="${on ? "Pausa" : "Ascolta"}">${use(on ? "pause" : "play")}</button><div class="band" aria-hidden="true"></div>`)
  bar(mini, t)
}
// L'onda in piccolo, solo sul telefono: dove non c'è posto il riquadro non si vede, è largo zero e resta la linea
function miniWave() {
  const t = Player.shown(), box = mini && t && $(".band", mini); if (!box?.clientWidth) return
  const s = Player.shapeOf(t.id), on = Player.current()?.id === t.id, colors = stage(tintOf(t), t.who), key = [t.id, on, !!s, box.clientWidth, colors.accent].join()
  if (box.key === key) return
  box.key = key
  if (s) wideWave(box, s, colors, {soft: true, ride: on && Player.ride})
  else { box.replaceChildren(); if (s === undefined) Player.loadShape(t).then(miniWave) }
}
// Col dito: in su tira la card del brano (inside.js), di lato passa a quello prima o dopo
const OUT = {duration: 200, easing: "cubic-bezier(.23,1,.32,1)"}
function handle(bar) {
  if (bar.handled) return
  bar.handled = true
  const parts = () => $$(".cover,.tx", bar), put = dx => { for (const el of parts()) { el.style.transform = dx ? `translateX(${dx}px)` : ""; el.style.opacity = dx ? Math.max(0, 1 - Math.abs(dx) / 160) : "" } }
  drag(bar, e => ({id: Player.current()?.id, x: e.touches[0].clientX, y: e.touches[0].clientY}), (it, dx, dy) => {
    if (Math.abs(dx) <= Math.abs(dy)) {
      if (dy < 0 && !Player.current()) Player.toggle()
      const hand = dy < 0 && pull(it.y + dy, bar.getBoundingClientRect().top)
      return hand && {move: t => hand.move(t.clientY), end: cut => hand.end(.6, cut)}
    }
    let at = 0
    return {
      move: t => { at = Player.next() ? t.clientX - it.x : (t.clientX - it.x) / 4; put(at) },
      end(cut) {
        // Se intanto il brano è finito e ne è partito un altro, il gesto non vale più
        const go = !cut && Player.next() && Player.current()?.id === it.id && Math.abs(at) > 56 && (at < 0 ? 1 : -1)
        put(0)
        if (go) Player.step(go)
        if (RM()) return
        const from = go ? {transform: `translateX(${go * 40}px)`, opacity: 0} : {transform: `translateX(${at}px)`, opacity: Math.max(0, 1 - Math.abs(at) / 160)}
        for (const el of parts()) el.animate([from, {transform: "none", opacity: 1}], OUT)
      }
    }
  })
}
// La barretta sottile che avanza col brano, dove non c'è l'onda (miniWave). Un brano senza durata la prende dall'onda, quando arriva
const bar = (root, t) => { const i = $(".line i", root), length = t.dur || Player.shapeOf(t.id)?.dur; if (i && length) Player.ride(i, "translateX(-100%)", "none", length) }
function showMini(root) {
  if (!(mini ||= $("#mini"))) return
  const t = Player.current() || ($("#strip", root) && Player.shown()), deciding = t && $(`.dcard.top[data-card="${t.id}"]`, root)
  const was = mini.hidden
  mini.hidden = !t || !!deciding
  if (was !== mini.hidden) Player.align()
  document.body.classList.toggle("has-mini", !mini.hidden)
  miniWave()
}

// ---- Pannello del Mac ----
// Nelle pagine senza una lista da ascoltare: dove c'è, chi suona sta in testa (stage.js)
function drawPanel() {
  const p = $("#panel"), t = Player.shown()
  if (!p || !wide.matches) return
  if (!t) {
    p.dataset.id = ""; p.style.cssText = ""
    p.innerHTML = `<div class="shot fb"></div><div class="in"><h2 class="h-now">Niente in ascolto</h2><p class="lede">Scegli un brano: qui vedi la copertina, l’onda e cosa ci si mixa.</p></div>`
    return
  }
  const same = p.dataset.id === t.id
  p.dataset.id = t.id
  p.style.setProperty("--c", vivid(tintOf(t))); p.style.setProperty("--deep", deep(tintOf(t)))
  redraw(p, `<div class="shot">${coverHtml(t, "mid")}<button class="go" data-enter aria-label="Entra in ${esc(t.title)}"></button></div>
    <div class="in"><div><h2 class="h-now">${titleHtml(t, true)}</h2><p class="ar">${typeLine(t)}</p></div>
      <p class="dt num figs">${figures(t)}</p>
      <div><div class="track" data-scrub role="slider" tabindex="0" aria-label="Posizione nel brano" aria-valuemin="0" aria-valuemax="${Math.round(t.dur || 0)}" aria-valuenow="0"></div><p class="ends dt num"><span data-now>0:00</span><span data-left></span></p></div>
      <div class="ctl"><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="play" data-toggle aria-label="Ascolta">${use("play")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button></div>
      <div data-panelmix></div></div>`)
  panelWave()
  if (!same && !RM()) for (const el of [$(".shot .cover", p), $(".in", p)]) el.animate([{opacity: .4}, {opacity: 1}], {duration: 200, easing: "ease-out"})
  // Fermo prima di cominciare: manca tutto il brano
  if (!Player.current()) Player.loadShape(t).then(s => {
    if (Player.current() || p.dataset.id !== t.id) return
    $("[data-left]", p).textContent = "−" + fmt(s?.dur || t.dur)
    panelWave()
  })
  const show = list => { const box = $("[data-panelmix]", p); if (box && p.dataset.id === t.id) box.innerHTML = `<h3>Si mixa con</h3>${list.length ? rows(t, list.slice(0, 3)) : `<p class="note">${noMixes(t)}</p>`}` }
  if (mixesOf(t)) show(mixesOf(t)); else loadMixes(t).then(show).catch(() => {})
}

function panelWave() {
  const t = Player.shown(), s = t && Player.shapeOf(t.id), box = wide.matches && $("#panel .track")
  if (s && box) trackWave(box, s, vivid(tintOf(t)), Player.current() ? Player.ride : null)
}

// ---- Righe e pulsanti ----
// Si tocca il DOM solo dove cambia qualcosa
const set = (el, name, value) => { if (el.getAttribute(name) !== value) value === null ? el.removeAttribute(name) : el.setAttribute(name, value) }
function syncRows(root) {
  const t = Player.current()
  for (const r of $$("[aria-current].row", root)) if (r.dataset.id !== t?.id) { r.removeAttribute("aria-current"); r.style.removeProperty("--c"); r.style.removeProperty("--tone"); set($(".go", r), "aria-label", "Ascolta " + ($(".tt", r)?.title || "")) }
  const r = t && $(`#list .row[data-id="${t.id}"]`, root); if (!r || r.hasAttribute("aria-current")) return
  r.setAttribute("aria-current", "true"); r.style.setProperty("--c", vivid(tintOf(t))); r.style.setProperty("--tone", stage(tintOf(t), t.who).top); set($(".go", r), "aria-label", "Apri " + t.title)
}
// Mentre ascolti, le tonalità che reggono il passaggio restano accese: una regola sola nel foglio di stile, nessuna riga toccata
function lightKeys(t) {
  let el = $("#a2n-keys")
  if (!el) { el = document.createElement("style"); el.id = "a2n-keys"; document.head.append(el) }
  const keys = [t?.key, ...nearKeys(t?.key)]
  el.textContent = keys.length > 1 ? `#list[data-filterable] .row:is(${keys.map(k => `[data-key="${k}"]`).join()}) .key{color:var(--lit-ink,var(--ink));background:var(--lit,none)}` : ""
}
export function syncIcons(root = document) {
  const on = Player.isPlaying(), wait = Player.isWaiting(), id = Player.current()?.id
  for (const b of $$("[data-toggle],[data-preview]", root)) {
    const mine = "preview" in b.dataset ? b.dataset.preview === id : true
    set($("use", b), "href", on && mine ? "#pause" : "#play")
    set(b, "aria-label", on && mine ? "Pausa" : b.dataset.label || "Ascolta")
    b.classList.toggle("wait", wait && mine)
  }
  const alone = Player.upcoming(1).length === 0
  for (const b of $$("[data-step]", root)) b.disabled = alone
}
// La proposta in cima al mazzo ha la sua onda: ferma finché non la ascolti, poi va col brano e si può spostare
function syncDeck(root) {
  const card = $(".dcard.top[data-track]", root), box = card && $(".track", card); if (!box) return
  const t = JSON.parse(card.dataset.track), on = Player.current()?.id === t.id, key = t.id + on
  if (box.dataset.for === key) return
  box.dataset.for = key
  if (on) card.style.setProperty("--deep", deep(tintOf(t))); else card.style.removeProperty("--deep")
  box.toggleAttribute("data-scrub", on)
  for (const [name, value] of Object.entries({role: "slider", tabindex: "0", "aria-label": "Posizione nel brano", "aria-valuemin": "0", "aria-valuenow": "0"})) set(box, name, on ? value : null)
  Player.loadShape(t).then(s => { if (box.isConnected && box.dataset.for === key) trackWave(box, s, vivid(tintOf(t)), on ? Player.ride : null) })
}

let settle = 0
addEventListener("resize", () => { clearTimeout(settle); settle = setTimeout(() => { for (const b of $$(".dcard .track")) b.dataset.for = ""; syncDeck(document); miniWave(); Player.align() }, 150) })

// Dopo ogni aggiornamento della pagina
export function syncPage(root, list) {
  if (!Player.current()) {
    const before = Player.shown()?.id
    Player.offer(list[0], list)
    if (before !== Player.shown()?.id || !$("#panel")?.firstChild) { drawPanel(); drawMini(Player.shown()) }
  }
  // Condivisione, set e dati possono cambiare mentre il lettore passa da una pagina all'altra
  const cur = Player.current(), row = cur && $(`[data-id="${cur.id}"][data-track],[data-card="${cur.id}"][data-track]`, root)
  if (row) Player.refresh(JSON.parse(row.dataset.track))
  // Solo la scaletta: nelle altre liste una ricerca o un filtro non cambiano chi viene dopo
  if (wide.matches && $("#stage + .strip", root)) Player.requeue(list)
  // Uscendo dalle liste il pannello ricompare: mentre era nascosto la sua onda non si poteva disegnare
  if (wide.matches && !$("#stage", root) && !$("#panel .track")?.firstChild) panelWave()
  syncCovers(root); syncRows(root); syncDeck(root); syncStage(root); syncIcons(); showMini(root)
  Player.tick()
}

Player.listen(what => {
  const t = Player.current(), root = document
  if (what === "track") { drawMini(t); drawPanel(); follow(true); syncRows(root); syncDeck(root); lightKeys(t); showMini(root) }
  if (what === "shape") { panelWave(); miniWave() }
  if (what === "data" || (what === "shape" && !t.dur)) { drawMini(t); drawPanel(); syncRows(root); showMini(root) }
  if (what !== "tick") syncIcons()
})
wide.addEventListener("change", () => { drawPanel(); syncIcons(); Player.tick() })

document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-enter]"); if (!b) return
  if (!Player.current()) Player.toggle()
  enter(b.parentElement.querySelector(".cover"))
})
