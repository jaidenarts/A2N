// I colori che una copertina dà al lettore. La tinta è [croma, angolo, chiarezza] in OKLCH, presa dai pixel al caricamento.
// Chiarezze fisse: cambia solo la tinta, così il contrasto non dipende dalla foto.
const gamma = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055

// In sRGB non tutte le tinte arrivano alla stessa saturazione: si scende finché il colore esiste
function hex(L, C, H) {
  for (; ; C -= .004) {
    const a = Math.max(0, C) * Math.cos(H), b = Math.max(0, C) * Math.sin(H)
    const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3
    const rgb = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(gamma)
    if (C <= 0 || rgb.every(x => x > -.002 && x < 1.002)) return "#" + rgb.map(x => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, "0")).join("")
  }
}
const colored = tint => tint && tint[0] > 0

// Una tinta sola, presa dove la foto è davvero colorata: [croma, angolo, chiarezza media] in OKLCH. La croma è 0
// se la copertina è in bianco e nero.
export function measure(px) {
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, turn = 2 * Math.PI, N = 36
  const all = [], hist = new Float64Array(N)
  let light = 0
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = lin(px[i]), g = lin(px[i + 1]), b = lin(px[i + 2])
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
    const x = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, y = .0259040371 * l + .7827717662 * m - .808675766 * s
    const p = {L: .2104542553 * l + .793617785 * m - .0040720468 * s, C: Math.hypot(x, y), H: (Math.atan2(y, x) + turn) % turn}
    light += p.L; all.push(p)
    if (p.C > .035 && p.L > .1) hist[Math.floor(p.H / turn * N) % N] += p.C
  }
  light = +(light / (all.length || 1)).toFixed(3)
  const smooth = Array.from(hist, (v, i) => v + .7 * (hist[(i + 1) % N] + hist[(i + N - 1) % N])), center = (smooth.indexOf(Math.max(...smooth)) + .5) / N * turn
  const near = all.filter(p => p.C > .035 && p.L > .1 && Math.abs(((p.H - center + 1.5 * turn) % turn) - turn / 2) < turn / 12)
  if (near.length < all.length * .03 || !near.length) return [0, 0, light]
  let x = 0, y = 0
  for (const p of near) { x += p.C * Math.cos(p.H); y += p.C * Math.sin(p.H) }
  const chroma = near.map(p => p.C).sort((a, b) => a - b)[Math.floor(near.length * .75)]
  return [+chroma.toFixed(3), +((Math.atan2(y, x) + turn) % turn).toFixed(3), light]
}

// Un brano caricato prima del 22/12/2026 non ha la tinta salvata: si misura dalla miniatura, che è già sullo schermo
const measured = new Map()
export async function findTint(t) {
  const src = t.thumb || t.cover
  if (t.tint || !src || measured.has(t.id)) return false
  measured.set(t.id, null)
  const img = new Image(), c = document.createElement("canvas"), x = c.getContext("2d", {willReadFrequently: true})
  img.src = src; await img.decode()
  c.width = c.height = 32; x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, 32, 32)
  measured.set(t.id, measure(x.getImageData(0, 0, 32, 32).data))
  return true
}

// Senza copertina si vede la foto del duo, che è del blu di A2N
const DUO = [.19, 4.6, .32]
export const tintOf = t => t.tint || measured.get(t.id) || (t.cover ? null : DUO)

// Il fondo del lettore: sempre scuro uguale. Con una copertina in bianco e nero resta neutro
export const deep = tint => colored(tint) ? hex(.225, Math.min(.065, tint[0] * .6), tint[1]) : "#1b1b1e"
// I bassi, il conto alla rovescia, il titolo in ascolto: sempre chiaro uguale
export const vivid = tint => colored(tint) ? hex(.8, Math.min(.15, Math.max(.085, tint[0] * 1.15)), tint[1]) : "#f7f4ef"

// ---- La card del telefono ----
// Una copertina in bianco e nero non ha un colore da dare all'onda: lo dà chi ha caricato il brano (arancio e azzurro del brand book)
const PEOPLE = {"var(--nico)": measure([255, 122, 61, 255]), "var(--andrea)": measure([94, 162, 255, 255])}
const between = (low, v, high) => Math.min(high, Math.max(low, v))
// Il passato sull'onda va da `accent` in cima a `low` sull'asse, i suoi bassi sono `pale`; il fondo scende da `top` a `base`
export function stage(tint, person) {
  const [c, h] = colored(tint) ? tint : [0, 0], [pc, ph] = colored(tint) ? tint : PEOPLE[person] || PEOPLE["var(--nico)"]
  return {
    accent: hex(.74, between(.13, pc, .19), ph), low: hex(.66, between(.15, pc, .21), ph), pale: hex(.86, Math.min(pc * .5, .08), ph),
    top: hex(.33, Math.min(c * .45, .05), h), base: hex(.21, Math.min(c * .35, .03), h)
  }
}
