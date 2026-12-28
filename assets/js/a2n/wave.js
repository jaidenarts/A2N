// L'onda di un brano, disegnata coi dati veri di analysis.js: sopra l'asse l'ampiezza, sotto i bassi.
// Due distanze: il brano intero, per scegliere dove ascoltare, e da vicino, un sedicesimo a colonna, dove c'è posto (Mac, iPad,
// telefono in orizzontale).
// Si disegna una volta e poi si sposta e basta: il movimento è di chi chiama (`ride`, in player.js).
import {fmt} from "./ui.js"

const INK = "247,244,239", WHITE = "#f7f4ef"

function unpack(text, n) {
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0)), half = Math.ceil(n / 2)
  const band = j => Uint8Array.from({length: n}, (_, i) => bytes[j * half + (i >> 1)] >> (i & 1 ? 4 : 0) & 15)
  return {low: band(0), mid: band(1), high: band(2)}
}

// I dati del brano pronti da disegnare. `one` è il secondo dell'uno, `bar` quanto dura una battuta. `amp` e `bass` sono valori con
// gli indici che corrispondono all'inizio e alla fine del brano. Un brano caricato prima del 22/12/2026, o troppo grande per
// l'analisi, ha solo l'ampiezza: niente bassi, niente drop, battute finte lunghe un centodecimo.
export function openShape({grid: g, wave, peaks}, dur) {
  const amp = peaks?.length >= 40 ? {v: peaks, from: 0, to: peaks.length} : null
  if (g) {
    const bar = 240 / g.bpm, step = bar / 16, near = wave ? unpack(wave, g.n) : null
    const band = v => ({v, from: -g.first / step, to: (g.dur - g.first) / step})
    return {bar, step, first: g.first, one: g.first + g.beat1 * bar / 4, skip: g.beat1 * 4, sure: g.sure, dur: g.dur, n: g.n, near,
      drops: g.drops.map(([n, at]) => ({bar: n, at})), amp: amp || (near && band(near.mid)), bass: near && band(near.low)}
  }
  return amp && dur > 0 ? {bar: dur / 110, one: 0, sure: false, dur, drops: [], near: null, amp, bass: null} : null
}

export const barAt = (s, t) => (t - s.one) / s.bar
// Dal punto toccato al secondo. Un drop col dito non si prende giusto: a meno di 10 punti la linea ci si aggancia, una battuta prima
export function secondsAt(s, fraction, width) {
  const drop = width && s.drops.find(d => Math.abs(d.at / s.dur - fraction) * width < 10)
  return Math.max(0, drop ? drop.at - s.bar : Math.min(s.dur - .5, fraction * s.dur))
}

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

// Tanti valori in una colonna: media pesata verso il massimo, così un colpo isolato non sparisce
function columns({v, from, to}, n) {
  return Float32Array.from({length: n}, (_, i) => {
    const a = Math.floor(from + (to - from) * i / n), z = Math.max(a + 1, Math.floor(from + (to - from) * (i + 1) / n))
    let sum = 0, top = 0
    for (let k = Math.max(0, a); k < Math.min(v.length, z); k++) { sum += v[k]; if (v[k] > top) top = v[k] }
    return sum / (z - a) * .7 + top * .3
  })
}
// Un master moderno è forte dappertutto: disegnato com'è sarebbe una riga piatta. Si allarga la distanza fra piano e forte del
// brano, che è quello che si cerca con gli occhi: pause, salite, drop
function tall(v, power, floor) {
  const by = Float32Array.from(v).sort(), low = by[Math.floor(by.length * .04)] * .75, high = Math.max(low + 1e-6, by[Math.floor(by.length * .97)])
  return v.map(x => floor + (1 - floor) * Math.min(1, Math.max(0, (x - low) / (high - low))) ** power)
}

// Con una copertina in bianco e nero l'accento è il bianco dell'onda: i bassi scendono di un tono, sennò non si distinguono
const strength = accent => accent === WHITE ? .6 : 1

