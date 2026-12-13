// "Prova il passaggio": la fine del brano in ascolto sfuma nel drop di un brano compatibile,
// portato agli stessi BPM e con le battute allineate. Serve a capire in 20 secondi se la
// transizione funziona, prima di arrivare in console.
//
// Come funziona:
// 1. si scaricano solo i pezzi che servono (gli ultimi ~34 s del brano A, ~34 s di B intorno al drop),
//    con una richiesta "Range" sul file; se il formato non si lascia tagliare si scarica tutto (file piccoli);
// 2. si trova dove cadono le battute in ciascun pezzo (inviluppo della cassa + pettine al passo dei BPM);
// 3. B suona più veloce o più lento quanto serve per avere i BPM di A (come un giradischi senza
//    keylock: con differenze entro il 6% l'intonazione cambia di meno di un semitono);
// 4. B entra sulla battuta giusta, A sfuma mentre B sale, il drop di B arriva circa 8 secondi dopo.
import {decodeAudio} from "./tags"

const SEG = 34          // secondi di ogni pezzo
const B_LEAD = 8        // secondi di B prima del suo drop
const ENTER = 6         // quando entra B (secondi dall'inizio della prova)

let current = null

export function stopPreview(fast = false) {
  if (!current) return
  const {ctx, gA, gB, srcs, done} = current
  const t = ctx.currentTime, f = fast ? 0.05 : 0.6
  for (const g of [gA, gB]) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + f) }
  setTimeout(() => { for (const s of srcs) try { s.stop() } catch (_) {} }, f * 1000 + 50)
  current = null
  done && done()
}

export const previewing = () => !!current

// Da chiamare dentro il tocco (iOS vuole l'audio avviato da un gesto)
export function audioContext() {
  const C = window.AudioContext || window.webkitAudioContext
  window.__a2nCtx = window.__a2nCtx || new C()
  window.__a2nCtx.resume && window.__a2nCtx.resume()
  return window.__a2nCtx
}

/**
 * a, b: brani ({bpm, dur, size}); urlA, urlB: indirizzi dei file; dropB: secondi del drop di B.
 * onTick(t, total) durante la prova; onEnd() alla fine. Ritorna una promessa che si risolve quando parte.
 */
