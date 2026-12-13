// Forma d'onda a barre sottili, come SoundCloud: sopra la linea l'onda, sotto il riflesso più basso.
// Ogni barra prende il massimo dei valori che copre (con pochi valori si interpola): nessun dettaglio perso.
// La parte già ascoltata è piena; mentre scorri col dito c'è una linea sottile sul punto preciso.
export function drawWave(cv, peaks, prog, scrub) {
  if (!cv || !peaks || !peaks.length) return
  const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w) return
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
  const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h)
  const bw = w > 520 ? 2.5 : 2, gap = 1, n = Math.max(1, Math.floor((w + gap) / (bw + gap))), mid = Math.round(h * 0.7)
  const L = peaks.length, scale = stretch(peaks), at = f => {
    // media sul tratto coperto dalla barra (il massimo appiattiva tutto), interpolata se i dati sono meno delle barre
    const a = f * L, b = (f + 1 / n) * L
    if (b - a >= 1) { let s = 0, c = 0; for (let k = Math.floor(a); k < Math.min(L, Math.ceil(b)); k++) { s += peaks[k] || 0; c++ } return scale(s / (c || 1)) }
    const i = Math.min(L - 1, Math.floor(a)), t = a - i
    return scale((peaks[i] || 0) * (1 - t) + (peaks[Math.min(L - 1, i + 1)] || 0) * t)
  }
  const p = Math.max(0, Math.min(1, scrub != null ? scrub : prog || 0))
  for (let i = 0; i < n; i++) {
    const f = i / n, v = at(f), X = i * (bw + gap), done = f < p
    const up = Math.max(1, v * (mid - 1)), dn = Math.max(1, v * (h - mid - 2))
    x.fillStyle = done ? "#f7f4ef" : "rgba(247,244,239,.32)"; x.fillRect(X, mid - up, bw, up)
    x.fillStyle = done ? "rgba(247,244,239,.38)" : "rgba(247,244,239,.12)"; x.fillRect(X, mid + 1, bw, dn)
  }
  if (scrub != null) { x.fillStyle = "#fff"; x.fillRect(Math.round(p * w) - 1, 0, 2, h) }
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
    const p = cv.dataset.peaks || "[]", sig = `${w}|${dpr}|${cv.width}|${p}`
    if (cv._sig === sig) return
    try { drawWave(cv, JSON.parse(p), cv._prog || 0); cv._sig = `${w}|${dpr}|${cv.width}|${p}` } catch (_) {}
  })
}
