// La serata in copertina: le foto grandi in alto, da scorrere col dito. Quella dove ti fermi resta intera e la canzone parte; le
// altre le stanno a fianco e si stringono allontanandosi. Se il brano cambia da un'altra parte (la lista, la barra, la fine del
// brano) è la fila a spostarsi.
//
// Lo scorrimento è quello del telefono, con lo slancio e gli agganci suoi: qui si legge a che punto è e si mettono le copertine al
// loro posto, solo con transform e clip-path. Una serata con la sua foto comincia da quella.
import {$, $$, coverHtml, RM} from "./ui.js"
import * as Player from "./player.js"
import {between, closed, fan} from "./fan.js"

export const POSTER = 64 // la foto della serata lascia vedere le prime copertine: si capisce che si scorre
// Sul Mac largo chi suona sta nel pannello a fianco: qui la fila non c'è, o è ferma sulla foto scelta
export const panel = matchMedia("(min-width:1280px) and (min-height:501px)")

// ---- Disegnare la fila ----
// `row` dice com'è fatta: quante sono, quanto è largo lo schermo, quanto è grande una copertina intera, e la prima, che può essere la
// foto della serata. `f` è il punto dov'è, `open` va da 0, chiusa com'è nell'elenco, a 1
const shape = (n, width, big, poster) => ({n, width, big, poster, first: poster ? width - POSTER : n === 1 ? width : big})
// Il riquadro di ogni striscia è grande quanto la copertina intera, `own`: se ne vede la fetta in mezzo
function lay(slats, {n, width, big, poster, first}, own, f, open) {
  const spots = fan(f, n, width, big, first), {x, w} = open < 1 ? between(closed(n, width, poster), spots, open) : spots
  const dpr = devicePixelRatio || 1, px = v => Math.round(v * dpr) / dpr
  slats.forEach((s, j) => {
    const a = px(x[j]), z = px(x[j] + w[j]), out = z <= 0 || a >= width || z <= a
    if (s.hidden !== out) s.hidden = out
    if (out) return
    const cut = Math.max(0, (own(j) - (z - a)) / 2)
    s.style.transform = `translateX(${a - cut}px)`; s.style.clipPath = `inset(0 ${cut}px)`
    s.style.opacity = 1 - .4 * open * Math.min(1, Math.abs(j - f))
  })
}
// Una fila che non si scorre, per il volo fra l'elenco e la serata (crossing.js). Ritorna come aprirla. Il riquadro della foto
// scelta è largo quanto lo schermo, perché chiudendosi lo riempie
export function still(strip, f) {
  const box = $(".slats", strip), slats = $$(".slat", strip); if (!slats.length) return () => {}
  const row = shape(slats.length, strip.clientWidth, strip.clientHeight, !!$(".poster", strip)), own = j => j ? row.big : row.poster ? row.width : row.first
  box.classList.add("flow"); box.style.setProperty("--w", row.width + "px")
  slats.forEach((s, j) => { s.style.width = own(j) + "px" })
  return open => lay(slats, row, own, f, open)
}
// Un movimento disegnato da qui, tutto nello stesso fotogramma: `step` riceve da 0 a 1 quanto è fatto e quanto tempo è passato. Con le
// animazioni del foglio di stile Safari manda avanti la posizione sulla scheda grafica e il ritaglio sulla pagina, e fra una copertina
// e l'altra si aprono dei vuoti
const MOVE = 320
export function through(el, step) {
  step(0, 0)
  return new Promise(done => {
    const run = () => {
      const clock = el.animate([{}, {}], {duration: MOVE, easing: "cubic-bezier(.32,.72,0,1)", fill: "both"})
      const go = () => {
        const over = clock.playState === "finished"
        step(over ? 1 : clock.effect.getComputedTiming().progress, over ? 1 : clock.currentTime / MOVE)
        if (!over) return requestAnimationFrame(go)
        clock.cancel(); done()
      }
      go()
    }
    // Il primo disegno della pagina nuova è il più pesante: si comincia dopo, se no del movimento ne salta un pezzo
    requestAnimationFrame(() => requestAnimationFrame(run))
  })
}

// ---- La fila della pagina aperta ----
let it = null // `f` è dov'è adesso, `at` la copertina dove sta ferma o sta andando

// Su che copertina è
export const spot = () => it ? it.at : 0

