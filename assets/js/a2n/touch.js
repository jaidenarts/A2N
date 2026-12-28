// Un trascinamento con un dito, seguito fino in fondo: la card del brano (inside.js) e la barra in basso (now.js).
//
//   begin(e)             il dito si appoggia: un oggetto da ricordare, o niente se quel punto non si trascina
//   decide(it, dx, dy)   al primo movimento vero: {move(t), end(cut)}, o niente se il gesto è di qualcun altro (la pagina che scorre)
//   it.rest()            se c'è, vale come decisione quando il dito resta fermo un attimo invece di muoversi
//
// Un secondo dito non conta. `cut` è vero se il gesto lo ha interrotto il telefono: una chiamata, un gesto di sistema.
// Quello che il dito ha sotto può sparire a metà: il conto alla rovescia si riscrive a ogni battuta, il brano può finire. I suoi
// eventi arrivano ancora lì e non più al riquadro, quindi si ascolta anche lì.
const REST = 120
export function drag(box, begin, decide) {
  let g = null
  const mine = touches => g && [...touches].find(t => t.identifier === g.id)
  const stop = cut => { const {on, off, still} = g; g = null; clearTimeout(still); off.abort(); on?.end(cut) }
  const move = e => {
    const t = mine(e.touches); if (!t) return
    const dx = t.clientX - g.x, dy = t.clientY - g.y
    if (!g.on) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      clearTimeout(g.still)
      if (!(g.on = decide(g.it, dx, dy))) return stop()
    }
    e.preventDefault()
    g.on.move(t)
  }
  const lift = e => { if (mine(e.changedTouches)) stop(e.type === "touchcancel") }
  const listen = (node, only, signal) => {
    const when = f => e => { if (only()) f(e) }
    node.addEventListener("touchmove", when(move), {passive: false, signal})
    for (const ev of ["touchend", "touchcancel"]) node.addEventListener(ev, when(lift), {signal})
  }
  box.addEventListener("touchstart", e => {
    if (g && e.touches.length > 1) return g.on ? undefined : stop()
    if (g) stop(true)
    const it = e.touches.length === 1 && begin(e); if (!it) return
    const t = e.touches[0], off = new AbortController(), node = e.target
    g = {it, id: t.identifier, x: t.clientX, y: t.clientY, on: null, off}
    listen(node, () => !box.contains(node), off.signal)
    if (it.rest) { const mine = g; mine.still = setTimeout(() => { if (g === mine && !mine.on) mine.on = it.rest() }, REST) }
  }, {passive: true})
  listen(box, () => true)
}

// Dove è passato il dito, per sapere quanto correva quando si è staccato: in punti al millisecondo, 0 se si era già fermato
export function trail(at) {
  const points = [[performance.now(), at]]
  return {
    add(at) { points.push([performance.now(), at]); if (points.length > 5) points.shift() },
    speed() { const a = points[0], b = points.at(-1); return performance.now() - b[0] > 90 ? 0 : (b[1] - a[1]) / Math.max(1, b[0] - a[0]) }
  }
}
