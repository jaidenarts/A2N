// Pezzi d'interfaccia condivisi: avvisi brevi, finestre, menu e fogli dal basso, e le parole con cui si scrive un brano.

export const $ = (s, r = document) => r.querySelector(s)
export const $$ = (s, r = document) => [...r.querySelectorAll(s)]
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]))
export const use = (id, cls = "") => `<svg${cls ? ` class="${cls}"` : ""} aria-hidden="true"><use href="#${id}"/></svg>`
export const fmt = s => { s = Math.max(0, s || 0); return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0") }
// Una sola MediaQueryList per tipo (prima se ne creava una nuova a ogni chiamata, anche 60 volte al secondo)
// Come nel CSS: basso vuol dire telefono in orizzontale, che può essere più largo di 860
const mqPhone = matchMedia("(max-width:860px),(max-height:500px)"), mqRM = matchMedia("(prefers-reduced-motion: reduce)")
export const isPhone = () => mqPhone.matches
// Dove c'è più larghezza che altezza (Mac, iPad, telefono in orizzontale) il brano si apre in due colonne, altrove è una card.
// Le stesse soglie di player.css
export const roomy = matchMedia("(min-width:861px),(min-width:600px) and (max-height:500px)")
export const RM = () => mqRM.matches

export function toast(m) {
  const box = $("#toasts"); if (!box) return
  // Lo stesso avviso già a schermo non si ripete in pila: resta lì un po' di più
  const same = [...box.children].find(t => t.textContent === m && !t.classList.contains("out"))
  if (same) { clearTimeout(same._t); same._t = setTimeout(() => dismiss(same), 2600); return }
  while (box.children.length > 1) box.firstChild.remove()
  const el = document.createElement("div"); el.className = "toast"; el.textContent = m; box.append(el)
  el._t = setTimeout(() => dismiss(el), 2600)
}
function dismiss(el) { el.classList.add("out"); setTimeout(() => el.remove(), 220) }

// Si può chiudere a metà dell'entrata: l'uscita parte da ciò che si vede in quel momento
function exitLayer(panel, scrim, done) {
  if (panel.classList.contains("out")) return
  const remove = () => { panel.remove(); scrim?.remove(); done?.() }
  if (RM() || !panel.getAnimations) return remove()
  const layers = scrim ? [panel, scrim] : [panel]
  for (const layer of layers) {
    const {opacity, transform} = getComputedStyle(layer)
    layer.style.setProperty("--exit-opacity", opacity)
    layer.style.setProperty("--exit-transform", transform)
    layer.classList.add("out")
  }
  panel.inert = true
  return Promise.allSettled(layers.flatMap(layer => layer.getAnimations().map(a => a.finished))).then(remove)
}

const backdrop = close => { const s = document.createElement("div"); s.className = "scrim"; s.onclick = close; document.body.append(s); return s }
// Tab e Maiusc+Tab girano dentro la finestra aperta, non nella pagina sotto
function trapTab(e, root) {
  if (e.key !== "Tab") return
  const all = $$("a[href],button:not(:disabled),input,select,textarea,summary,[tabindex='0']", root).filter(x => x.offsetParent), first = all[0], last = all.at(-1)
  if (!first) return e.preventDefault()
  if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}

// `from`: chi l'ha aperta, dove torna il fuoco (in Safari un pulsante toccato non lo prende da sé). `back`: con Esc, prima di
// chiudere, prova a tornare indietro dentro la finestra; dice se l'ha fatto
export function modal(html, onReady, cls = "", {from, back} = {}) {
  const prev = from || document.activeElement
  const m = document.createElement("div"); m.className = `modal ${cls}`; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.tabIndex = -1; m.innerHTML = html
  const title = $("h2", m); if (title) { title.id ||= "modal-t"; m.setAttribute("aria-labelledby", title.id) }
  const close = () => exitLayer(m, scrim, () => {
    if (prev?.isConnected && (document.activeElement === document.body || !document.activeElement)) prev.focus({preventScroll: true})
  })
  const scrim = backdrop(close)
  document.body.append(m)
  m.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); if (!back?.(m)) close() } else trapTab(e, m) })
  onReady(m, close)
  // Sul telefono il fuoco va sulla finestra e non sul primo campo: la tastiera non si apre da sola
  if (!m.contains(document.activeElement)) m.focus({preventScroll: true})
}
// Un foglio di sola lettura (cosa viene dopo): dal basso sul telefono, al centro sul computer
export const sheet = (html, onReady) => modal(`${html}<div class="row-b"><button type="button" class="ghost" data-x>Chiudi</button></div>`, (m, close) => { $("[data-x]", m).onclick = close; onReady(m, close) }, "low")

