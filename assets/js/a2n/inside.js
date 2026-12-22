// Dentro il brano. La copertina lascia il suo posto nella lista, cresce fino in alto e l'onda le si ritaglia dentro;
// uscendo torna dove sta ora quel brano. È uno strato sopra la pagina, che resta dov'era. Si muove solo con transform e
// opacity e parte sempre da ciò che si vede in quel momento: si può cambiare idea a metà, col tocco o col dito.
import {$, $$, coverHtml, esc, figures, isPhone, passage, RM, titleHtml, typeLine, use} from "./ui"
import * as Player from "./player"
import {cutWave, trackWave} from "./wave"
import {deep, tintOf, veil, vivid} from "./tint"
import {loadMixes, mixesOf, noMixes, openAfter, rows, warmRehearsal} from "./mixes"

const SHEET = "cubic-bezier(.32,.72,0,1)", OUT = "cubic-bezier(.23,1,.32,1)", DIM = .5
let open = null // lo strato aperto (quelli che stanno uscendo finiscono da soli)
export const isOpen = () => !!open

const SKELETON = `<div class="sheet-bg"></div>
  <div class="scroller">
    <div class="art"><div class="photo"></div><div class="cut"></div><i class="gone"></i><i class="here"></i></div>
    <div class="ends over"><button class="round" data-leave aria-label="Chiudi">${use("down")}</button><button class="round" data-npmenu aria-haspopup="menu" aria-expanded="false">${use("more")}</button></div>
    <div class="body">
      <div class="who"></div>
      <div class="ends"><p class="fin num" data-count></p><p class="dt num figs"></p></div>
      <div><div class="track" data-scrub data-whole role="slider" tabindex="0" aria-label="Posizione nel brano" aria-valuemin="0" aria-valuenow="0"></div><p class="ends dt num"><span data-now>0:00</span><span data-left></span></p></div>
      <div class="ctl"><button class="act" data-npset aria-pressed="false">${use("pin", "o")}${use("pin-on", "f")}<span>In set</span></button><button class="ib" data-step="-1" aria-label="Precedente">${use("prev")}</button><button class="play" data-toggle aria-label="Pausa">${use("pause")}</button><button class="ib" data-step="1" aria-label="Successivo">${use("next")}</button><button class="act" data-npcrate aria-haspopup="menu" aria-expanded="false">${use("crate")}<span>Serata</span></button></div>
      <div class="then"></div>
      <div class="more"></div>
    </div>
  </div>`

// ---- Dove sta la copertina di chi suona, adesso ----
// Un posto vale solo se si vede: non sotto le barre, non fuori dallo scorrimento
function visible(el) {
  if (!el?.isConnected) return null
  const r = el.getBoundingClientRect()
  if (!r.width) return null
  if (el.closest("#mini,#panel")) return r
  const floor = Math.min(innerHeight, ...$$("#mini:not([hidden]),.tabs").map(x => x.getBoundingClientRect()).filter(x => x.height).map(x => x.top))
  return r.top > -r.height * .4 && r.bottom < floor + r.height * .4 ? r : null
}
const spot = () => ["#panel .shot .cover", "#strip .slat.on .cover", "#list .row[aria-current] > .cover", "#mini:not([hidden]) .cover"].map(s => $(s)).find(visible)

