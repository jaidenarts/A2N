// L'onda di un brano, disegnata coi dati veri di analysis.js: sopra l'asse voci e strumenti, sotto i bassi.
// Due distanze: il brano intero, una colonna a battuta, e da vicino un sedicesimo a colonna, ritagliato nella copertina.
// Si disegna una volta e poi si sposta e basta: il movimento è di chi chiama (`ride`, in player.js).
import {fmt} from "./ui.js"

const INK = "247,244,239"

function unpack(text, n) {
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0)), half = Math.ceil(n / 2)
  const band = j => Uint8Array.from({length: n}, (_, i) => bytes[j * half + (i >> 1)] >> (i & 1 ? 4 : 0) & 15)
  return {low: band(0), mid: band(1), high: band(2)}
}

// I dati del brano pronti da disegnare. Tutto si conta in battute: `one` è il secondo dell'uno, `bar` quanto dura una
// battuta, `lead` 1 se prima dell'uno c'è un pezzo di battuta. Senza struttura (file oltre i 60 MB) resta l'onda a una
// banda, se c'è: battute finte, lunghe un centodecimo del brano.
export function openShape({grid: g, wave, peaks}, dur) {
  if (g) {
    const bar = 240 / g.bpm
    return {bar, step: bar / 16, first: g.first, one: g.first + g.beat1 * bar / 4, skip: g.beat1 * 4, lead: g.beat1 >= 2 ? 1 : 0, sure: g.sure, dur: g.dur,
      drops: g.drops.map(([n, at]) => ({bar: n, at})), n: g.n, far: unpack(g.bars, g.m), near: wave ? unpack(wave, g.n) : null}
  }
  if (!(peaks?.length >= 40 && dur > 0)) return null
  const m = 110, flat = new Uint8Array(m), top = Math.max(1, ...peaks)
  const mid = Uint8Array.from({length: m}, (_, i) => { const part = peaks.slice(Math.floor(i / m * peaks.length), Math.ceil((i + 1) / m * peaks.length)); return Math.round(part.reduce((a, b) => a + b, 0) / part.length / top * 15) })
  return {bar: dur / m, one: 0, lead: 0, sure: false, dur, drops: [], far: {low: flat, mid, high: flat}, near: null}
}

export const barAt = (s, t) => (t - s.one) / s.bar
const place = (s, t) => (barAt(s, t) + s.lead) / s.far.low.length
export const secondsAt = (s, fraction) => Math.max(0, Math.min(s.dur - .5, (fraction * s.far.low.length - s.lead) * s.bar + s.one))

// "Drop fra 12 battute", poi "Finisce fra 32 battute". Se il battito è incerto si conta il tempo, non le battute.
export function countdown(s, t, dur) {
  if (!s || !s.sure) {
    const drop = s?.drops.find(d => d.at > t + .05), end = s?.dur || dur
    return end ? [drop ? "Drop fra " : "Finisce fra ", fmt((drop ? drop.at : end) - t)] : ["", ""]
  }
  const drop = s.drops.find(d => d.at > t + .05), end = drop ? drop.bar : Math.floor(barAt(s, s.dur))
  const n = Math.max(1, Math.ceil(end - barAt(s, t) - .02))
  return [drop ? "Drop fra " : "Finisce fra ", n === 1 ? "1 battuta" : `${n} battute`]
}

const canvas = (w, h, dpr) => {
  const c = document.createElement("canvas")
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
  c.style.width = w + "px"; c.style.height = h + "px"
  return c
}
const ratio = () => Math.min(3, Math.max(1, devicePixelRatio || 1))

// Più battute in un pixel: media pesata verso il massimo, così un colpo isolato non sparisce
function level(v, a, z) {
  let sum = 0, top = 0
  for (let i = a; i < z; i++) { sum += v[i]; if (v[i] > top) top = v[i] }
  return ((sum / (z - a)) * .6 + top * .4) / 15
}