let openMenuEl = null, menuAnchor = null, leavingSheet = null
export const afterMenu = action => () => {
  const pending = leavingSheet
  if (!pending) return action()
  pending.then(() => { if (pending === leavingSheet && !openMenuEl) action() })
}
export function closeMenu(instant) {
  if (instant) leavingSheet = null
  const m = openMenuEl; if (!m) return
  openMenuEl = null; document.removeEventListener("pointerdown", outside, true)
  if (menuAnchor) { menuAnchor.setAttribute("aria-expanded", "false"); menuAnchor = null }
  const scrim = m._scrim
  if (instant) { m.remove(); scrim?.remove(); return }
  const exit = exitLayer(m, scrim)
  leavingSheet = scrim ? exit : null
}
function outside(e) { if (openMenuEl && !openMenuEl.contains(e.target) && !(menuAnchor && menuAnchor.contains(e.target))) closeMenu() }

// Sul computer si apre accanto al pulsante, dalla parte dove c'è posto
function beside(m, anchor, end) {
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight
  const right = end || r.left + mw > innerWidth - 10, above = r.bottom + mh + 8 > innerHeight - 10
  m.style.left = (right ? Math.max(10, r.right - mw) : r.left) + "px"
  m.style.top = (above ? Math.max(10, r.top - mh - 6) : r.bottom + 6) + "px"
  m.style.setProperty("--to", `${above ? "bottom" : "top"} ${right ? "right" : "left"}`)
}
function opened(m, anchor) {
  openMenuEl = m; menuAnchor = anchor; anchor.setAttribute("aria-expanded", "true")
  document.addEventListener("pointerdown", outside, true)
}
// Un riquadro con dentro altro che un menu, sul computer: si apre e si chiude come un menu
export function openPop(anchor, title, fill) {
  if (menuAnchor === anchor && openMenuEl) return closeMenu()
  closeMenu(true)
  const m = document.createElement("div"); m.className = "pop"; m.tabIndex = -1; m.innerHTML = `<h2>${esc(title)}</h2>`
  m.setAttribute("role", "dialog"); m.setAttribute("aria-label", title)
  fill(m); document.body.append(m); beside(m, anchor, true)
  m.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); closeMenu(); anchor.focus({preventScroll: true}) } })
  opened(m, anchor); m.focus({preventScroll: true, focusVisible: false})
}

// items: [{label, icon?, on?, danger?, run?}] | "-" ; un item senza run è un'etichetta
export function openMenu(anchor, items, head = "") {
  if (menuAnchor === anchor && openMenuEl) return closeMenu()
  closeMenu(true)
  const acts = items.filter(x => x !== "-" && x.run)
  const html = items.map(it => it === "-" ? "<hr>" : !it.run ? `<div class="lbl">${esc(it.label)}</div>` :
    `<button role="menuitem" class="${it.on ? "on" : ""} ${it.danger ? "dz" : ""}">${it.icon ? use(it.icon) : ""}<span>${esc(it.label)}</span>${it.on ? use("check") : ""}</button>`).join("")
  const m = document.createElement("div"); m.setAttribute("role", "menu")
  if (isPhone()) {
    m._scrim = backdrop(() => closeMenu())
    m.className = "sheet"; m.innerHTML = head + html
    document.body.append(m)
  } else {
    m.className = "menu"; m.innerHTML = html; document.body.append(m); beside(m, anchor)
  }
  const btns = $$("button", m)
  btns.forEach((b, i) => { b.onclick = e => { closeMenu(); acts[i].run(e) } })
  m.addEventListener("keydown", e => {
    const i = btns.indexOf(document.activeElement)
    if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length].focus() }
    if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus() }
    if (e.key === "Escape") { e.stopPropagation(); closeMenu(); anchor.focus({preventScroll: true}) }
    if (e.key === "Tab") closeMenu()
  })
  opened(m, anchor)
  btns[0]?.focus({preventScroll: true, focusVisible: false})
}

// Le tendine non restano aperte mentre si scorre
document.addEventListener("scroll", () => { if (openMenuEl && !openMenuEl.classList.contains("sheet")) closeMenu() }, {passive: true, capture: true})
addEventListener("resize", () => { if (openMenuEl && !openMenuEl.classList.contains("sheet") && isPhone()) closeMenu(true) })

// Giorno della serata: il campo è invisibile sopra la scritta. Sul telefono il tocco apre già il
// selettore; sul computer un clic lo mette solo a fuoco, quindi lo apriamo noi.
document.addEventListener("click", e => {
  const input = e.target instanceof Element && e.target.closest("input[data-datepick]")
  if (input && typeof input.showPicker === "function") { try { input.showPicker() } catch (_) {} }
})

// Copertina che non arriva (file sparito dal bucket): la foto del duo, come per i brani senza copertina,
// invece dell'icona dell'immagine rotta. "error" non risale: si ascolta in cattura.
const coverFallback = img => {
  img.parentElement.classList.add("fb")
  img.remove()
}
document.addEventListener("error", e => {
  if (e.target instanceof HTMLImageElement && e.target.parentElement?.classList.contains("cover")) coverFallback(e.target)
}, true)
// Le prime copertine partono col primo HTML e possono fallire prima che questo script ci sia
addEventListener("phx:page-loading-stop", () => {
  document.querySelectorAll(".cover>img").forEach(img => { if (img.complete && img.naturalWidth === 0) coverFallback(img) })
})

