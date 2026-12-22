// A2N — avvio del client. Il resto sta in assets/js/a2n/.
import "phoenix_html"
import {Socket} from "phoenix"
import {LiveSocket} from "phoenix_live_view"
import {hooks as colocatedHooks} from "phoenix-colocated/a2n"
import topbar from "../vendor/topbar"
import {leaving, patching, stay} from "./a2n/crossing"
import {Page, Search, splash} from "./a2n/hooks"
import {isPlaying} from "./a2n/player"
import {toast} from "./a2n/ui"

// Caricamento diretto nel bucket con un URL firmato (PUT): il file non passa dal server
const Uploaders = {
  S3Put(entries, onViewError) {
    entries.forEach(entry => {
      const xhr = new XMLHttpRequest()
      onViewError(() => xhr.abort())
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? entry.progress(100) : entry.error())
      xhr.onerror = () => entry.error()
      xhr.upload.addEventListener("progress", e => {
        if (e.lengthComputable) { const p = Math.round((e.loaded / e.total) * 100); if (p < 100) entry.progress(p) }
      })
      xhr.open("PUT", entry.meta.url, true)
      xhr.setRequestHeader("content-type", entry.file.type || "application/octet-stream")
      xhr.send(entry.file)
    })
  },
}

const csrfToken = document.querySelector("meta[name='csrf-token']").getAttribute("content")
const liveSocket = new LiveSocket("/live", Socket, {
  longPollFallbackMs: 2500,
  params: {_csrf_token: csrfToken},
  hooks: {...colocatedHooks, Page, Search},
  uploaders: Uploaders,
  dom: {onDocumentPatch: patching}, // la fila che vola dall'elenco alla serata
})

topbar.config({barColors: {0: "#f7f4ef"}, barThickness: 2, shadowBlur: 0})
// Cambio di sezione: la pagina vecchia si attenua subito (entro un decimo di secondo si vede che il
// tocco è stato preso) e la barra in alto parte prima. Senza, fino a 300 ms non cambiava niente
// oltre all'icona, e veniva da toccare di nuovo.
let navTo = null, navTimer = null
const navDone = () => { navTo = null; clearTimeout(navTimer); document.documentElement.classList.remove("nav-go"); stay() }
window.addEventListener("phx:page-loading-start", info => {
  const section = info.detail?.kind === "redirect"
  if (section) {
    try { navTo = new URL(info.detail.to, location.href).pathname } catch (_) { navTo = null }
    leaving(navTo)
    document.documentElement.classList.add("nav-go")
    clearTimeout(navTimer); navTimer = setTimeout(navDone, 8000)
  }
  topbar.show(section ? 100 : 300)
})
window.addEventListener("phx:page-loading-stop", _info => { navDone(); topbar.hide() })
// Un secondo tocco sulla stessa sezione mentre sta arrivando non la fa ripartire da capo
document.addEventListener("click", e => {
  const a = navTo && e.target instanceof Element && e.target.closest(".tabs a, .nav a")
  if (a && new URL(a.href, location.href).pathname === navTo) { e.preventDefault(); e.stopPropagation() }
}, true)

// Nuova versione dell'app (il server lo dice da A2NWeb.Nav): si ricarica la pagina, così CSS e JS
// tornano uguali al markup. Il service worker, se la stessa pagina si ricarica entro 15 secondi,
// aspetta la rete invece della copia salvata. Mai mentre suona un brano (si fermerebbe), e al massimo
// una volta ogni 30 secondi, così una copia vecchia ostinata non fa girare la pagina in tondo.
let updateToastShown = false
const updateToast = msg => { if (!updateToastShown) { updateToastShown = true; toast(msg) } }
window.addEventListener("phx:static-changed", () => {
  let last = 0
  try { last = +(sessionStorage.getItem("a2n-update-reload") || 0) } catch (_) {}
  if (isPlaying()) return updateToast("A2N è stata aggiornata: ricarica la pagina quando finisci di ascoltare")
  if (Date.now() - last < 30000) return updateToast("A2N è stata aggiornata: ricarica la pagina")
  try { sessionStorage.setItem("a2n-update-reload", String(Date.now())) } catch (_) {}
  location.reload()
})

// Senza connessione le pagine già aperte si leggono e i brani già partiti continuano, ma non si può cambiare niente: si dice.
// Non subito, sennò un passaggio da Wi-Fi a 4G farebbe lampeggiare avvisi
let netTimer = null
const netBar = document.getElementById("net")
function net(message, wait) {
  clearTimeout(netTimer)
  if (!message) { netBar.hidden = true; return }
  netTimer = setTimeout(() => {
    netBar.textContent = navigator.onLine === false ? "Sei offline: per ora non puoi cambiare niente." : message
    netBar.hidden = false
  }, wait)
}
const socket = liveSocket.getSocket()
socket.onOpen(() => net())
socket.onError(() => { if (netBar.hidden) net("Il server non risponde. Riprovo da solo.", 1500) })
addEventListener("offline", () => net("Sei offline: per ora non puoi cambiare niente.", 1500))
// Se è tornata prima che il collegamento cadesse, non c'è nessuna riapertura a togliere l'avviso
addEventListener("online", () => { if (socket.isConnected()) net() })
// Una pagina aperta dalla memoria si vede subito: se la rete non arriva, dopo un po' va detto
if (document.querySelector("[data-phx-main]")) net("Mi sto collegando…", 4000)

liveSocket.connect()
window.liveSocket = liveSocket

splash()

// App installabile (PWA) e notifiche push
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}))
}