// ---- Il brano intero ----
// Colonne di due punti. Sopra l'ampiezza, chiara; sotto i bassi, nel colore della copertina: dove entra la cassa c'è il drop,
// segnato in alto. Quello che deve venire è acceso, quello passato è spento. `ride` fa andare la linea col brano; senza, l'onda
// sta ferma all'inizio (le proposte da decidere).
export function trackWave(box, s, accent, ride) {
  box.replaceChildren()
  const w = box.clientWidth, h = box.clientHeight
  if (!w || !h || !s?.amp) return
  const dpr = ratio(), c = canvas(w, h, dpr), x = c.getContext("2d"), wide = Math.round(2 * dpr), gap = Math.max(1, Math.round(dpr))
  const n = Math.floor((c.width + gap) / (wide + gap)), marks = Math.round((h > 50 ? 12 : 8) * dpr), axis = marks + Math.round((c.height - marks) * .62)
  const up = tall(columns(s.amp, n), 1.7, .06), down = s.bass ? tall(columns(s.bass, n), 1.5, 0) : up, under = c.height - axis - gap
  // Passo sempre uguale: due punti d'avanzo sparsi fra le colonne si vedrebbero come righe nere. Stanno ai bordi
  const above = new Path2D(), below = new Path2D(), from = (c.width - n * (wide + gap) + gap) >> 1
  for (let i = 0; i < n; i++) {
    const at = from + i * (wide + gap), u = Math.max(gap, Math.round(up[i] * (axis - marks))), d = Math.round(down[i] * under)
    above.rect(at, axis - u, wide, u)
    if (d) below.rect(at, axis + gap, wide, d)
  }
  x.fillStyle = `rgb(${INK})`; x.fill(above)
  // Senza i bassi sotto c'è il riflesso, più spento: non deve sembrare un dato
  x.fillStyle = accent; x.globalAlpha = s.bass ? strength(accent) : .4; x.fill(below); x.globalAlpha = 1
  x.fillStyle = `rgb(${INK})`
  for (const d of s.drops) {
    const at = d.at / s.dur * c.width, l = marks * .42
    x.beginPath(); x.moveTo(at - l, 0); x.lineTo(at + l, 0); x.lineTo(at, l * 1.5); x.fill()
  }
  const clip = (child, from, to) => {
    const r = document.createElement("div"); r.className = "clip"; r.append(child); box.append(r)
    ride(r, `translateX(${from}px)`, `translateX(${to}px)`, s.dur); ride(child, `translateX(${-from}px)`, `translateX(${-to}px)`, s.dur)
  }
  if (!ride) return box.append(c)
  const past = canvas(w, h, dpr)
  past.getContext("2d").drawImage(c, 0, 0); past.className = "past"
  clip(c, 0, w); clip(past, -w, 0)
  const here = document.createElement("i"); here.className = "here"; box.append(here)
  ride(here, "none", `translateX(${w}px)`, s.dur)
}

// ---- La card del telefono ----
// Il brano intero, più largo dello schermo: scorre sotto un cursore fermo, sempre alla stessa velocità, così il dito è fine uguale su
// un brano corto e su uno lungo. Un mix di un'ora si stringe: la tela peserebbe troppo.
export const longWidth = dur => Math.min(4000, dur * 2.87)
// Sopra l'asse voci e strumenti, sotto i bassi; senza i sedicesimi c'è solo l'ampiezza e il suo riflesso
export function levels(s, n) {
  if (!s.near) return [tall(columns(s.amp, n), 1.7, .06)]
  const {low, mid, high} = s.near, at = i => (i * s.dur / n - s.first) / s.step
  const bars = pick => {
    const v = Float32Array.from({length: n}, (_, i) => {
      const a = Math.max(0, Math.floor(at(i))), z = Math.min(s.n, Math.ceil(Math.max(Math.floor(at(i)) + 1, at(i + 1))))
      let sum = 0; for (let k = a; k < z; k++) sum += pick(k)
      return z > a ? sum / (z - a) : 0
    }), top = Float32Array.from(v).sort()[Math.floor(n * .96)] || 1
    return v.map(x => Math.max(.04, Math.min(1, (x / top) ** 1.25)))
  }
  return [bars(k => Math.min(15, mid[k] * .72 + high[k] * .42)), bars(k => low[k])]
}
// Due strisce uguali, il passato nel colore della copertina e il futuro bianco: chi le mostra le taglia al cursore. Sono fatte di
// tele affiancate, perché una sola sarebbe più larga di quanto un telefono accetti. I drop sono segnati sull'asse.
// `soft`: nelle righe di una serata, dove il futuro non deve gridare
const pace = dpr => Math.round(2 * dpr) + Math.max(1, Math.round(dpr))
export function longWave(s, dur, h, colors) {
  return s?.amp ? strips(s, Math.max(1, Math.floor(longWidth(dur) * ratio() / pace(ratio()))), h, colors) : null
}
function strips(s, n, h, {accent, low, pale}, soft) {
  const dpr = ratio(), wide = Math.round(2 * dpr), pitch = pace(dpr)
  const [up, bass] = levels(s, n), H = Math.round(h * dpr), axis = Math.round(H * .62), deep = H - axis - Math.round(dpr), TILE = 170
  const strip = (above, below) => {
    const box = document.createElement("div"); box.className = "tape"
    for (let from = 0; from < n; from += TILE) {
      const many = Math.min(TILE, n - from), c = canvas(many * pitch / dpr, h, dpr), x = c.getContext("2d"), over = new Path2D(), under = new Path2D()
      for (let i = 0; i < many; i++) {
        const a = Math.round(up[from + i] * axis), b = Math.round((bass || up)[from + i] * deep)
        over.rect(i * pitch, axis - a, wide, a); under.rect(i * pitch, H - deep, wide, b)
      }
      x.fillStyle = above(x, axis); x.fill(over)
      // Il riflesso è più spento dei bassi veri: non deve sembrare un dato
      x.fillStyle = below; x.globalAlpha = bass ? 1 : .4; x.fill(under); x.globalAlpha = 1
      x.fillStyle = WHITE
      if (!soft) for (const d of s.drops) x.fillRect(Math.round(d.at / s.dur * n * pitch - 1.5 * dpr) - from * pitch, axis - Math.round(4 * dpr), Math.round(3 * dpr), Math.round(9 * dpr))
      box.append(c)
    }
    return box
  }
  const past = (x, axis) => { const g = x.createLinearGradient(0, 0, 0, axis); g.addColorStop(0, accent); g.addColorStop(1, low); return g }
  return {w: n * pitch / dpr, played: strip(past, pale), coming: strip(() => soft ? `rgba(${INK},.44)` : WHITE, `rgba(${INK},${soft ? .22 : .58})`)}
}
// Sul Mac, nella serata: il brano sta tutto nel riquadro e si muove il cursore. `ride` lo fa andare col brano; senza, l'onda è tutta da
// ascoltare
export function wideWave(box, s, colors, {ride, soft} = {}) {
  box.replaceChildren()
  const w = box.clientWidth, h = box.clientHeight, dpr = ratio(), pitch = pace(dpr), n = Math.floor((w * dpr + pitch - Math.round(2 * dpr)) / pitch)
  if (!h || n < 1 || !s?.amp) return
  const {played, coming} = strips(s, n, h, colors, soft)
  if (!ride) return box.append(coming)
  for (const [strip, from, to] of [[coming, 0, w], [played, -w, 0]]) {
    const cut = document.createElement("div"); cut.className = "clip"; cut.append(strip); box.append(cut)
    ride(cut, `translateX(${from}px)`, `translateX(${to}px)`, s.dur); ride(strip, `translateX(${-from}px)`, `translateX(${-to}px)`, s.dur)
  }
}
// L'onda di una riga: quella salvata con una colonna per battuta (analysis.js), che pesa un decimo dell'altra. Prima dell'uno ce n'è una
// in più se il brano comincia con almeno due battiti d'anticipo
export function rowShape({grid: g, peaks}, dur) {
  if (!g?.bars) return openShape({peaks}, dur)
  const bar = 240 / g.bpm, lead = g.beat1 >= 2 ? 1 : 0
  return {amp: true, near: unpack(g.bars, g.m), n: g.m, step: bar, first: g.first + g.beat1 * bar / 4 - lead * bar, dur: g.dur, drops: []}
}