// ---- Come si scrive un brano ----
export const TYPES = [
  {id: "original", label: "Originale"}, {id: "edit", label: "Edit"}, {id: "remix", label: "Remix"},
  {id: "mashup", label: "Mashup"}, {id: "bootleg", label: "Bootleg"}, {id: "tool", label: "Tool"},
]
export const T = Object.fromEntries(TYPES.map(t => [t.id, t]))

// Miniatura da 256 px nelle righe, "mid" (600) dove la copertina è grande
export const coverUrl = t => t?.cover || t?.thumb || null
export function coverHtml(t, size) {
  const src = size === "mid" ? coverUrl(t) : t?.thumb || t?.cover
  return src ? `<span class="cover"><img src="${src}" alt="" loading="lazy" decoding="async"></span>`
    : `<span class="cover fb" style="--fp:${t?.fp || "50% 50%"}"></span>`
}
// Una copertina pronta da mostrare: niente attese, si disegna insieme al resto
export function still(t, size) {
  const box = document.createElement("template"); box.innerHTML = coverHtml(t, size)
  const c = box.content.firstElementChild, img = $("img", c)
  if (img) { img.loading = "eager"; img.decoding = "sync" }
  return c
}
// Il titolo in due parti, come A2NWeb.Present.split_title: il nome, e la versione che si legge ma pesa meno.
// Il BPM scritto nel titolo si toglie se c'è già fra i dati.
export function titleHtml(t, alone) {
  const title = (t.bpm && t.title.replace(/\s*\(?\b\d{2,3}\s?bpm\)?/i, "").trim()) || t.title, m = /^(.+?)\s+((?:\(|\[|- ).*)$/.exec(title)
  return m ? `${esc(m[1])} <i>${esc(alone ? m[2].replace(/^- /, "") : m[2])}</i>` : esc(title)
}
export const typeLine = t => `${t.type && t.type !== "original" && T[t.type] ? `<span class="ty ty-${t.type}">${T[t.type].label}</span>` : ""}${esc(t.artist || "Artista non scritto")}`
export const figures = t => `${t.bpm ? `<span>${t.bpm} BPM</span>` : ""}${t.key ? `<span>${esc(t.key)}</span>` : ""}`

export const sheetHead = t => `<div class="head">${coverHtml(t)}<div class="tx"><p class="tt">${titleHtml(t)}</p><p class="ar">${typeLine(t)}</p></div></div>`

export function trackOf(el) {
  const row = el.closest("[data-track]")
  if (!row) return null
  try { return JSON.parse(row.dataset.track) } catch (_) { return null }
}

// ---- Mix: ruota Camelot e BPM (stesse regole di A2N.Library.Mix sul server) ----
export function parseKey(k) {
  const m = /^(\d{1,2})([AB])$/.exec(String(k || "").trim().toUpperCase())
  if (!m) return null
  const n = +m[1]
  return n >= 1 && n <= 12 ? {n, ring: m[2]} : null
}
// Le tonalità che reggono il passaggio: la stessa, la relativa e le due vicine sulla ruota
export function nearKeys(k) {
  const p = parseKey(k), wrap = n => (n + 11) % 12 + 1
  return p ? [`${wrap(p.n - 1)}${p.ring}`, `${p.n}${p.ring === "A" ? "B" : "A"}`, `${wrap(p.n + 1)}${p.ring}`] : []
}
// Differenza di BPM da mostrare: "stesso BPM", "+2 BPM", "−3 BPM", "mezzo tempo"
export function bpmDelta(a, b) {
  a = +a; b = +b
  if (!(a > 0 && b > 0)) return ""
  if (Math.abs(b * 2 - a) < Math.abs(b - a)) return "mezzo tempo"
  if (Math.abs(b / 2 - a) < Math.abs(b - a)) return "doppio tempo"
  const d = Math.round(b - a)
  return d === 0 ? "stesso BPM" : `${d > 0 ? "+" : "−"}${Math.abs(d)} BPM`
}
// Come suona il passaggio da `a` a `b`, con le stesse parole della scaletta (A2N.Library.Mix.transition):
// si accende solo ciò che crea il problema. Uno solo dei due va gestito ("warn"), tutti e due è un salto ("bad").
export function passage(a, b) {
  const x = parseKey(a.key), y = parseKey(b.key), far = x && y && x.n !== y.n && !(x.ring === y.ring && [1, 11].includes(Math.abs(x.n - y.n)))
  const near = a.bpm > 0 && b.bpm > 0 ? [b.bpm, b.bpm * 2, b.bpm / 2].reduce((m, v) => Math.abs(v - a.bpm) < Math.abs(m - a.bpm) ? v : m) : null
  const gap = near ? (near - a.bpm) / a.bpm : 0, shift = Math.abs(gap) > .06 && `${gap > 0 ? "+" : "−"}${Math.abs(Math.round(gap * 100))}%`
  return {level: ["", "warn", "bad"][(far ? 1 : 0) + (shift ? 1 : 0)], key: far ? `${b.key} lontana` : null, bpm: shift ? `BPM ${shift}` : null}
}
