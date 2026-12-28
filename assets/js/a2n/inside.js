// Dentro il brano: uno strato sopra la pagina, che resta dov'era.
//
// Sul telefono è una card (card.js). Qui c'è l'altra forma, dove c'è più larghezza che altezza (Mac, iPad, telefono in orizzontale):
// la copertina lascia il suo posto nella lista e cresce, con sotto l'onda da vicino; uscendo torna dove sta ora quel brano.
//
// Si muove solo con transform e opacity e parte sempre da ciò che si vede in quel momento: si può cambiare idea a metà.
import {$, $$, coverHtml, coverUrl, esc, figures, fmt, nearKeys, RM, roomy, still, titleHtml, typeLine, use} from "./ui"
import * as Player from "./player"
import {nearWave, trackWave} from "./wave"
import {deep, tintOf, vivid} from "./tint"
import {loadMixes, mixesOf, noMixes, rows, thenHtml, warmRehearsal} from "./mixes"
import {card, recede} from "./card"

const SHEET = "cubic-bezier(.32,.72,0,1)", OUT = "cubic-bezier(.23,1,.32,1)", DIM = .5
let open = null // lo strato aperto (quelli che stanno uscendo finiscono da soli)

const SKELETON = `<div class="sheet-bg"></div>
  <header class="over"><button class="round" data-leave aria-label="Chiudi">${use("down")}</button><button class="round" data-npmenu aria-haspopup="menu" aria-expanded="false">${use("more")}</button></header>
  <div class="scroller">
    <div class="art"><div class="photo"></div><i class="melt"></i><div class="close"></div><i class="gone"></i><i class="here"></i></div>
    <div class="body">
      <div class="who"></div>
      <div class="ends"><p class="fin num" data-count></p><p class="dt num figs"></p></div>
      <div><div class="track" data-scrub data-whole role="slider" tabindex="0" aria-label="Posizione nel brano" aria-valuemin="0" aria-valuenow="0"></div><p class="ends dt num"><span data-now>0:00</span><span data-left></span></p></div>
      <div class="ctl"><button class="act" data-npset aria-pressed="false">${use("pin", "o")}${use("pin-on", "f")}<span>In set</span></button><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="play" data-toggle aria-label="Pausa">${use("pause")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button><button class="act" data-npcrate aria-haspopup="menu" aria-expanded="false">${use("crate")}<span>Serata</span></button></div>
      <div class="then"></div>
      <dl class="trio"></dl>
      <div class="more"></div>
      <div class="about"></div>
    </div>
  </div>`

// ---- Dove sta la copertina di chi suona, adesso ----
// Un posto vale solo se si vede: non sotto le barre, non fuori dallo scorrimento
function visible(el) {
  if (!el?.isConnected) return null
  const r = el.getBoundingClientRect()
  if (!r.width) return null
  if (el.closest("#mini,#panel,#dock")) return r
  const floor = Math.min(innerHeight, ...$$("#mini:not([hidden]),.tabs").map(x => x.getBoundingClientRect()).filter(x => x.height).map(x => x.top))
  return r.top > -r.height * .4 && r.bottom < floor + r.height * .4 ? r : null
}
const spot = () => ["#panel .shot .cover", "#stage .shot .cover", "#strip .slat.on .cover", "#list .row[aria-current] > .cover", "#mini:not([hidden]) .cover"].map(s => $(s)).find(visible)

// `pulled`: la card la sta tirando su un dito dalla barra in basso. `calm`: senza movimento, perché il telefono è stato girato
export function enter(from, {pulled, calm} = {}) {
  if (open || !Player.current()) return
  const dim = document.createElement("i"), el = document.createElement("div"), page = [$("[data-phx-main]"), $("#player-root")].filter(Boolean)
  dim.className = "np-dim"; el.className = "np"; el.id = "np"
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "In ascolto")
  document.body.append(dim, el)
  const shut = () => page.forEach(p => { p.inert = true })
  const leave = (instant, speed = 0) => {
    if (open?.el !== el) return
    const layer = open; open = null
    page.forEach(p => { p.inert = false })
    el.classList.add("leaving"); el.id = ""
    const done = () => { layer.clear(); el.remove(); dim.remove(); if (!open) recede(null) }
    // Il fuoco torna alla riga di chi suona; se è di un'altra pagina, al comando che riapre il brano
    const back = $("#list .row[aria-current] .go") || $("#mini:not([hidden]) .go") || $("#panel .shot .go")
    back?.focus({preventScroll: true, focusVisible: false})
    if (instant || RM()) done(); else layer.out(speed, done)
  }
  const frame = {el, dim, shut, leave, pulled, calm}
  open = {...(roomy.matches ? room(frame, from) : card(frame)), el, leave}
  // Girando il telefono con una finestra aperta sopra, il fuoco resta alla finestra
  if (!$(".modal,.sheet,dialog[open]")) $("[data-leave]", el).focus({preventScroll: true, focusVisible: false})
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1200))
  idle(() => warmRehearsal().catch(() => {}))
}

