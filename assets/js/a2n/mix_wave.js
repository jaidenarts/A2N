// Le due onde della prova del passaggio, con la regola di tutta l'app (wave.js): sopra l'asse voci e strumenti, sotto i bassi; bianco ciò
// che deve venire, nel colore della copertina ciò che è passato. Una colonna è un sedicesimo del brano: se i due tempi sono uguali le
// colonne di sopra e di sotto vanno insieme, e si vede.
import {nearHeights, voiceOf} from "./wave.js"

const WHITE = "#f7f4ef", COLUMNS = 176

// Quanto è alta ogni colonna di un brano, da 0 a 1. Si calcola una volta: trascinando le colonne si spostano e basta
export function sixteenths(shape) {
  if (!shape?.near) return null
  const {near, n} = shape
  return {first: shape.first, step: shape.step, up: nearHeights(Float32Array.from({length: n}, (_, i) => voiceOf(near, i))), down: nearHeights(Float32Array.from(near.low))}
}

// Le colonne sul tempo della prova: [inizio, fine, sopra, sotto]. `lane` 0 è chi esce, 1 chi entra
export function mixColumns(levels, plan, lane) {
  const {enter, fromA, fromB, rate, total} = plan, out = []
  if (levels) {
    const at = lane ? t => enter + (t - fromB) / rate : t => t - fromA
    for (let i = 0; i < levels.up.length; i++) {
      const from = at(levels.first + i * levels.step), to = at(levels.first + (i + 1) * levels.step)
      if (to > 0 && from < total) out.push([from, to, levels.up[i], levels.down[i]])
    }
    return out
  }
  // Un brano senza sedicesimi (caricato prima del 22/12/2026, o troppo grande per l'analisi): l'ampiezza dell'audio appena
  // decodificato, e sotto il suo riflesso
  const peaks = lane ? plan.guideB : plan.guideA, top = Math.max(.2, ...peaks)
  for (let i = 0; i < COLUMNS; i++) {
    let level = 0
    for (let j = Math.floor(i * peaks.length / COLUMNS); j < Math.floor((i + 1) * peaks.length / COLUMNS); j++) level = Math.max(level, peaks[j])
    level = Math.max(.04, (level / top) ** 1.6)
    out.push([i * total / COLUMNS, (i + 1) * total / COLUMNS, level, level * .6])
  }
  return out
}

function draw(canvas, plan, lane, columns, colors, played) {
  const dpr = Math.min(3, Math.max(1, devicePixelRatio || 1)), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr)
  if (!W || !H) return
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H
  const c = canvas.getContext("2d"), axis = Math.round(H * .62), gap = Math.max(1, Math.round(dpr)), deep = H - axis - gap
  c.clearRect(0, 0, W, H)
  const over = c.createLinearGradient(0, 0, 0, axis); over.addColorStop(0, colors.accent); over.addColorStop(1, colors.low)
  for (const [from, to, up, down] of columns) {
    const t = (from + to) / 2, heard = lane ? t >= plan.enter && t < plan.total : t < plan.exit
    // L'altezza è il volume che si sente: chi esce si abbassa, chi entra cresce. Quello che non si sente resta, spento: serve per spostarlo
    const gain = heard ? .06 + .94 * Math.min(1, plan.gains(Math.max(0, t))[lane]) : 1
    const x = Math.round(from / plan.total * W), wide = Math.max(1, Math.round(to / plan.total * W) - x - gap), tall = Math.max(gap, Math.round(up * gain * axis))
    c.globalAlpha = heard ? 1 : .16; c.fillStyle = played ? over : WHITE
    c.fillRect(x, axis - tall, wide, tall)
    c.globalAlpha *= played ? .9 : .5; c.fillStyle = played ? colors.pale : WHITE
    c.fillRect(x, axis + gap, wide, Math.round(down * gain * deep))
  }
}

// Un'onda dentro `box`: due strisce uguali tagliate al cursore, come nella testata del Mac. Muoverla è solo uno spostamento
export function mixLane(box, lane, colors) {
  box.innerHTML = `<div class="clip"><canvas></canvas></div><div class="clip"><canvas></canvas></div>`
  const [coming, played] = box.children, still = [coming.firstChild, played.firstChild]
  let levels = null
  const move = ratio => {
    const x = ratio * 100
    coming.style.transform = `translateX(${x}%)`; still[0].style.transform = `translateX(${-x}%)`
    played.style.transform = `translateX(${x - 100}%)`; still[1].style.transform = `translateX(${100 - x}%)`
  }
  // Senza il primo spostamento la striscia del passato coprirebbe tutto: su iPhone, mentre l'audio si sblocca, l'onda sembrerebbe già suonata
  move(0)
  return {
    shape(s) { levels = sixteenths(s) },
    colors(next) { colors = next },
    paint(plan) { const columns = mixColumns(levels, plan, lane); still.forEach((canvas, i) => draw(canvas, plan, lane, columns, colors, i === 1)) },
    move
  }
}
