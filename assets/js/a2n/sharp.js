// Nella Libreria del telefono, a copertine: larghe quasi mezzo schermo, le miniature da 256 punti sono sgranate. Restano loro a
// comparire per prime, e quelle vicine allo schermo passano a quella da 600 quando è pronta. Su una rete lenta no.
import {$, $$, trackOf} from "./ui"
import {slow} from "./covers"

let eye = null, seenIn = null
function sharpen(row) {
  const img = $(".cover>img", row), src = trackOf(row)?.cover; if (!img || !src || img.getAttribute("src") === src) return
  const sharp = new Image(); sharp.src = src
  sharp.decode().then(() => { if (img.isConnected && row.near) img.src = src }).catch(() => {})
}
// Dopo ogni aggiornamento della pagina: una riga che il server ridisegna torna alla miniatura
export function sharpCovers(on) {
  const main = $("#main")
  if (!on || slow() || seenIn !== main) { eye?.disconnect(); eye = null; for (const r of $$("#list .row")) r.near = undefined }
  if (!on || slow() || !main) return
  seenIn = main
  eye ||= new IntersectionObserver(all => { for (const {target, isIntersecting} of all) { target.near = isIntersecting; if (isIntersecting) sharpen(target) } }, {root: main, rootMargin: "300px 0px"})
  for (const r of $$("#list .row[data-track]")) { if (r.near === undefined) { r.near = false; eye.observe(r) } else if (r.near) sharpen(r) }
}
