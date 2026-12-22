// Dall'elenco alla serata e ritorno: la fila di copertine toccata va al suo posto, il resto della pagina cambia sotto.
// Vola una copia, messa sopra la pagina appena si tocca: quando arrivano i dati è già disegnata. (Con una View Transition, o
// spostando la fila vera, Safari per qualche fotogramma non disegna le copertine.) La pagina nuova si può toccare subito.
import {$, $$, RM} from "./ui"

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
  copy = strip.cloneNode(true)
  copy.className = "strip copy"; copy.inert = true
  for (const e of [copy, ...$$("[id]", copy)]) e.removeAttribute("id")
  for (const e of $$(".back,.play", copy)) e.remove()
  for (const img of $$("img", copy)) { img.loading = "eager"; img.decoding = "sync" }
  copy.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`
  document.body.append(copy)
  // Con la rete lenta si può scorrere ancora: la copia non seguirebbe la lista, meglio niente volo
  $("#main").addEventListener("scroll", stay, {once: true, passive: true})
}
export function stay() { copy?.remove(); copy = null }

// LiveView passa di qui prima di ogni aggiornamento della pagina: dopo un tocco il primo che arriva è la pagina nuova
export function patching(start) {
  const c = copy
  if (!c) return start()
  copy = null; start()
  const now = landing(), from = c.getBoundingClientRect(), to = now?.getBoundingClientRect()
  if (!to?.width) return c.remove()
  // La copia e la fila nuova fanno la stessa strada una sull'altra, poi la copia si dissolve: hanno altezze diverse, e le
  // copertine tagliate in modo diverso
  const y = to.top - from.top, grow = to.height / from.height, timing = {duration: 320, easing: "cubic-bezier(.32,.72,0,1)", fill: "both"}
  now.classList.add("flying"); root.classList.add("landing")
  const move = now.animate([{transform: `translateY(${-y}px) scaleY(${1 / grow})`}, {transform: "none"}], timing)
  c.animate([{transform: "none"}, {transform: `translateY(${y}px) scaleY(${grow})`}], timing)
  c.animate([{opacity: 1}, {opacity: 1, offset: .4}, {opacity: 0}], {duration: 320, fill: "both"})
  move.finished.catch(() => {}).then(() => { root.classList.remove("landing"); now.classList.remove("flying"); move.cancel(); c.remove() })
}
