// Dall'elenco alla serata e ritorno: la fila di copertine toccata va al suo posto, il resto della pagina cambia sotto.
// Vola una copia, messa sopra la pagina appena si tocca: quando arrivano i dati è già disegnata. (Con una View Transition, o
// spostando la fila vera, Safari per qualche fotogramma non disegna le copertine.) La pagina nuova si può toccare subito.
import {$, $$, RM} from "./ui"
import * as Player from "./player"
import {panel, POSTER, spot, still, through} from "./covers"

const root = document.documentElement, crateOf = path => /^\/crate\/([\w-]+)$/.exec(path)?.[1]
let copy = null, landing = null, popped = -1e3

// Lo swipe per tornare indietro ha già il suo movimento, quello del telefono: qui non se ne aggiunge un altro
addEventListener("popstate", () => { popped = performance.now() })

export function leaving(to) {
  stay()
  if (RM() || performance.now() - popped < 100) return
  const here = location.pathname, back = to === "/crate" && crateOf(here), crate = back || (here === "/crate" && crateOf(to))
  if (!crate) return
  const inPage = () => $("#strip"), inList = () => $(`.evening > .go[href="/crate/${crate}"]`)?.parentElement.querySelector(".strip")
  const strip = back ? inPage() : inList(), r = strip?.getBoundingClientRect()
  if (!r?.width) return
  landing = back ? inList : inPage
  // La foto che si aprirà grande si chiede adesso: all'arrivo è già nitida
  const big = $("[data-big]", strip)?.dataset.big; if (big) new Image().src = big
  copy = strip.cloneNode(true)
  copy.className = "strip copy"; copy.inert = true
  for (const e of [copy, ...$$("[id]", copy)]) e.removeAttribute("id")
  for (const e of $$(".back", copy)) e.remove()
  for (const img of $$("img", copy)) { img.loading = "eager"; img.decoding = "sync" }
  copy.style.cssText = `--open:${back ? 1 : 0};left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`
  document.body.append(copy)
  // Con la rete lenta si può scorrere ancora: la copia non seguirebbe la lista, meglio niente volo
  $("#main").addEventListener("scroll", stay, {once: true, passive: true})
}
export function stay() { copy?.remove(); copy = null }

// La foto scelta per la serata non è quadrata: si disegna tutta, anche dove il riquadro la taglierebbe, così rimpicciolendo lo copre
// ancora. Ritorna quanto va ingrandita: in un riquadro largo quanto lo schermo, o un po' meno se di fianco ha le copertine
function whole(img, wide, tall) {
  const fit = (w, h) => Math.max(w / img.naturalWidth, h / img.naturalHeight), k = fit(wide, tall), w = img.naturalWidth * k, h = img.naturalHeight * k
  img.style.cssText = `width:${w}px;height:${h}px;left:${(wide - w) / 2}px;top:${(tall - h) / 2}px`
  return (r, beside) => fit(beside ? wide - POSTER : wide, r.height) / k
}

// LiveView passa di qui prima di ogni aggiornamento della pagina: dopo un tocco il primo che arriva è la pagina nuova.
// La copia prende l'altezza della fila grande e si mostra com'era: ritagliata sopra e sotto, con le foto rimpicciolite. Poi va al
// suo posto aprendosi (o chiudendosi, al ritorno) e lì lascia vedere la fila nuova. Le foto crescono, non si stirano mai.
export function patching(start) {
  const c = copy
  if (!c) return start()
  copy = null
  const back = !!$(".flow", c), playing = Player.current()?.id
  const f = back ? spot() : Math.max(0, $$(".slat", c).findIndex(s => s.dataset.slat === playing))
  root.classList.add("landing")
  start()
  const now = landing(), from = c.getBoundingClientRect(), to = now?.getBoundingClientRect()
  if (!to?.width) { root.classList.remove("landing"); return c.remove() }
  const tall = Math.max(from.height, to.height), mix = (a, b, p) => a + (b - a) * p
  now.classList.add("flying")
  // Le copertine di fianco sono attenuate: col fondo pieno la pagina sotto non si intravede
  c.style.top = "0"; c.style.height = tall + "px"; c.style.background = "var(--bg)"
  // Nell'elenco una serata con la sua foto mostra solo quella: le copertine si aggiungono adesso, e le arrivano di fianco dal bordo
  const photo = $(".chosen", c), row = photo?.parentElement === c && !panel.matches && $(".poster", now)?.closest(".slats").cloneNode(true)
  if (row) {
    row.removeAttribute("id"); $(".poster", row).replaceChildren(photo)
    for (const img of $$("img", row)) img.decoding = "sync"
    c.append(row)
  }
  const spread = still(c, f), covers = $$(".cover", c), size = photo?.naturalWidth && whole(photo, to.width, tall), ends = size && [size(from, back), size(to, !!row)]
  through(c, (p, time) => {
    const h = mix(from.height, to.height, p), cut = (tall - h) / 2, open = back ? 1 - p : p
    c.style.transform = `translateY(${mix(from.top, to.top, p) - cut}px)`; c.style.clipPath = `inset(${cut}px 0)`
    c.style.setProperty("--open", open); spread(open)
    for (const e of covers) e.style.transform = `scale(${h / tall})`
    if (ends) photo.style.transform = `scale(${mix(...ends, p)})`
    // La fila nuova si scopre alla fine, con la copia già sopra. Prima non è mai del tutto invisibile, così Safari la disegna intanto
    now.style.opacity = time < .85 ? .01 : 1; c.style.opacity = Math.min(1, (1 - time) / .15)
  }).then(() => { root.classList.remove("landing"); now.classList.remove("flying"); now.style.opacity = ""; c.remove() })
}