function room({el, dim, shut, calm}, from) {
  el.innerHTML = SKELETON
  const q = s => $(s, el), scroller = q(".scroller"), layer = {tiles: null, id: null}

  // ---- Contenuto ----
  function fill(only) {
    const t = Player.current(), changed = layer.id && layer.id !== t.id
    layer.id = t.id
    if (only !== "data") picture(t, changed)
    el.style.setProperty("--c", vivid(tintOf(t))); el.style.setProperty("--deep", deep(tintOf(t)))
    q(".who").innerHTML = `<h2 class="h-now">${titleHtml(t, true)}</h2><p class="ar">${typeLine(t)}</p>`
    if (changed && !RM()) q(".who").animate([{opacity: .3}, {opacity: 1}], {duration: 200, easing: OUT})
    q(".figs").innerHTML = figures(t)
    const set = q("[data-npset]")
    set.style.visibility = t.scope === "shared" ? "" : "hidden"
    set.classList.toggle("on", !!t.inSet); set.setAttribute("aria-pressed", String(!!t.inSet))
    q("[data-npmenu]").setAttribute("aria-label", `Altre azioni su ${t.title}`)
    // Chi ha scelto un brano da tastiera in "Si mixa con" non perde il posto: quella riga non c'è più, il play sì
    const at = document.activeElement, moved = q(".then").contains(at) || q(".more").contains(at)
    then(t); trio(t); mixes(t); about(t); Player.tick()
    if (moved && !at.isConnected) q(".ctl [data-toggle]").focus({preventScroll: true})
    // Un brano scelto dalle card in fondo: si torna in cima, a vedere cos'è partito
    if (changed && scroller.scrollTop) scroller.scrollTo({top: 0, behavior: RM() ? "instant" : "smooth"})
    // Il colore di un brano vecchio può arrivare dopo: l'onda si ridisegna solo se è cambiato
    if (only !== "data" || layer.accent !== vivid(tintOf(t))) wave()
  }
  // Prima la miniatura, che la lista ha già scaricato: la foto c'è dal primo istante e si affina da sola
  function picture(t, changed) {
    const old = changed && !RM() && q(".photo > *")
    q(".photo").replaceChildren(still(t))
    if (old) { q(".photo").append(old); old.animate([{opacity: 1}, {opacity: 0}], {duration: 200, easing: OUT, fill: "forwards"}).finished.then(() => old.remove(), () => {}) }
    sharpen(t)
  }
  // Poi quella da 600 e, a card ferma per non far scattare il movimento, quella da 1200: sullo schermo è larga così
  async function sharpen(t) {
    for (const n of [Player.previous(), Player.next()]) if (n && coverUrl(n)) new Image().src = coverUrl(n)
    for (const src of [t.cover, t.art]) {
      if (!src || $$(".photo img", el).some(i => i.getAttribute("src") === src)) continue
      const img = new Image(); img.src = src; img.alt = ""
      try { await img.decode() } catch (_) { continue }
      if (src === t.art) await layer.landed
      if (layer.id !== t.id || !q(".photo .cover")) return
      q(".photo .cover").append(img)
    }
  }
  function then(t) {
    const n = Player.next(), box = q(".then")
    box.hidden = !n; if (!n) return
    box.innerHTML = thenHtml(t, n)
  }
  // I tre numeri che servono per mixarlo, e sotto con cosa va d'accordo
  function trio(t) {
    const near = nearKeys(t.key), s = Player.shapeOf(t.id), drop = s?.drops[0]
    const tile = (name, value, more) => `<div><dt>${name}</dt><dd>${value ? esc(value) : "–"}${more ? `<small>${esc(more)}</small>` : ""}</dd></div>`
    q(".trio").innerHTML = tile("BPM", t.bpm, t.bpm && `da ${Math.ceil(t.bpm * .94)} a ${Math.floor(t.bpm * 1.06)}`) + tile("Tonalità", t.key, near.join(" ")) + tile("Durata", (t.dur || s?.dur) && fmt(t.dur || s.dur), drop && `drop a ${fmt(drop.at)}`)
  }
  function mixes(t) {
    const show = list => {
      if (layer.id !== t.id) return
      const n = Player.next(), some = list.filter(x => x.id !== n?.id).slice(0, 4)
      q(".more").innerHTML = `<h3>Si mixa con</h3>${some.length ? rows(t, some, true) : `<p class="note">${noMixes(t, list.length)}</p>`}`
    }
    if (mixesOf(t)) show(mixesOf(t)); else { q(".more").innerHTML = `<h3>Si mixa con</h3><p class="note">Cerco in libreria…</p>`; loadMixes(t).then(show).catch(() => { if (layer.id === t.id) q(".more .note").textContent = "Non riesco a cercarli: riprova quando torni in linea." }) }
  }
  function about(t) {
    q(".about").innerHTML = `<h3>Il brano</h3>${window.A2N_PAGE?.facts(t) || ""}<div class="duo"><a class="ghost" href="/download/${t.id}">${use("dl")}Scarica</a><button class="ghost" data-npedit>${use("edit")}Modifica</button></div>`
  }
  function wave() {
    const t = Player.current(), s = Player.shapeOf(t.id), box = q(".close"), accent = layer.accent = vivid(tintOf(t))
    layer.tiles?.clear(); layer.tiles = null
    Player.loadShape(t)
    trackWave(q(".track"), s, accent, Player.ride)
    trio(t)
    const near = s?.near
    q(".art").classList.toggle("plain", !near)
    if (near) layer.tiles = nearWave(box, s, {bars: box.clientWidth > 560 ? 8 : 6, accent, ride: Player.ride, now: Player.position})
    else box.replaceChildren()
    Player.tick()
  }

  // ---- Entrare ----
  const photo = () => q(".photo"), texts = () => [q(".body"), q(".over")], waves = () => [q(".melt"), q(".close"), q(".gone"), q(".art .here")]
  // Dove sta la foto a riposo, misurata senza le animazioni in corso
  const home = () => { const f = photo(), o = q(".art").getBoundingClientRect(); return {left: o.left + f.offsetLeft, top: o.top + f.offsetTop, width: f.offsetWidth} }
  const toward = (r, h = home()) => {
    // La striscia aperta è quadrata; una copertina tagliata (il pannello basso) si copre centrando la foto
    const side = Math.max(r.width, r.height)
    return `translate(${r.left - (side - r.width) / 2 - h.left}px,${r.top - (side - r.height) / 2 - h.top}px) scale(${side / h.width})`
  }
  const fade = (e, into, ms, delay = 0) => e?.animate(into ? [{opacity: 0, offset: 0}] : [{opacity: 0, offset: 1}], {duration: ms, delay, easing: OUT, fill: into ? "backwards" : "forwards"})
  const hide = e => { if (e) e.style.visibility = "hidden"; return () => { if (e) e.style.visibility = "" } }
  layer.landed = new Promise(ok => { layer.land = ok })
  fill()
  shut()
  dim.style.opacity = DIM
  if (!RM() && !calm) {
    const place = visible(from) ? from : spot(), r = visible(place)
    if (r) {
      const back = hide(place); el.classList.add("fly")
      const land = () => { el.classList.remove("fly"); back(); layer.land() }
      photo().animate([{transform: toward(r)}, {transform: "none"}], {duration: 320, easing: SHEET}).finished.then(land, land)
    } else layer.land()
    dim.animate([{opacity: 0, offset: 0}], {duration: 200, easing: OUT})
    fade(q(".sheet-bg"), 1, 200); texts().forEach(e => fade(e, 1, 200, 140)); waves().forEach(e => fade(e, 1, 200, 220))
  } else layer.land()

  return {
    fill, shape: wave, fit: fill, tick: () => layer.tiles?.keep(), clear: () => layer.tiles?.clear(),
    out(speed, done) {
      el.classList.add("fly")
      const to = spot(), f = photo(), now = f.getBoundingClientRect(), r = visible(to), show = hide(to), start = toward(now)
      f.getAnimations().forEach(a => a.cancel())
      dim.animate([{opacity: dim.style.opacity}, {opacity: 0}], {duration: 200, fill: "forwards"})
      waves().forEach(e => fade(e, 0, 80)); texts().forEach(e => fade(e, 0, 120)); fade(q(".sheet-bg"), 0, 200, 40)
      f.animate([{transform: start}, r ? {transform: toward(r)} : {transform: start, opacity: 0}], {duration: 320, easing: SHEET, fill: "forwards"}).finished.then(() => { show(); done() }, () => { show(); done() })
    }
  }
}