function start(box) {
  const me = it = {box, view: $(".view", box), run: $(".run", box), poster: $(".poster", box), slats: [], tracks: [], key: "", f: 0, at: 0, hand: false, from: 0, open: 0, heard: null}
  let touching = false, frame = 0, rest = 0, last = 0
  const here = () => it === me
  const later = () => { clearTimeout(rest); rest = setTimeout(settled, 120) }
  const grab = () => { if (me.hand) return; me.hand = true; me.from = Math.round(me.f) }
  // Ferma su un'altra copertina: si ascolta quella
  function settled() {
    clearTimeout(rest)
    if (!here() || !me.hand || touching) return
    const i = Math.round(box.scrollLeft / me.row.big), id = me.tracks[i - me.lead]?.id
    if (Math.abs(box.scrollLeft - i * me.row.big) > 2) return later()
    me.hand = false; me.at = i; mark()
    // Sulla foto della serata la musica va avanti. Rimessa dov'era: se intanto il brano è cambiato si va da quello
    if (!id) return
    if (i === me.from) return follow(true, true)
    const list = window.A2N_PAGE?.queue() || [], t = list.find(t => t.id === id)
    if (t && !(id === Player.current()?.id && Player.isPlaying())) Player.play(t, list)
    ready(i)
  }
  // Il telefono frena piano: quando manca un soffio la copertina è già ferma, e la canzone non aspetta
  function moved() {
    frame = 0; if (!here()) return
    draw()
    const was = last; last = box.scrollLeft
    if (me.hand && Math.abs(last - was) < 1) settled()
  }
  box.addEventListener("scroll", () => { frame ||= requestAnimationFrame(moved); if (me.hand) later() }, {passive: true})
  box.addEventListener("scrollend", settled)
  box.addEventListener("touchstart", () => { touching = true; grab() }, {passive: true})
  for (const ev of ["touchend", "touchcancel"]) box.addEventListener(ev, e => { touching = e.touches.length > 0; later() }, {passive: true})
  // Un tocco su una striscia la fa partire (hooks.js): la fila ci va subito
  box.addEventListener("click", () => { me.hand = false }, true)
  box.addEventListener("wheel", e => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { grab(); later() } }, {passive: true})
  // Se suona qualcosa ← → sono già brano prima e dopo (player.js), se no scorrono
  box.addEventListener("keydown", e => { if (/^Arrow(Left|Right)$/.test(e.key) && !Player.current()) { grab(); later() } })
  box.classList.add("flow"); box.tabIndex = 0
  box.setAttribute("role", "group"); box.setAttribute("aria-label", "Copertine della serata: scorri, e dove ti fermi parte la canzone")
}
// Finestra allargata, o serata svuotata: la fila torna com'è disegnata dal server
function stop() {
  if (it?.box.isConnected) {
    const {box, run, slats} = it
    box.classList.remove("flow"); box.scrollLeft = 0; run.removeAttribute("style")
    for (const a of ["tabindex", "role", "aria-label"]) box.removeAttribute(a)
    for (const e of $$(".stop", run)) e.remove()
    for (const s of slats) { s.removeAttribute("style"); s.hidden = false }
  }
  it = null
}

// I brani cambiano (aggiunti, tolti, riordinati, con una copertina nuova): le strisce che ci sono già restano loro
function arrange(rows) {
  const before = new Map($$("[data-slat]", it.view).map(s => [s.dataset.slat, s])), on = it.tracks[it.at - it.lead]?.id
  it.tracks = rows.map(r => JSON.parse(r.dataset.track)); it.lead = it.poster ? 1 : 0
  it.slats = it.tracks.map(t => {
    const s = before.get(t.id) || Object.assign(document.createElement("i"), {className: "slat"}), art = t.thumb || t.cover || ""
    if ("art" in s.dataset && s.dataset.art !== art) s.replaceChildren()
    s.dataset.slat = t.id; s.dataset.art = art
    return s
  })
  if (it.poster) it.slats.unshift(it.poster)
  if (it.view.children.length !== it.slats.length || it.slats.some((s, j) => it.view.children[j] !== s)) it.view.replaceChildren(...it.slats)
  measure()
  const i = it.tracks.findIndex(t => t.id === on)
  jump(i < 0 ? Math.min(it.at, it.slats.length - 1) : i + it.lead)
}

function measure() {
  const {box, run, slats, poster} = it, {n, width, big, first} = it.row = shape(slats.length, box.clientWidth, box.clientHeight, !!poster)
  box.style.setProperty("--w", width + "px"); run.style.width = `${width + (n - 1) * big}px`
  slats.forEach((s, j) => { s.style.width = (j ? big : first) + "px" })
  for (const e of $$(".stop", run)) e.remove()
  for (let j = 0; j < n; j++) { const e = document.createElement("i"); e.className = "stop"; e.style.left = j * big + "px"; run.append(e) }
}