// ---- Da vicino ----
// Un sedicesimo a colonna, coi numeri di battuta; dove entra il drop c'è scritto "Drop". Stesse regole: sopra il suono, sotto i
// bassi. Scorrono tessere già disegnate, e il punto in ascolto sta fermo a un terzo.
// Ritorna {keep}: da chiamare ogni tanto, disegna le tessere che stanno per arrivare e butta quelle passate.
const COLS = 64 // quattro battute a tessera
export function nearWave(box, s, {bars, accent, ride, now}) {
  box.replaceChildren()
  const w = box.clientWidth, h = box.clientHeight
  if (!w || !h || !s?.near) return null
  const dpr = Math.max(2, ratio()), u = Math.max(2, Math.floor(w * dpr / bars / 16)), wide = COLS * u, H = Math.round(h * dpr)
  const foot = Math.round(24 * dpr), gap = Math.max(1, Math.round(dpr)), axis = Math.round((H - foot) * .62), below = axis + gap, deepest = H - foot - below
  const drops = new Set(s.drops.map(d => d.bar)), voices = tall(Float32Array.from(s.near.mid), 1.7, .04), low = tall(Float32Array.from(s.near.low), 1.5, 0)
  const strip = document.createElement("div"); strip.className = "tiles"; box.append(strip)
  const at = t => (t - s.first) / s.step * u / dpr - w * .3
  ride(strip, `translate3d(${-at(0)}px,0,0)`, `translate3d(${-at(s.dur)}px,0,0)`, s.dur)

  function tile(i) {
    const c = document.createElement("canvas"), k = c.getContext("2d"), voice = new Path2D(), bass = new Path2D()
    c.width = wide; c.height = H; c.style.cssText = `left:${i * wide / dpr}px;width:${wide / dpr}px;height:${h}px`
    for (let j = 0; j < COLS; j++) {
      const n = i * COLS + j
      if (n < 0 || n >= s.n) continue
      const up = Math.round(voices[n] * axis), down = Math.round(low[n] * deepest)
      if (up) voice.rect(j * u, axis - up, u - gap, up)
      if (down) bass.rect(j * u, below, u - gap, down)
    }
    k.fillStyle = `rgb(${INK})`; k.fill(voice); k.fillStyle = accent; k.globalAlpha = strength(accent); k.fill(bass); k.globalAlpha = 1
    k.font = `600 ${12 * dpr}px "Instrument Sans",system-ui,sans-serif`; k.textBaseline = "middle"
    const mark = (x, strong, text, lit) => {
      k.fillStyle = `rgba(${INK},${strong ? .4 : .12})`; k.fillRect(x, below, 1, strong ? H - below : deepest)
      if (text) { k.fillStyle = lit ? accent : `rgba(${INK},.72)`; k.fillText(text, x + 5 * dpr, H - foot / 2 + dpr) }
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