// ---- Il brano intero ----
// Quello che deve venire è acceso, quello passato è spento; un segno in alto dove entra il drop. `ride` fa andare la
// linea col brano; senza, l'onda sta ferma all'inizio (le proposte da decidere).
export function trackWave(box, s, accent, ride) {
  box.replaceChildren()
  const w = box.clientWidth, h = box.clientHeight
  if (!w || !h || !s) return
  const dpr = ratio(), c = canvas(w, h, dpr), x = c.getContext("2d"), {low, mid} = s.far, N = low.length
  const marks = Math.round((h > 50 ? 12 : 8) * dpr), H = c.height - marks, axis = marks + Math.round(H * .56), under = Math.max(1, Math.round(H * .012))
  // Lo spazio fra le colonne solo sugli schermi fitti: su quelli normali un pixel in più o in meno farebbe sfarfallare l'onda
  const gap = dpr >= 2 && c.width / N >= 3 * dpr ? Math.round(dpr) : 0, k = Math.max(1, Math.ceil(N * (1 + gap) / c.width)), W = Math.ceil(N / k)
  const edge = i => Math.round(i * c.width / W)
  const high = new Path2D(), bass = new Path2D()
  for (let i = 0; i < W; i++) {
    const a = i * k, z = Math.min(N, a + k), x0 = edge(i), l = Math.max(1, edge(i + 1) - x0 - gap)
    const up = Math.round(level(mid, a, z) * (axis - marks) * .96), down = Math.round(level(low, a, z) * (c.height - axis - under))
    if (up) high.rect(x0, axis - up, l, up)
    if (down) bass.rect(x0, axis + under, l, down)
  }
  x.fillStyle = `rgba(${INK},.34)`; x.fill(high)
  x.fillStyle = accent; x.fill(bass)
  x.fillStyle = `rgb(${INK})`
  for (const d of s.drops) {
    const at = place(s, d.at) * c.width, l = marks * .42
    x.beginPath(); x.moveTo(at - l, 0); x.lineTo(at + l, 0); x.lineTo(at, l * 1.5); x.fill()
  }
  const clip = (child, from, to) => {
    const r = document.createElement("div"); r.className = "clip"; r.append(child); box.append(r)
    ride(r, `translateX(${from}px)`, `translateX(${to}px)`, s.dur); ride(child, `translateX(${-from}px)`, `translateX(${-to}px)`, s.dur)
  }
  if (!ride) return box.append(c)
  const from = place(s, 0) * w, to = place(s, s.dur) * w, past = canvas(w, h, dpr)
  past.getContext("2d").drawImage(c, 0, 0); past.className = "past"
  clip(c, from, to); clip(past, from - w, to - w)
  const here = document.createElement("i"); here.className = "here"; box.append(here)
  ride(here, `translateX(${from}px)`, `translateX(${to}px)`, s.dur)
}

