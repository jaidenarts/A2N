// Il brano in ascolto fuori dal lettore: la barra in basso, il pannello a fianco della lista (Mac), la riga, la fila delle
// copertine della serata. Una regola sola: primo tocco ascolti, secondo tocco entri.
import {$, $$, coverHtml, coverUrl, esc, figures, fmt, nearKeys, RM, titleHtml, typeLine, use} from "./ui"
import * as Player from "./player"
import {enter, pull} from "./inside"
import {loadMixes, mixesOf, noMixes, rows} from "./mixes"
import {deep, tintOf, vivid} from "./tint"
import {countdown, trackWave} from "./wave"
import {drag} from "./touch"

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
// C'è quando la copertina di chi suona non si vede: appena la fila della serata torna in vista, si toglie. Lo stesso per la
// proposta da decidere: ha già foto, onda e play, e se la barra comparisse la card si accorcerebbe sotto il dito.
let stripSeen = false, mini = null
function drawMini(t) {
  mini = $("#mini"); if (!mini || !t) return
  handle(mini)
  mini.style.setProperty("--c", vivid(tintOf(t))); mini.style.setProperty("--deep", deep(tintOf(t)))
  redraw(mini, `<div class="line"><i></i></div><button class="go" data-enter aria-label="Apri ${esc(t.title)}"></button>${coverHtml(t)}
    <div class="tx"><p class="tt">${titleHtml(t)}</p><p class="ar num" data-count></p></div>
    <button class="play small" data-toggle aria-label="Pausa">${use("pause")}</button>`)
  bar(mini, t)
}
// Col dito: in su tira la card del brano (inside.js), di lato passa a quello prima o dopo
const OUT = {duration: 200, easing: "cubic-bezier(.23,1,.32,1)"}
function handle(bar) {
  if (bar.handled) return
  bar.handled = true
  const parts = () => $$(".cover,.tx", bar), put = dx => { for (const el of parts()) { el.style.transform = dx ? `translateX(${dx}px)` : ""; el.style.opacity = dx ? Math.max(0, 1 - Math.abs(dx) / 160) : "" } }
  drag(bar, e => ({id: Player.current()?.id, x: e.touches[0].clientX, y: e.touches[0].clientY}), (it, dx, dy) => {
    if (Math.abs(dx) <= Math.abs(dy)) {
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
// La barretta sottile che avanza col brano. Un brano senza durata la prende dall'onda, quando arriva
const bar = (root, t) => { const i = $(".line i", root), length = t.dur || Player.shapeOf(t.id)?.dur; if (i && length) Player.ride(i, "translateX(-100%)", "none", length) }
function showMini(root) {
  if (!mini) return
  const t = Player.current(), here = t && ((stripSeen && $(".slat.on", root)) || $(`.dcard.top[data-card="${t.id}"]`, root))
  const was = mini.hidden
  mini.hidden = !t || !!here
  if (was !== mini.hidden) Player.align()
  document.body.classList.toggle("has-mini", !mini.hidden)
}

// ---- Pannello del Mac ----
function drawPanel() {
  const p = $("#panel"), t = Player.shown()
  if (!p || !wide.matches) return
  if (!t) {
    p.dataset.id = ""; p.style.cssText = ""
    p.innerHTML = `<div class="shot fb"></div><div class="in"><h2 class="h-now">Niente in ascolto</h2><p class="lede">Scegli un brano: qui vedi la copertina, quanto manca al drop e cosa ci si mixa.</p></div>`
    return
  }
  const same = p.dataset.id === t.id
  p.dataset.id = t.id
  p.style.setProperty("--c", vivid(tintOf(t))); p.style.setProperty("--deep", deep(tintOf(t)))
  redraw(p, `<div class="shot">${coverHtml(t, "mid")}<button class="go" data-enter aria-label="Entra in ${esc(t.title)}"></button></div>
    <div class="in"><div><h2 class="h-now">${titleHtml(t, true)}</h2><p class="ar">${typeLine(t)}</p></div>
      <div class="ends"><p class="fin num" data-count></p><p class="dt num">${figures(t)}</p></div>
      <div><div class="track" data-scrub data-whole role="slider" tabindex="0" aria-label="Posizione nel brano" aria-valuemin="0" aria-valuemax="${Math.round(t.dur || 0)}" aria-valuenow="0"></div><p class="ends dt num"><span data-now>0:00</span><span data-left></span></p></div>
      <div class="ctl"><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="play" data-toggle aria-label="Ascolta">${use("play")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button></div>
      <div data-panelmix></div></div>`)
  panelWave()
  if (!same && !RM()) for (const el of [$(".shot .cover", p), $(".in", p)]) el.animate([{opacity: .4}, {opacity: 1}], {duration: 200, easing: "ease-out"})
  // Fermo prima di cominciare: il conto parte dall'inizio del brano
  if (!Player.current()) Player.loadShape(t).then(s => {
    if (Player.current() || p.dataset.id !== t.id) return
    const [say, much] = countdown(s, 0, t.dur)
    $("[data-count]", p).innerHTML = `${say}<b>${much}</b>`; $("[data-left]", p).textContent = "−" + fmt(s?.dur || t.dur)
    panelWave()
  })
  const show = list => { const box = $("[data-panelmix]", p); if (box && p.dataset.id === t.id) box.innerHTML = `<h3>Si mixa con</h3>${list.length ? rows(t, list.slice(0, 3)) : `<p class="note">${noMixes(t)}</p>`}` }
  if (mixesOf(t)) show(mixesOf(t)); else loadMixes(t).then(show).catch(() => {})
}

function panelWave() {
  const t = Player.shown(), s = t && Player.shapeOf(t.id), box = wide.matches && $("#panel .track")
  if (s && box) trackWave(box, s, vivid(tintOf(t)), Player.current() ? Player.ride : null)
}

// ---- Fila della serata ----
// Quella che suona si apre intera, le altre restano a fianco. Fino a 16: con più brani la finestra segue chi suona.
const slat = t => `<i class="slat" data-slat="${t.id}">${coverHtml(t)}</i>`
function syncStrip(root) {
  const strip = $("#strip", root); if (!strip || strip.classList.contains("picked")) return
  const tracks = $$("#list .row[data-track]", root), ids = tracks.map(r => r.dataset.id), at = ids.indexOf(Player.current()?.id)
  const from = Math.max(0, Math.min(ids.length - 16, at - 7)), want = ids.slice(from, from + 16), box = $(".slats", strip)
  if (!box) return
  if ($$(".slat", box).map(s => s.dataset.slat).join() !== want.join()) box.innerHTML = tracks.slice(from, from + 16).map(r => slat(JSON.parse(r.dataset.track))).join("")
  for (const s of box.children) {
    const on = s.dataset.slat === Player.current()?.id
    s.classList.toggle("on", on)
    if (on) sharpen(s)
  }
  box.classList.toggle("open", at >= 0)
}
// Le strisce partono con la miniatura, già scaricata per le righe; quando il telefono è libero arriva quella nitida
function sharpen(s) {
  const img = $("img", s), hd = s.dataset.hd || coverUrl(rowTrack(s.dataset.slat))
  if (!img || !hd || img.dataset.hd) return
  img.dataset.hd = "1"
  const sharp = new Image(); sharp.src = hd
  sharp.decode().then(() => { if (img.isConnected) img.src = hd }).catch(() => {})
}
const rowTrack = id => { try { return JSON.parse($(`.row[data-id="${id}"]`).dataset.track) } catch (_) { return null } }
let watched = null
const seen = new IntersectionObserver(all => { stripSeen = all.at(-1).isIntersecting; showMini(document) }, {rootMargin: "-64px 0px 0px"})
function watchStrip(root) {
  const strip = $("#strip", root)
  if (strip === watched) return
  seen.disconnect(); watched = strip; stripSeen = false
  if (strip) seen.observe(strip)
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1500)), slow = navigator.connection?.saveData || /2g|3g/.test(navigator.connection?.effectiveType || "")
  if (strip && !slow) setTimeout(() => idle(() => { if (strip.isConnected && strip.clientWidth) $$(".slat", strip).forEach(sharpen) }), 900)
}

// ---- Righe e pulsanti ----
// Si tocca il DOM solo dove cambia qualcosa
const set = (el, name, value) => { if (el.getAttribute(name) !== value) value === null ? el.removeAttribute(name) : el.setAttribute(name, value) }
function syncRows(root) {
  const t = Player.current()
  for (const r of $$("[aria-current].row", root)) if (r.dataset.id !== t?.id) { r.removeAttribute("aria-current"); r.style.removeProperty("--c"); set($(".go", r), "aria-label", "Ascolta " + ($(".tt", r)?.title || "")) }
  const r = t && $(`#list .row[data-id="${t.id}"]`, root); if (!r || r.hasAttribute("aria-current")) return
  r.setAttribute("aria-current", "true"); r.style.setProperty("--c", vivid(tintOf(t))); set($(".go", r), "aria-label", "Apri " + t.title)
}
// Mentre ascolti, le tonalità che reggono il passaggio restano accese: una regola sola nel foglio di stile, nessuna riga toccata
function lightKeys(t) {
  let el = $("#a2n-keys")
  if (!el) { el = document.createElement("style"); el.id = "a2n-keys"; document.head.append(el) }
  const keys = [t?.key, ...nearKeys(t?.key)]
  el.textContent = keys.length > 1 ? `#list[data-filterable] .row:is(${keys.map(k => `[data-key="${k}"]`).join()}) .key{color:var(--ink)}` : ""
}
export function syncIcons(root = document) {
  const on = Player.isPlaying(), wait = Player.isWaiting(), id = Player.current()?.id
  for (const b of $$("[data-toggle],[data-playall],[data-preview]", root)) {
    const mine = "preview" in b.dataset ? b.dataset.preview === id : "playall" in b.dataset ? !!(id && $(`#list .row[data-id="${id}"]`)) : true
    set($("use", b), "href", on && mine ? "#pause" : "#play")
    set(b, "aria-label", on && mine ? "Pausa" : b.dataset.label || "Ascolta")
    b.classList.toggle("wait", wait && mine)
  }
  const alone = Player.upcoming(1).length === 0
  for (const b of $$("[data-step]", root)) b.disabled = alone
}
function live(root) {
  const el = $("#live", root), t = Player.current(); if (!el) return
  // Con una foto scelta la fila non dice chi suona: lo dice la barra in basso, e qui resta il giorno
  const i = t && !$("#strip.picked", root) ? $$("#list .row[data-track]", root).findIndex(r => r.dataset.id === t.id) : -1
  el.hidden = i < 0; el.parentElement.classList.toggle("is-live", i >= 0)
  if (i < 0) return
  el.style.setProperty("--c", vivid(tintOf(t)))
  const html = `<b>${i + 1}. ${titleHtml(t).replace(/<i>.*<\/i>/, "").trim()}</b><span data-count></span>`
  if (el._html !== html) { el._html = html; el.innerHTML = html }
}

// La proposta in cima al mazzo ha la sua onda: ferma finché non la ascolti, poi va col brano e si può spostare
function syncDeck(root) {
  const card = $(".dcard.top[data-track]", root), box = card && $(".track", card); if (!box) return
  const t = JSON.parse(card.dataset.track), on = Player.current()?.id === t.id, key = t.id + on
  if (box.dataset.for === key) return
  box.dataset.for = key
  if (on) card.style.setProperty("--deep", deep(tintOf(t))); else card.style.removeProperty("--deep")
  box.toggleAttribute("data-scrub", on); box.toggleAttribute("data-whole", on)
  for (const [name, value] of Object.entries({role: "slider", tabindex: "0", "aria-label": "Posizione nel brano", "aria-valuemin": "0", "aria-valuenow": "0"})) set(box, name, on ? value : null)
  Player.loadShape(t).then(s => { if (box.isConnected && box.dataset.for === key) trackWave(box, s, vivid(tintOf(t)), on ? Player.ride : null) })
}

let settle = 0
addEventListener("resize", () => { clearTimeout(settle); settle = setTimeout(() => { for (const b of $$(".dcard .track")) b.dataset.for = ""; syncDeck(document); Player.align() }, 150) })

// Dopo ogni aggiornamento della pagina
export function syncPage(root, list) {
  if (!Player.current()) {
    const before = Player.shown()?.id
    Player.offer(list[0], list)
    if (before !== Player.shown()?.id || !$("#panel")?.firstChild) drawPanel()
  }
  // Condivisione, set e dati possono cambiare mentre il lettore passa da una pagina all'altra
  const cur = Player.current(), row = cur && $(`[data-id="${cur.id}"][data-track],[data-card="${cur.id}"][data-track]`, root)
  if (row) Player.refresh(JSON.parse(row.dataset.track))
  watchStrip(root); syncStrip(root); syncRows(root); syncDeck(root); live(root); syncIcons(); showMini(root)
  Player.tick()
}

Player.listen(what => {
  const t = Player.current(), root = document
  if (what === "track") { drawMini(t); drawPanel(); syncStrip(root); syncRows(root); syncDeck(root); live(root); lightKeys(t); showMini(root) }
  if (what === "shape") panelWave()
  if (what === "data" || (what === "shape" && !t.dur)) { drawMini(t); drawPanel(); syncRows(root); live(root); showMini(root) }
  if (what !== "tick") syncIcons()
})
wide.addEventListener("change", () => { drawPanel(); syncIcons(); Player.tick() })

document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-enter]"); if (!b) return
  if (!Player.current()) Player.toggle()
  enter(b.parentElement.querySelector(".cover"))
})
