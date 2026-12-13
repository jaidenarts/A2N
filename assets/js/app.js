// A2N — avvio del client. Il resto sta in assets/js/a2n/.
import "phoenix_html"
import {Socket} from "phoenix"
import {LiveSocket} from "phoenix_live_view"
import {hooks as colocatedHooks} from "phoenix-colocated/a2n"
import topbar from "../vendor/topbar"
import {Page, Search, splash} from "./a2n/hooks"
import "./a2n/player"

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
})

topbar.config({barColors: {0: "#f7f4ef"}, shadowColor: "rgba(0, 0, 0, .3)"})
window.addEventListener("phx:page-loading-start", _info => topbar.show(300))
window.addEventListener("phx:page-loading-stop", _info => topbar.hide())

liveSocket.connect()
window.liveSocket = liveSocket

splash()

// App installabile (PWA) e notifiche push
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}))
}
