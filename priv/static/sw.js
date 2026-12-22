// A2N service worker: app installabile, notifiche push e avvio immediato.
//
// - Grafica dell'app (CSS, JS, icone, font): dalla memoria del telefono, sempre (i nomi cambiano a
//   ogni versione, quindi non diventano mai vecchi).
// - Copertine (/cover/…, /crate-cover/…): dalla memoria, scaricate una volta sola; si vedono anche offline
//   e restano anche quando cambia la versione dell'app.
// - Pagine: si mostra subito l'ultima versione salvata e intanto si scarica quella nuova. Appena la
//   pagina si collega, LiveView la aggiorna con i dati freschi: l'app si apre all'istante anche con
//   poco segnale. Se la copia è più vecchia di 3 giorni si aspetta la rete.
//   Senza rete, una pagina mai aperta prima dice cosa si può fare, invece dell'errore del browser.
// - Uscendo (Esci) la memoria delle pagine e delle copertine si svuota.
// Non passano di qui: audio, download, ZIP, caricamenti e la connessione in tempo reale.
const V = "v5"
// Le copertine non hanno versione: il loro indirizzo cambia solo se cambia l'immagine, quindi restano
// valide fra un aggiornamento e l'altro (prima ogni cambio di V le buttava tutte e si riscaricavano)
const STATIC = `a2n-static-${V}`, COVERS = "a2n-covers", PAGES = `a2n-pages-${V}`
const KEEP = [STATIC, COVERS, PAGES]
// Una copertina ha tre misure (elenchi, fila e lettore, a tutto schermo): 300 brani aperti tutti sono 900 file
const MAX_COVERS = 900, MAX_PAGES = 30, PAGE_MAX_AGE = 3 * 24 * 3600 * 1000

self.addEventListener("install", event => {
  // Dove il browser lo permette (Chrome), l'audio e i file del bucket vanno dritti in rete senza
  // nemmeno passare di qui: nessun ritardo sullo streaming dei brani
  try {
    if (event.addRoutes) event.addRoutes([
      {condition: {requestDestination: "audio"}, source: "network"},
      {condition: {requestDestination: "video"}, source: "network"},
    ])
  } catch (_) {}
  self.skipWaiting()
})
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("a2n-") && !KEEP.includes(k)) await caches.delete(k)
  await self.clients.claim()
})()))

const SKIP = /^\/(live|download|files|auth|sign-in|sign-out|crate\/[^/]+\/(export\.zip|playlist\.m3u8)|phoenix|dev)/

self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Uscita: si svuota la memoria di pagine e copertine (sono dati dell'account)
  if (url.pathname === "/sign-out") { event.waitUntil(Promise.all([caches.delete(PAGES), caches.delete(COVERS)])); return }
  if (req.method !== "GET" || SKIP.test(url.pathname)) return

  if (/^\/(assets|images|fonts)\//.test(url.pathname) || url.pathname === "/manifest.webmanifest") {
    event.respondWith(cacheFirst(event, STATIC, req, 80))
  } else if (/^\/(crate-)?cover\//.test(url.pathname)) {
    event.respondWith(cacheFirst(event, COVERS, req, MAX_COVERS))
  } else if (req.mode === "navigate") {
    event.respondWith(page(event, req))
  }
})

// Risposta subito, salvataggio dopo: la copertina non aspetta la scrittura nella cache (né la potatura)
async function cacheFirst(event, name, req, max) {
  const cache = await caches.open(name)
  const hit = await cache.match(req)
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok && res.type === "basic") {
    event.waitUntil(cache.put(req, res.clone()).then(() => max && trimSoon(cache, name, max)).catch(() => {}))
  }
  return res
}

// La potatura legge tutte le chiavi: una volta sola dopo una raffica di salvataggi, non a ogni copertina.
// Ogni salvataggio sposta in avanti la stessa potatura; tutti aspettano quella (che poi finisce).
const trims = {}
function trimSoon(cache, name, max) {
  let t = trims[name]
  if (!t) {
    t = trims[name] = {}
    t.done = new Promise(res => { t.run = () => { delete trims[name]; trim(cache, max).then(res, res) } })
  }
  clearTimeout(t.timer)
  t.timer = setTimeout(t.run, 1500)
  return t.done
}

const servedStale = new Map()
async function page(event, req) {
  const cache = await caches.open(PAGES)
  const key = new Request(new URL(req.url).pathname)
  const hit = await cache.match(key)
  const fresh = fetch(req).then(async res => {
    const html = (res.headers.get("content-type") || "").includes("text/html")
    if (res.ok && !res.redirected && res.type === "basic" && html) {
      const body = await res.clone().blob()
      const headers = new Headers(res.headers); headers.set("x-a2n-saved", String(Date.now()))
      await cache.put(key, new Response(body, {status: 200, headers}))
      trim(cache, MAX_PAGES)
    } else if (res.redirected || res.status >= 400) {
      await cache.delete(key) // es. sessione scaduta: niente copie vecchie di quella pagina
    }
    return res
  })
  // Se la stessa pagina si ricarica subito dopo una copia salvata (es. nuova versione dell'app),
  // stavolta si aspetta la rete: niente giri di ricariche con la copia vecchia
  const path = key.url, again = Date.now() - (servedStale.get(path) || 0) < 15000
  if (hit && !again && Date.now() - Number(hit.headers.get("x-a2n-saved") || 0) < PAGE_MAX_AGE) {
    servedStale.set(path, Date.now())
    event.waitUntil(fresh.catch(() => {}))
    return hit
  }
  try { return await fresh } catch (_) { return hit || offline(cache) }
}

// In un'app installata non c'è il tasto Indietro: l'errore del browser sarebbe un vicolo cieco. Questa pagina usa il foglio di
// stile già in memoria, porta alla libreria se è salvata e si ricarica da sola quando torna la rete.
async function offline(pages) {
  const css = (await (await caches.open(STATIC)).keys()).map(r => r.url).filter(u => /\/assets\/css\/app[^/]*\.css/.test(u)).pop()
  const library = await pages.match("/")
  return new Response(`<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>Sei offline · A2N</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark">
<style>html{background:#101012;color:#f7f4ef;font-family:system-ui}</style>${css ? `<link rel="stylesheet" href="${css}">` : ""}</head>
<body><main class="page"><div class="empty"><h1>Sei offline</h1>
<p>Questa pagina non l’hai ancora aperta su questo dispositivo. Appena torna la rete si carica da sola.</p>
<div class="acts"><a class="cta" href="">Riprova</a>${library ? `<a class="ghost" href="/">Vai alla libreria</a>` : ""}</div></div></main>
<script>addEventListener("online", () => location.reload())</script></body></html>`,
    {status: 503, headers: {"content-type": "text/html; charset=utf-8"}})
}

async function trim(cache, max) {
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}

self.addEventListener("push", event => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (_) { data = {title: "A2N", body: event.data && event.data.text()} }
  event.waitUntil(self.registration.showNotification(data.title || "A2N", {
    body: data.body || "",
    tag: data.tag,
    icon: "/images/icon-192.png",
    badge: "/images/icon-192.png",
    data: {url: data.url || "/"},
  }))
})

self.addEventListener("notificationclick", event => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || "/"
  event.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(list => {
    for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus() } }
    return self.clients.openWindow(url)
  }))
})