export async function previewTransition({ctx, a, b, urlA, urlB, dropB, onTick, onEnd}) {
  stopPreview(true)
  const durA = a.dur || 0, durB = b.dur || 0
  const startA = Math.max(0, durA - SEG)
  const startB = Math.max(0, (dropB || durB * 0.3) - (SEG - 10))
  const [segA, segB] = await Promise.all([segment(ctx, urlA, a.size, durA, startA, SEG), segment(ctx, urlB, b.size, durB, startB, SEG)])

  // Velocità di B per arrivare ai BPM di A (contando anche metà e doppio tempo)
  let r = 1
  if (a.bpm && b.bpm) {
    r = a.bpm / b.bpm
    if (r > 1.5) r /= 2; else if (r < 0.67) r *= 2
    if (r < 0.88 || r > 1.12) r = 1
  }
  const bpmA = a.bpm || (b.bpm ? b.bpm * r : 0)
  const pA = bpmA ? 60 / bpmA : 0
  const phA = bpmA ? beatPhase(segA.buf, bpmA) : 0
  // (se B va a metà o doppio tempo le sue battute cadono comunque su quelle di A)
  const phB = b.bpm ? beatPhase(segB.buf, b.bpm) : 0

  // Punto di B da cui partire: B_LEAD secondi (di prova) prima del drop
  const dropRel = Math.max(0, (dropB || 0) - segB.from)
  let offB = Math.max(0, Math.min(segB.buf.duration - 12, dropRel - B_LEAD * r))
  // Entrata sulla battuta: le battute di B (phB + k·pB nel pezzo) devono cadere su quelle di A
  let tB = ENTER
  if (pA) {
    const base = phA - (phB - offB) / r
    tB = base + Math.round((ENTER - base) / pA) * pA
    if (tB < 1) tB += pA
  }
  const dropAt = tB + (dropRel - offB) / r
  const total = Math.min(tB + (segB.buf.duration - offB) / r, Math.max(dropAt, tB + B_LEAD) + 8)

  const T0 = ctx.currentTime + 0.12
  const gA = ctx.createGain(), gB = ctx.createGain()
  gA.connect(ctx.destination); gB.connect(ctx.destination)
  const sA = ctx.createBufferSource(); sA.buffer = segA.buf; sA.connect(gA)
  const sB = ctx.createBufferSource(); sB.buffer = segB.buf; sB.playbackRate.value = r; sB.connect(gB)
  // A piena finché B è dentro da qualche battuta, poi giù fino al drop; B sale in 6 secondi
  gA.gain.setValueAtTime(1, T0); gA.gain.setValueAtTime(1, T0 + tB + 3); gA.gain.linearRampToValueAtTime(0, T0 + Math.max(tB + 6, dropAt))
  gB.gain.setValueAtTime(0, T0); gB.gain.setValueAtTime(0.0001, T0 + tB); gB.gain.linearRampToValueAtTime(1, T0 + tB + 6)
  gB.gain.setValueAtTime(1, T0 + total - 1.5); gB.gain.linearRampToValueAtTime(0, T0 + total)
  sA.start(T0, 0); sB.start(T0 + tB, offB)
  sA.stop(T0 + total); sB.stop(T0 + total + 0.05)

  let raf = 0
  const me = {ctx, gA, gB, srcs: [sA, sB], done: () => { cancelAnimationFrame(raf); onEnd && onEnd() }}
  current = me
  const tick = () => {
    if (current !== me) return
    const t = ctx.currentTime - T0
    if (t >= total) { current = null; me.done(); return }
    onTick && onTick(Math.max(0, t), total, dropAt)
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return {total, dropAt, rate: r, bpm: bpmA}
}

// Un pezzo di brano: prima prova a scaricare solo i byte che servono (MP3 a bitrate costante si
// lascia tagliare), poi tutto il file se è piccolo. `from` = secondo del brano a cui corrisponde l'inizio.
async function segment(ctx, url, size, dur, start, len) {
  if (size && dur) {
    const bps = size / dur, s = Math.max(0, Math.floor(start * bps)), e = Math.min(size - 1, Math.ceil((start + len) * bps) + 65536)
    try {
      const res = await fetch(url, {headers: {Range: `bytes=${s}-${e}`}})
      if (res.ok) {
        const whole = res.status === 200
        const buf = await decodeAudio(await res.arrayBuffer())
        if (buf && buf.duration > 4) return whole ? {buf, from: 0} : {buf, from: s / bps}
      }
    } catch (_) {}
  }
  if (size && size > 45e6) throw new Error("troppo grande")
  const res = await fetch(url); if (!res.ok) throw new Error("file")
  return {buf: await decodeAudio(await res.arrayBuffer()), from: 0}
}

// Dove cade la prima battuta (secondi) nel pezzo: inviluppo della cassa (passa-basso ~160 Hz),
// salite di energia, poi un pettine al passo dei BPM: vince lo sfasamento che somma più colpi.
export function beatPhase(buf, bpm) {
  const ch = buf.getChannelData(0), sr = buf.sampleRate
  const hop = Math.max(64, Math.round(sr / 344)), fps = sr / hop, frames = Math.floor(ch.length / hop)
  const a = 1 - Math.exp(-2 * Math.PI * 160 / sr), c = 1 - Math.exp(-2 * Math.PI * 25 / sr)
  const env = new Float32Array(frames)
  let y = 0, z = 0
  for (let f = 0; f < frames; f++) {
    const o = f * hop
    for (let i = 0; i < hop; i++) { y += a * (ch[o + i] - y); z += c * (y * y - z) }
    env[f] = Math.log1p(z * 1000)
  }
  const on = new Float32Array(frames)
  for (let f = 1; f < frames; f++) on[f] = Math.max(0, env[f] - env[f - 1])
  const P = fps * 60 / bpm
  let best = -1, at = 0
  for (let p = 0; p < P; p += 0.25) {
    let s = 0
    for (let x = p; x < frames - 1; x += P) { const i = Math.floor(x), t = x - i; s += on[i] * (1 - t) + on[i + 1] * t }
    if (s > best) { best = s; at = p }
  }
  return at / fps
}