function draw() {
  const {box, slats, tracks, lead, row, open} = it, {n, big, first} = row, f = it.f = Math.max(0, Math.min(n - 1, box.scrollLeft / big))
  // Le foto si chiedono quando la loro striscia sta per vedersi
  for (let j = Math.max(lead, Math.floor(f) - 12); j < Math.min(n, f + 14); j++) if (!slats[j].firstElementChild) {
    slats[j].innerHTML = coverHtml(tracks[j - lead])
    const img = $("img", slats[j]); if (img) img.loading = "eager"
  }
  lay(slats, row, j => j ? big : first, f, open)
}

const jump = i => { it.at = i; it.box.scrollTo({left: i * it.row.big, behavior: "instant"}); draw() }
// Accesa è quella che suona, se la fila sta lì: da lei si apre la card (inside.js)
const mark = () => { const id = Player.current()?.id; it.slats.forEach((s, j) => s.classList.toggle("on", !!id && j === it.at && s.dataset.slat === id)) }
const place = () => { const id = Player.current()?.id, i = it.tracks.findIndex(t => t.id === id); return i < 0 ? -1 : i + it.lead }
// Quando il brano cambia la fila va da chi suona. Mentre la muove un dito, no
export function follow(smooth, again) {
  if (!it?.box.isConnected || it.hand) return
  const id = Player.current()?.id, i = place()
  if (i >= 0 && (again || id !== it.heard)) {
    const far = i - Math.round(it.box.scrollLeft / it.row.big)
    // Con l'app in secondo piano un movimento non finirebbe mai. Da lontano se ne vedono passare solo le ultime tre
    if (!smooth || RM() || document.hidden) { if (far) jump(i) }
    else if (far) {
      if (Math.abs(far) > 6) jump(i - 3 * Math.sign(far))
      it.box.scrollTo({left: i * it.row.big, behavior: "smooth"})
    }
    it.at = i; ready(i)
  }
  it.heard = id; mark()
}

// Le strisce partono con la miniatura, già scaricata per le righe. Quella grande e le vicine diventano nitide e i loro indirizzi si
// preparano: dove ti fermi la canzone parte subito. Sugli schermi più fitti a quella grande serve la foto da 1200, che chi suona
// chiede comunque per la card: arriva dopo, senza rubare la rete al brano
export const slow = () => navigator.connection?.saveData || /2g|3g/.test(navigator.connection?.effectiveType || "")
function ready(at) {
  const me = it, near = [at, at + 1, at - 1].filter(j => me.tracks[j - me.lead])
  Player.warmUrls(near.map(j => me.tracks[j - me.lead].id))
  for (const j of near) sharpen(me.slats[j], me.tracks[j - me.lead].cover, 1)
  clearTimeout(me.fine)
  if (me.row.big * devicePixelRatio > 700 && !slow()) me.fine = setTimeout(() => { if (it === me && me.at === at) sharpen(me.slats[at], me.tracks[at - me.lead]?.art, 2) }, 1800)
}
function sharpen(s, src, level) {
  const img = src && s && $("img", s); if (!img || +(img.dataset.level || 0) >= level) return
  img.dataset.level = level
  if (img.getAttribute("src") === src) return
  const sharp = new Image(); sharp.src = src
  sharp.decode().then(() => { if (img.isConnected && +img.dataset.level === level) img.src = src }).catch(() => {})
}

// Dopo ogni aggiornamento della pagina
export function syncCovers(root) {
  const box = $("#strip .slats", root), rows = box ? $$("#list .row[data-track]", root) : []
  if (!rows.length || panel.matches || !box.clientWidth) return stop()
  const fresh = it?.box !== box, key = rows.map(r => r.dataset.id + ($("img", r)?.getAttribute("src") || "")).join()
  if (fresh) start(box)
  if (key !== it.key) { it.key = key; arrange(rows) }
  if (!fresh) return follow(true)
  // La prima volta la fila è come l'ha disegnata il server; poi si apre sul brano che suona, o sulla prima. Se si arriva
  // dall'elenco è già il volo ad aprirla (crossing.js)
  const me = it, open = p => { if (it === me) { me.open = p; draw() } }
  jump(Math.max(0, place())); follow(false); ready(me.at)
  RM() || document.documentElement.classList.contains("landing") ? open(1) : through(box, open)
}

// Le barre di Safari che entrano ed escono non cambiano la fila; il telefono girato sì
let settle = 0
addEventListener("resize", () => {
  clearTimeout(settle)
  settle = setTimeout(() => {
    if (!it || panel.matches || !it.box.clientWidth) return syncCovers(document)
    if (it.box.clientWidth === it.row.width && it.box.clientHeight === it.row.big) return
    const i = it.at; measure(); jump(i)
  }, 120)
})
