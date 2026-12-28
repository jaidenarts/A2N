// La foto che prosegue fuori dalla copertina, specchiata e molto sfocata: sotto nella card del telefono (card.js), di lato nella serata
// sul Mac (stage.js). Si disegna una volta, piccola, rimpicciolendo e ingrandendo a metà e a doppio. Così a ogni fotogramma non c'è
// niente da sfocare.
const echoes = new Map()
export async function echo(t, beside) {
  const src = t.thumb || t.cover || "/images/duo.jpg", key = beside ? `${src} beside` : src
  if (!echoes.has(key)) {
    const img = new Image(); img.src = src; await img.decode()
    // Un punto della tela vale circa 8 dello schermo. Sotto la copertina in alto resta un bordo vuoto: lì la luce nasce. Di lato no: la
    // foto intera, girata, tocca la copertina alla stessa altezza
    const W = beside ? 96 : 80, H = beside ? 48 : 60, top = beside ? 0 : 10, side = Math.min(img.naturalWidth, img.naturalHeight), left = (img.naturalWidth - side) / 2
    const draw = (w, h, from) => {
      const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = w; c.height = h; g.imageSmoothingQuality = "high"
      if (from !== img) g.drawImage(from, 0, 0, w, h)
      else if (beside) { g.translate(W, 0); g.scale(-1, 1); g.drawImage(img, left, (img.naturalHeight - side) / 2, side, side, 0, 0, W, H) }
      else { g.translate(0, H); g.scale(1, -1); g.drawImage(img, left, img.naturalHeight - side * .625, side, side * .625, 0, 0, W, H - top) }
      return c
    }
    let c = draw(W, H, img)
    for (const k of [2, 4, 8, 4, 2, 1]) c = draw(W / k, Math.round(H / k), c)
    echoes.set(key, `url(${c.toDataURL()})`)
    if (echoes.size > 60) echoes.delete(echoes.keys().next().value)
  }
  return echoes.get(key)
}
