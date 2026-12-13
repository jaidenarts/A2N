// Forma d'onda a barre, come nel prototipo: parte fatta piena, resto al 30%.
export function drawWave(cv, peaks, prog) {
  if (!cv || !peaks || !peaks.length) return
  const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w) return
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
  const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h)
  const bw = 2, gap = 1.5, n = Math.floor(w / (bw + gap)), mid = h * 0.64
  for (let i = 0; i < n; i++) {
    const v = (peaks[Math.floor(i / n * peaks.length)] || 0) / 100, X = i * (bw + gap)
    const up = Math.max(1, v * (mid - 2)), dn = Math.max(1, v * (h - mid - 1) * 0.85), done = i / n < (prog || 0)
    x.fillStyle = done ? "#f7f4ef" : "rgba(247,244,239,.30)"; x.fillRect(X, mid - up, bw, up)
    x.fillStyle = done ? "rgba(247,244,239,.45)" : "rgba(247,244,239,.12)"; x.fillRect(X, mid + 1.5, bw, dn)
  }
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
