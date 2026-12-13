// A2N service worker: rende l'app installabile e mostra le notifiche push.
// Non mette in cache le pagine: A2N vuole sempre i dati freschi.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()))
self.addEventListener("fetch", () => {})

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