// ---- L'onda ritagliata nella copertina ----
// La foto sta ferma. Sopra scorrono tessere del colore del fondo con dei buchi: le voci sono finestre sulla foto. Sotto
// l'asse la cassa, nel colore della copertina, e i numeri di battuta; dove entra il drop c'è scritto "Drop".
// Ritorna {keep}: da chiamare ogni tanto, disegna le tessere che stanno per arrivare e butta quelle passate.
const COLS = 64 // quattro battute a tessera
export function cutWave(box, s, {photo, bars, deep, accent, veil, ride, now}) {
  box.replaceChildren()
  const w = box.clientWidth, h = box.clientHeight
  if (!w || !h || !s?.near) return null
  const dpr = Math.max(2, ratio()), u = Math.max(2, Math.floor(w * dpr / bars / 16)), wide = COLS * u, H = Math.round(h * dpr)
  const axis = Math.round(photo * dpr), foot = Math.round(22 * dpr), gap = Math.max(1, Math.round(dpr)), drops = new Set(s.drops.map(d => d.bar)), {low, mid} = s.near
  const strip = document.createElement("div"); strip.className = "tiles"; box.append(strip)
  const at = t => (t - s.first) / s.step * u / dpr - w * .3
  ride(strip, `translate3d(${-at(0)}px,0,0)`, `translate3d(${-at(s.dur)}px,0,0)`, s.dur)
  const rgb = [1, 3, 5].map(i => parseInt(deep.slice(i, i + 2), 16)).join(), ink = a => `rgba(${INK},${a})`

  function tile(i) {
    const c = document.createElement("canvas"), k = c.getContext("2d"), y0 = axis + gap, deepest = H - foot - y0
    c.width = wide; c.height = H; c.style.cssText = `left:${i * wide / dpr}px;width:${wide / dpr}px;height:${h}px`
    // Il velo comincia trasparente: la foto non finisce con un taglio, si scioglie nell'onda
    const fade = k.createLinearGradient(0, 0, 0, axis)
    for (const [stop, a] of [[0, 0], [.42, .8], [.7, .96], [1, 1]]) fade.addColorStop(stop, `rgba(${rgb},${a})`)
    k.fillStyle = fade; k.fillRect(0, 0, wide, axis); k.fillStyle = deep; k.fillRect(0, axis, wide, H - axis)
    const holes = new Path2D(), bass = new Path2D()
    for (let j = 0; j < COLS; j++) {
      const n = i * COLS + j
      if (n < 0 || n >= s.n) continue
      const up = Math.round(mid[n] / 15 * axis * .94), down = Math.round(low[n] / 15 * deepest)
      if (up) holes.rect(j * u, axis - up, u - gap, up)
      if (down) bass.rect(j * u, y0, u - gap, down)
    }
    k.globalCompositeOperation = "destination-out"; k.fillStyle = "#000"; k.fill(holes); k.globalCompositeOperation = "source-over"
    k.fillStyle = ink(veil); k.fill(holes); k.fillStyle = accent; k.fill(bass)
    k.font = `600 ${12 * dpr}px "Instrument Sans",system-ui,sans-serif`; k.textBaseline = "middle"
    const mark = (x, strong, text, lit) => {
      k.fillStyle = ink(strong ? .4 : .12); k.fillRect(x, y0, 1, strong ? H - y0 : deepest)
      if (text) { k.fillStyle = lit ? accent : ink(.72); k.fillText(text, x + 5 * dpr, H - foot / 2 + dpr) }
    }
    if (s.sure) for (let j = 0; j < COLS; j++) {
      const n = i * COLS + j - s.skip, bar = n / 16
      if (n % 4 === 0) mark(j * u, n % 16 === 0, n % 16 === 0 && n >= 0 && (drops.has(bar) ? "Drop" : String(bar + 1)), drops.has(bar))
    } else {
      // Battito incerto: niente battute inventate, si segna il tempo ogni due secondi
      const from = s.first + i * COLS * s.step, X = t => Math.round((t - from) / s.step * u)
      for (let t = Math.floor(from / 2) * 2 - 2; t < from + COLS * s.step; t += 2) if (t >= 0 && !s.drops.some(d => Math.abs(d.at - t) < 1.8)) mark(X(t), true, fmt(t))
      for (const d of s.drops) mark(X(d.at), true, "Drop", true)
    }
    strip.append(c)
    return c
  }

  const live = new Map(), ahead = Math.ceil(w * dpr / wide) + 1
  const drop = c => { c.width = 0; c.remove() }
  const keep = () => {
    const here = Math.floor((now() - s.first) / s.step / COLS)
    for (const [i, c] of live) if (i < here - 1 || i > here + ahead) { drop(c); live.delete(i) }
    for (let i = here - 1; i <= here + ahead; i++) if (!live.has(i)) live.set(i, tile(i))
  }
  keep()
  return {keep, clear: () => { for (const c of live.values()) drop(c); live.clear() }}
}
