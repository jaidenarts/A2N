// I colori che una copertina dà al lettore. La tinta è [croma, angolo, chiarezza] in OKLCH, presa dai pixel al
// caricamento (tintOf in tags.js). Chiarezze fisse: cambia solo la tinta, così il contrasto non dipende dalla foto.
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

// Senza copertina si vede la foto del duo, che è del blu di A2N
const DUO = [.19, 4.6, .32]
export const tintOf = t => t.tint || (t.cover ? null : DUO)

// Il fondo del lettore: sempre scuro uguale. Con una copertina in bianco e nero resta neutro
export const deep = tint => colored(tint) ? hex(.225, Math.min(.065, tint[0] * .6), tint[1]) : "#1b1b1e"
// I bassi, il conto alla rovescia, il titolo in ascolto: sempre chiaro uguale
export const vivid = tint => colored(tint) ? hex(.8, Math.min(.15, Math.max(.085, tint[0] * 1.15)), tint[1]) : "#f7f4ef"
// Quanto schiarire le voci ritagliate nella foto: su una foto nera sparirebbero
export const veil = tint => +Math.min(.34, Math.max(.1, .36 - .4 * (tint ? tint[2] : .5))).toFixed(3)