export function enter(from) {
  if (open || !Player.current()) return
  const dim = document.createElement("i"), el = document.createElement("div"), page = [$("[data-phx-main]"), $("#player-root")].filter(Boolean)
  dim.className = "np-dim"; el.className = "np"; el.id = "np"; el.innerHTML = SKELETON
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "In ascolto")
  document.body.append(dim, el)
  const q = s => $(s, el), layer = open = {fill, wave, leave, tiles: null, id: null}
  page.forEach(p => { p.inert = true })

  // ---- Contenuto ----
  function fill(only) {
    const t = Player.current(), changed = layer.id && layer.id !== t.id
    layer.id = t.id
    if (only !== "data") picture(t, changed)
    q(".who").innerHTML = `<h2 class="h-now">${titleHtml(t, true)}</h2><p class="ar">${typeLine(t)}</p>`
    if (changed && !RM()) q(".who").animate([{opacity: .3}, {opacity: 1}], {duration: 200, easing: OUT})
    q(".figs").innerHTML = figures(t)
    const set = q("[data-npset]")
    set.style.visibility = t.scope === "shared" ? "" : "hidden"
    set.classList.toggle("on", !!t.inSet); set.setAttribute("aria-pressed", String(!!t.inSet))
    q("[data-npmenu]").setAttribute("aria-label", `Altre azioni su ${t.title}`)
    // Chi ha scelto un brano da tastiera in "Si mixa con" non perde il posto: quella riga non c'è più, il play sì
    const at = document.activeElement, moved = q(".then").contains(at) || q(".more").contains(at)
    then(t); mixes(t); Player.tick()
    if (moved && !at.isConnected) q("[data-toggle]").focus({preventScroll: true})
    // Per ultima: lo spazio della foto dipende da quanto sono alti i testi
    if (only !== "data") wave()
  }
  function picture(t, changed) {
    el.style.setProperty("--c", vivid(tintOf(t))); el.style.setProperty("--deep", deep(tintOf(t)))
    const old = changed && !RM() && q(".photo > *")
    q(".photo").innerHTML = `${coverHtml(t, "mid")}`
    if (old) { q(".photo").append(old); old.animate([{opacity: 1}, {opacity: 0}], {duration: 200, easing: OUT, fill: "forwards"}).finished.then(() => old.remove(), () => {}) }
    sharpen(t)
  }
  // Sul telefono la foto è larga tutto lo schermo: quella da 1200 arriva quando è già a posto, senza far scattare il volo
  function sharpen(t) {
    if (!t.art) return
    const big = new Image(); big.src = t.art; big.alt = ""
    Promise.all([big.decode(), layer.landed]).then(() => { if (layer.id === t.id && q(".photo .cover")) q(".photo .cover").append(big) }).catch(() => {})
  }
  function then(t) {
    const n = Player.next(), box = q(".then")
    if (!n) { box.innerHTML = `<button class="ghost" data-after>${use("mix")}Cosa si mixa</button>`; return }
    const {level, key, bpm} = passage(t, n), text = [key, bpm].filter(Boolean).join(" · ") || ["Si mixa", n.bpm && `${n.bpm} BPM`, n.key].filter(Boolean).join(" · ")
    box.innerHTML = `<button class="go" data-after aria-label="Cosa viene dopo: ${esc(n.title)}"></button>${coverHtml(n)}
      <div class="tx"><p class="tt"><span>Poi</span> ${titleHtml(n)}</p><p class="dt num ${level}">${esc(text)}</p></div><button class="ghost" data-trymix="${n.id}" aria-label="Prova il passaggio verso ${esc(n.title)}">${use("mix")}Prova</button>`
  }
  function mixes(t) {
    if (isPhone()) return
    const show = list => {
      if (layer.id !== t.id) return
      const n = Player.next(), some = list.filter(x => x.id !== n?.id).slice(0, 4)
      q(".more").innerHTML = `<h3>Si mixa con</h3>${some.length ? rows(t, some, true) : `<p class="note">${noMixes(t, list.length)}</p>`}`
    }
    if (mixesOf(t)) show(mixesOf(t)); else { q(".more").innerHTML = ""; loadMixes(t).then(show).catch(() => {}) }
  }
  function wave() {
    const t = Player.current(), s = Player.shapeOf(t.id), art = q(".art"), cut = q(".cut")
    layer.tiles?.clear(); layer.tiles = null
    Player.loadShape(t)
    trackWave(q(".track"), s, vivid(tintOf(t)), Player.ride)
    art.classList.toggle("plain", !s?.near)
    if (s?.near) layer.tiles = cutWave(cut, s, {
      photo: art.clientHeight * .77 - cut.offsetTop, bars: art.clientWidth > 560 ? 8 : 6,
      deep: deep(tintOf(t)), accent: vivid(tintOf(t)), veil: veil(tintOf(t)), ride: Player.ride, now: Player.position})
    else cut.replaceChildren()
    Player.tick()
  }

  // ---- Entrare ----
  const photo = () => q(".photo"), texts = () => [q(".body"), q(".over")], waves = () => [q(".cut"), q(".gone"), q(".here")]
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
  dim.style.opacity = DIM
  if (!RM()) {
    const place = visible(from) ? from : spot(), r = visible(place)
    if (r) {
      const back = hide(place); el.classList.add("fly")
      const land = () => { el.classList.remove("fly"); back(); layer.land() }
      photo().animate([{transform: toward(r)}, {transform: "none"}], {duration: 320, easing: SHEET}).finished.then(land, land)
    } else layer.land()
    dim.animate([{opacity: 0, offset: 0}], {duration: 200, easing: OUT})
    fade(q(".sheet-bg"), 1, 200); texts().forEach(e => fade(e, 1, 200, 140)); waves().forEach(e => fade(e, 1, 200, 220))
  } else layer.land()
  $("[data-leave]", el).focus({preventScroll: true, focusVisible: false})
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1200))
  idle(() => warmRehearsal().catch(() => {}))

  // ---- Uscire ----
  function leave(instant) {
    if (open !== layer) return
    open = null
    page.forEach(p => { p.inert = false })
    el.classList.add("leaving", "fly"); el.id = ""
    const done = () => { layer.tiles?.clear(); el.remove(); dim.remove() }, to = spot()
    // Il fuoco torna alla riga di chi suona; se è di un'altra pagina, al comando che riapre il brano
    const back = $("#list .row[aria-current] .go") || $("#mini:not([hidden]) .go") || $("#panel .shot .go")
    back?.focus({preventScroll: true, focusVisible: false})
    if (instant || RM()) return done()
    const f = photo(), now = f.getBoundingClientRect(), r = visible(to), show = hide(to), start = toward(now)
    f.getAnimations().forEach(a => a.cancel())
    dim.animate([{opacity: dim.style.opacity}, {opacity: 0}], {duration: 200, fill: "forwards"})
    waves().forEach(e => fade(e, 0, 80)); texts().forEach(e => fade(e, 0, 120)); fade(q(".sheet-bg"), 0, 200, 40)
    f.animate([{transform: start}, r ? {transform: toward(r)} : {transform: start, opacity: 0}], {duration: 320, easing: SHEET, fill: "forwards"}).finished.then(() => { show(); done() }, () => { show(); done() })
  }

  // Giù col dito: lo strato segue, e se si va abbastanza giù o abbastanza in fretta si esce. Solo sul telefono
  let p = null
  el.addEventListener("pointerdown", e => {
    if (!isPhone() || !e.target.closest(".art") || open !== layer) return
    p = {id: e.pointerId, y: e.clientY, dy: 0, trail: [[e.timeStamp, e.clientY]], on: false}
  })
  el.addEventListener("pointermove", e => {
    if (p?.id !== e.pointerId) return
    p.dy = Math.max(0, e.clientY - p.y)
    if (p.dy > 6 && !p.on) { p.on = true; el.setPointerCapture(e.pointerId) }
    if (!p.on) return
    el.style.transform = `translateY(${p.dy}px)`; dim.style.opacity = DIM * (1 - p.dy / innerHeight)
    p.trail.push([e.timeStamp, e.clientY]); if (p.trail.length > 5) p.trail.shift()
  })
  const release = e => {
    if (p?.id !== e.pointerId) return
    const {dy, trail, on} = p, speed = (trail.at(-1)[1] - trail[0][1]) / Math.max(1, trail.at(-1)[0] - trail[0][0])
    p = null
    if (!on) return
    if (e.type === "pointerup" && (dy > 110 || speed > .55)) return leave()
    el.style.transform = ""; dim.style.opacity = DIM
    if (!RM()) el.animate([{transform: `translateY(${dy}px)`}, {transform: "none"}], {duration: 200, easing: OUT})
  }
  el.addEventListener("pointerup", release); el.addEventListener("pointercancel", release)
}

Player.listen(what => {
  if (!open) return
  if (what === "track" || what === "data") open.fill(what)
  if (what === "shape") open.wave()
  if (what === "tick") open.tiles?.keep()
})
let settle = 0
addEventListener("resize", () => { clearTimeout(settle); settle = setTimeout(() => open?.fill(), 150) })

document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-leave],[data-after]"); if (!b) return
  if ("leave" in b.dataset) open?.leave(); else openAfter(Player.current())
})
document.addEventListener("keydown", e => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".menu,.sheet,.modal,dialog[open]")) return
  if (e.key === "Escape" && open) return open.leave()
  if (/^f$/i.test(e.key) && !e.repeat && Player.current() && !e.target.closest("input,textarea,select,[contenteditable]")) { e.preventDefault(); open ? open.leave() : enter(spot()) }
})
