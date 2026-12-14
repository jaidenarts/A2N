// Forma d'onda a barre sottili, come SoundCloud: sopra la linea l'onda, sotto il riflesso più basso.
// La parte già ascoltata è piena; mentre scorri col dito c'è una linea sottile sul punto preciso.
//
// Ferma come una foto: le altezze delle barre si calcolano una volta sola per brano e larghezza,
// arrotondate al pixel, e ogni tela usa sempre gli stessi dati del brano (anche dopo che l'onda
// è stata ricalcolata più precisa). Si ridisegna solo quando la parte ascoltata avanza di una barra.
export const peaksStore = new Map()   // id brano → onda più recente (dopo il ricalcolo)

// data-peaks: base64 (un byte per punto) oppure JSON (vecchio formato)
export function decodePeaks(s) {
  if (!s) return []
  if (s[0] === "[") return JSON.parse(s)
  const b = atob(s), out = new Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}

// L'onda di un brano: la più recente se ricalcolata, quella data, oppure quella nella tela della sua riga
export function latestPeaks(id, peaks) {
  if (id && peaksStore.has(id)) return peaksStore.get(id)
  if (peaks && peaks.length) return peaks
  const cv = id && document.querySelector(`canvas[data-wave="${id}"]`)
  try { return cv ? decodePeaks(cv.dataset.peaks) : [] } catch (_) { return [] }
}

const barCache = new WeakMap()
function bars(peaks, n) {
  let byN = barCache.get(peaks); if (!byN) { byN = new Map(); barCache.set(peaks, byN) }
  let hs = byN.get(n); if (hs) return hs
  const L = peaks.length, scale = stretch(peaks)
  hs = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = i / n * L, b = (i + 1) / n * L
    let v
    if (b - a >= 1) { let s = 0, c = 0; for (let k = Math.floor(a); k < Math.min(L, Math.ceil(b)); k++) { s += peaks[k] || 0; c++ } v = s / (c || 1) }
    else { const j = Math.min(L - 1, Math.floor(a)), t = a - j; v = (peaks[j] || 0) * (1 - t) + (peaks[Math.min(L - 1, j + 1)] || 0) * t }
    hs[i] = scale(v)
  }
  byN.set(n, hs); return hs
}

export function drawWave(cv, peaks, prog, scrub) {
  if (!cv) return
  const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return
  // Tutto in pixel veri dello schermo: barre e spazi di larghezza intera, così su ogni monitor
  // (1x, 1,5x, 2x…) le barre sono nette e tutte uguali, senza bordi sfumati che "tremano"
  const W = Math.round(w * dpr), H = Math.round(h * dpr)
  const bw = Math.max(1, Math.round((w > 520 ? 2.5 : 2) * dpr)), gap = Math.max(1, Math.round(dpr)), step = bw + gap
  const n = Math.max(1, Math.floor((W + gap) / step)), mid = Math.round(H * 0.7)
  const p = Math.max(0, Math.min(1, scrub != null ? scrub : prog || 0)), played = Math.floor(p * n)
  // niente da cambiare? (stessa onda, stessa misura, stessa barra raggiunta)
  const sig = `${W}x${H}|${n}|${played}|${scrub != null ? Math.round(p * W) : "-"}`
  if (cv._wave === peaks && cv._drawn === sig && cv.width === W) return
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  const x = cv.getContext("2d"); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H)
  // A plain progress line never suggests a drop we haven't analysed.
  if (!peaks?.length) {
    const y = Math.floor(H / 2), thick = Math.max(2, Math.round(3 * dpr))
    x.fillStyle = "rgba(247,244,239,.32)"; x.fillRect(0, y, W, thick)
    x.fillStyle = "#f7f4ef"; x.fillRect(0, y, p * W, thick)
    cv._wave = peaks; cv._drawn = sig
    return
  }
  const hs = bars(peaks, n)
  for (let i = 0; i < n; i++) {
    const X = i * step, done = i < played
    const up = Math.max(1, Math.round(hs[i] * (mid - 1))), dn = Math.max(1, Math.round(hs[i] * (H - mid - 2)))
    x.fillStyle = done ? "#f7f4ef" : "rgba(247,244,239,.32)"; x.fillRect(X, mid - up, bw, up)
    x.fillStyle = done ? "rgba(247,244,239,.38)" : "rgba(247,244,239,.12)"; x.fillRect(X, mid + Math.max(1, Math.round(dpr)), bw, dn)
  }
  if (scrub != null) { x.fillStyle = "#fff"; x.fillRect(Math.round(p * W) - Math.round(dpr), 0, Math.max(2, Math.round(2 * dpr)), H) }
  cv._wave = peaks; cv._drawn = sig
}

// Contrasto come SoundCloud: la musica masterizzata sta quasi sempre al massimo, e disegnata così
// è un muro tutto uguale. Si allarga la fascia in cui si muove davvero (dal 3° al 99° percentile)
// e si accentua la differenza: intro, break e drop diventano riconoscibili a colpo d'occhio.
const stretchCache = new WeakMap()
function stretch(peaks) {
  let f = stretchCache.get(peaks); if (f) return f
  const s = [...peaks].sort((a, b) => a - b), q = r => s[Math.min(s.length - 1, Math.floor(s.length * r))] || 0
  const hi = Math.max(1, q(0.99)), lo = Math.min(q(0.03), hi * 0.92) * 0.85
  f = hi - lo < 4 ? v => Math.min(1, v / hi) : v => { const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); return 0.1 + 0.9 * Math.pow(t, 1.35) }
  stretchCache.set(peaks, f); return f
}

// Ridisegna solo le onde cambiate (dati, larghezza, o tela azzerata da un aggiornamento della pagina):
// a ogni tocco LiveView aggiorna la pagina, e ridisegnarle tutte rallentava il telefono.
export function drawAll(root = document) {
  const dpr = devicePixelRatio || 1
  root.querySelectorAll("canvas[data-wave]").forEach(cv => {
    const w = cv.clientWidth; if (!w) return
    const p = cv.dataset.peaks || "", sig = `${w}|${dpr}|${cv.width}|${p}`
    if (cv._sig === sig && !peaksStore.has(cv.dataset.wave)) return
    try {
      const fresh = peaksStore.get(cv.dataset.wave)
      const peaks = fresh || (cv._parsed && cv._parsedFrom === p ? cv._parsed : (cv._parsed = decodePeaks(p)))
      cv._parsedFrom = p
      drawWave(cv, peaks, cv._prog || 0); cv._sig = `${w}|${dpr}|${cv.width}|${p}`
    } catch (_) {}
  })
}
