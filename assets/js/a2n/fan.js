// Dove stanno le copertine di una serata mentre le scorri (covers.js le disegna)
const GAP = 1, NEAR = .17, FALL = .72

// I posti delle copertine al punto `f` della fila: 2 è la terza, 2,5 sta a metà fra la terza e la quarta. Quella grande è larga
// `big` (la prima `first`, se è la foto della serata), la vicina un sesto, poi ognuna un po' meno. La fila riempie sempre lo
// schermo: ai due capi quella grande sta sul bordo, in mezzo sta al centro.
export function fan(f, n, width, big, first = big) {
  const own = [], side = []
  let total = (n - 1) * GAP, sides = 0
  for (let j = 0; j < n; j++) {
    const d = Math.abs(j - f)
    own[j] = d < 1 ? (j ? big : first) * (1 - d) : 0
    side[j] = big * NEAR * (d < 1 ? d : FALL ** (d - 1))
    total += own[j] + side[j]; sides += side[j]
  }
  // Poche copertine: quelle strette si allargano fino al bordo
  const k = total < width && sides ? 1 + (width - total) / sides : 1, w = own.map((v, j) => v + side[j] * k), x = []
  const i = Math.min(n - 1, Math.floor(f)), t = f - i
  let left = 0, focus = 0
  for (let j = 0; j < n; j++) {
    x[j] = left
    if (j === i) focus += (left + w[j] / 2) * (1 - t)
    if (j === i + 1) focus += (left + w[j] / 2) * t
    left += w[j] + GAP
  }
  const shift = Math.min(0, Math.max(width - (left - GAP), width / 2 - focus))
  return {x: x.map(v => v + shift), w}
}
// Com'è appena disegnata dal server: le prime sedici tutte uguali, o la foto da sola
export function closed(n, width, poster) {
  const m = poster ? 1 : Math.min(n, 16), each = (width - (m - 1) * GAP) / m
  return {x: Array.from({length: n}, (_, j) => j < m ? j * (each + GAP) : width), w: Array.from({length: n}, (_, j) => j < m ? each : 0)}
}
// Mentre si apre: `t` va da 0, chiusa, a 1
export function between(a, b, t) {
  const mix = (from, to) => from.map((v, j) => v + (to[j] - v) * t)
  return t <= 0 ? a : t >= 1 ? b : {x: mix(a.x, b.x), w: mix(a.w, b.w)}
}
