// Dall'elenco alla serata e ritorno: la fila di copertine toccata va al suo posto e il resto cambia sotto.
// È una View Transition (iPhone da iOS 18, Safari, Chrome): dove manca la pagina cambia e basta.
import {$, RM} from "./ui"

const root = document.documentElement, crateOf = path => /^\/crate\/([\w-]+)$/.exec(path)?.[1]
let strip = null, crate = null, held = null, popped = -1e3

// Lo swipe per tornare indietro ha già il suo movimento, quello del telefono: qui non se ne aggiunge un altro
addEventListener("popstate", () => { popped = performance.now() })

const inPage = () => $("#strip"), inList = () => $(`.evening > .go[href="/crate/${crate}"]`)?.parentElement.querySelector(".strip")

// Appena si tocca: resta accesa solo la fila che sta per partire (.leaving, a2n.css)
export function leaving(to) {
  stay()
  if (!document.startViewTransition || RM() || performance.now() - popped < 100) return
  const here = location.pathname
  if (here === "/crate" && crateOf(to)) { crate = crateOf(to); strip = inList() }
  else if (to === "/crate" && crateOf(here)) { crate = crateOf(here); strip = inPage() }
  if (!strip?.clientWidth) { strip = null; return }
  strip.classList.add("flying"); root.classList.add("leaving")
}
export function stay() {
  strip?.classList.remove("flying"); strip = null
  root.classList.remove("leaving")
}

// LiveView consegna qui ogni aggiornamento della pagina e li vuole partiti nell'ordine: quelli che arrivano mentre il
// browser fotografa la pagina vecchia aspettano il loro turno. Dopo un tocco il primo che arriva è la pagina nuova.
export function patching(start) {
  if (held) return void held.push(start)
  if (!strip?.isConnected) return start()
  const other = strip.id === "strip" ? inList : inPage
  held = []; root.classList.add("crossing")
  document.startViewTransition(() => {
    stay()
    const rest = held; held = null
    start(); other()?.classList.add("flying"); root.classList.add("landing")
    for (const next of rest) next()
  }).finished.catch(() => {}).then(() => { root.classList.remove("crossing", "landing"); $(".flying")?.classList.remove("flying") })
}