// Dalla barra in basso si tira su la card col dito (now.js): nasce dal bordo della barra. Ritorna la mano che la muove
export function pull(at, top) {
  if (roomy.matches || open) return null
  enter(null, {pulled: true})
  const hand = open?.hand
  if (hand) { hand.take(at); hand.off = top - $("#np").offsetTop - at }
  return hand
}

Player.listen(what => {
  if (!open) return
  if (what === "track" || what === "data") open.fill(what)
  if (what === "shape") open.shape()
  if (what === "tick") open.tick?.()
})
let settle = 0
addEventListener("resize", () => { clearTimeout(settle); settle = setTimeout(() => open?.fit(), 150) })
// Girato il telefono cambia la forma: si riapre nell'altra, sullo stesso brano
roomy.addEventListener("change", () => { if (open) { open.leave(true); enter(null, {calm: true}) } })

document.addEventListener("click", e => { if (e.target.closest?.("[data-leave]")) open?.leave() })
document.addEventListener("keydown", e => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".menu,.sheet,.modal,dialog[open]")) return
  if (e.key === "Escape" && open) return open.leave()
  if (/^f$/i.test(e.key) && !e.repeat && Player.current() && !e.target.closest("input,textarea,select,[contenteditable]")) { e.preventDefault(); open ? open.leave() : enter(spot()) }
})
