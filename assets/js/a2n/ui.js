// Pezzi d'interfaccia condivisi, portati dal prototipo: notifiche brevi, finestre, menu e fogli dal basso.
// Motion: standard di Emil Kowalski (ease-out, sotto i 300 ms, popover a scale .96 dall'origine del pulsante).

export const $ = (s, r = document) => r.querySelector(s)
export const $$ = (s, r = document) => [...r.querySelectorAll(s)]
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]))
export const use = (id, cls = "") => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`
export const fmt = s => { s = Math.max(0, s || 0); return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0") }
// Una sola MediaQueryList per tipo (prima se ne creava una nuova a ogni chiamata, anche 60 volte al secondo)
const mqPhone = matchMedia("(max-width:860px)"), mqRM = matchMedia("(prefers-reduced-motion: reduce)")
export const isPhone = () => mqPhone.matches
export const RM = () => mqRM.matches

export function toast(m) {
  const box = $("#toasts"); if (!box) return
  // Lo stesso avviso già a schermo non si ripete in pila: resta lì un po' di più
  const same = [...box.children].find(t => t.textContent === m && !t.classList.contains("out"))
  if (same) { clearTimeout(same._t); same._t = setTimeout(() => dismiss(same), 2600); return }
  if (document.body.classList.contains("v-proposte")) box.replaceChildren()
  const el = document.createElement("div"); el.className = "toast"; el.textContent = m; box.append(el)
  el._t = setTimeout(() => dismiss(el), 2600)
}
function dismiss(el) { el.classList.add("out"); setTimeout(() => el.remove(), 260) }

// A fast dismissal can happen halfway through entry. Start at the visible frame.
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

export function modal(html, onReady) {
  const prev = document.activeElement
  const scrim = document.createElement("div"); scrim.className = "scrim"
  const m = document.createElement("div"); m.className = "modal"; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.innerHTML = html
  document.body.append(scrim, m)
  const close = () => exitLayer(m, scrim, () => {
    if (prev?.isConnected && document.activeElement === document.body) prev.focus({preventScroll: true})
  })
  scrim.onclick = close
  m.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); close() } })
  onReady(m, close)
}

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
  if (menuAnchor) { menuAnchor.setAttribute("aria-expanded", "false"); menuAnchor.closest(".row")?.classList.remove("menu-open"); menuAnchor = null }
  const scrim = m._scrim
  if (instant) { m.remove(); scrim?.remove(); return }
  const exit = exitLayer(m, scrim)
  leavingSheet = scrim ? exit : null
}
function outside(e) { if (openMenuEl && !openMenuEl.contains(e.target) && !(menuAnchor && menuAnchor.contains(e.target))) closeMenu() }

// items: [{label, icon?, tc?, on?, danger?, run?}] | "-" ; un item senza run è un'etichetta
export function openMenu(anchor, items, head = "") {
  if (menuAnchor === anchor && openMenuEl) return closeMenu()
  closeMenu(true)
  const acts = items.filter(x => x !== "-" && x.run)
  const html = items.map(it => it === "-" ? "<hr>" : !it.run ? `<div class="lbl">${esc(it.label)}</div>` :
    `<button role="menuitem" class="${it.on ? "on" : ""} ${it.danger ? "dz" : ""}" ${it.tc ? `style="--tc:${it.tc}"` : ""}>${it.tc ? "<i></i>" : it.icon ? use(it.icon) : ""}<span>${esc(it.label)}</span></button>`).join("")
  let m
  if (isPhone()) {
    const scrim = document.createElement("div"); scrim.className = "scrim"; scrim.onclick = () => closeMenu(); document.body.append(scrim)
    m = document.createElement("div"); m.className = "sheet"; m.setAttribute("role", "menu"); m._scrim = scrim
    m.innerHTML = `<div class="grab"></div>${head}${html.replaceAll('role="menuitem" class="', 'role="menuitem" class="item ')}`
    document.body.append(m)
  } else {
    m = document.createElement("div"); m.className = "menu"; m.setAttribute("role", "menu"); m.innerHTML = html; document.body.append(m)
    const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight
    const right = r.left + mw > innerWidth - 10, above = r.bottom + mh + 8 > innerHeight - 10
    m.style.left = (right ? Math.max(10, r.right - mw) : r.left) + "px"
    m.style.top = (above ? Math.max(10, r.top - mh - 6) : r.bottom + 6) + "px"
    m.style.setProperty("--to", `${above ? "bottom" : "top"} ${right ? "right" : "left"}`)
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
  openMenuEl = m; menuAnchor = anchor; anchor.setAttribute("aria-expanded", "true"); anchor.closest(".row")?.classList.add("menu-open")
  document.addEventListener("pointerdown", outside, true)
  btns[0] && btns[0].focus({preventScroll: true})
}
export const menuIsOpen = () => !!openMenuEl

// Le tendine non restano aperte mentre si scorre (bug del prototipo, sistemato)
document.addEventListener("scroll", () => { if (openMenuEl && !openMenuEl.classList.contains("sheet")) closeMenu() }, {passive: true, capture: true})
addEventListener("resize", () => { if (openMenuEl && !openMenuEl.classList.contains("sheet") && isPhone()) closeMenu(true) })

// Copertina che non arriva (file sparito dal bucket): la foto del duo, come per i brani senza copertina,
// invece dell'icona dell'immagine rotta. "error" non risale: si ascolta in cattura.
// Giorno della serata: il campo è invisibile sopra la pillola. Sul telefono il tocco apre già il
// selettore; sul computer un clic lo mette solo a fuoco, quindi lo apriamo noi.
document.addEventListener("click", e => {
  const input = e.target instanceof Element && e.target.closest("input[data-datepick]")
  if (input && typeof input.showPicker === "function") { try { input.showPicker() } catch (_) {} }
})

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

export const TYPES = [
  {id: "original", label: "Originale", plural: "Originali", c: "var(--t-original)"},
  {id: "edit", label: "Edit", plural: "Edit", c: "var(--t-edit)"},
  {id: "remix", label: "Remix", plural: "Remix", c: "var(--t-remix)"},
  {id: "mashup", label: "Mashup", plural: "Mashup", c: "var(--t-mashup)"},
  {id: "bootleg", label: "Bootleg", plural: "Bootleg", c: "var(--t-bootleg)"},
  {id: "tool", label: "Tool", plural: "Tool e acapella", c: "var(--t-tool)"},
]
export const T = Object.fromEntries(TYPES.map(t => [t.id, t]))

export function coverHtml(t, tag = "div") {
  return t && t.cover
    ? `<${tag} class="cover"><img src="${t.cover}" alt="" loading="lazy" decoding="async"></${tag}>`
    : `<${tag} class="cover fb" style="--fp:${(t && t.fp) || "50% 50%"}"></${tag}>`
}

export const sheetHead = t => `<div class="head"><div class="art">${coverHtml(t)}</div><div><b>${esc(t.title)}</b><span class="num">${esc(t.artist || "")}${t.bpm ? " · " + t.bpm + " BPM" : ""}${t.key ? " · " + esc(t.key) : ""}</span></div></div>`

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
// 3 stessa tonalità, 2 vicina o relativa, 0 no
export function keyScore(a, b) {
  const x = parseKey(a), y = parseKey(b)
  if (!x || !y) return 0
  if (x.n === y.n) return x.ring === y.ring ? 3 : 2
  return x.ring === y.ring && [1, 11].includes(Math.abs(x.n - y.n)) ? 2 : 0
}
export function bpmGap(a, b) {
  a = +a; b = +b
  if (!(a > 0 && b > 0)) return null
  return Math.min(...[b, b * 2, b / 2].map(x => Math.abs(x - a) / a))
}
export const mixes = (a, b) => !!a && !!b && a.id !== b.id && keyScore(a.key, b.key) > 0 && (bpmGap(a.bpm, b.bpm) ?? 0) <= 0.06
export function keyColor(k) {
  const p = parseKey(k)
  return p ? `hsl(${((p.n - 1) * 30 + 150) % 360} 80% ${p.ring === "A" ? 70 : 80}%)` : "var(--ink-3)"
}
// Differenza di BPM da mostrare: "stesso BPM", "+2 BPM", "−3 BPM", "½ tempo"
export function bpmDelta(a, b) {
  a = +a; b = +b
  if (!(a > 0 && b > 0)) return ""
  if (Math.abs(b * 2 - a) < Math.abs(b - a)) return "mezzo tempo"
  if (Math.abs(b / 2 - a) < Math.abs(b - a)) return "doppio tempo"
  const d = Math.round(b - a)
  return d === 0 ? "stesso BPM" : `${d > 0 ? "+" : "−"}${Math.abs(d)} BPM`
}
