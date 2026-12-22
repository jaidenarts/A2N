// Hook di pagina: collega l'interfaccia (portata dal prototipo) alla LiveView.
// Le azioni partono dal browser con pushEvent; il server salva e ridisegna.
import {$, $$, esc, use, isPhone, RM, toast, modal, openMenu, closeMenu, afterMenu as later, TYPES, T, coverHtml, sheetHead, trackOf} from "./ui"
import * as Player from "./player"
import {drawAll} from "./wave"
import {remakeOld} from "./remake"
import {crateFeedback} from "./crate_motion"
import {expiryLabel} from "./expiry"

const jsonAttr = (el, name, fallback) => { try { return JSON.parse(el.getAttribute(name) || "") } catch (_) { return fallback } }

function queueOf(root) {
  const rows = $$("#list [data-track]", root).filter(r => rowVisible(r))
  const ord = {bpm: "--ob", key: "--ok", title: "--ot"}[listState.sort]
  if (ord && $("#list[data-filterable]", root)) rows.sort((a, b) => (+a.style.getPropertyValue(ord) || 0) - (+b.style.getPropertyValue(ord) || 0))
  return rows.map(r => { try { return JSON.parse(r.dataset.track) } catch (_) { return null } }).filter(Boolean)
}

// Fra quando la pagina si vede e quando si collega passa fino a un secondo (4G, app chiusa da giorni): i
// tocchi non si perdono. Un brano parte subito; gli altri comandi si rifanno appena la pagina è pronta.
let early = null
document.addEventListener("click", e => {
  if (window.A2N_PAGE || !(e.target instanceof Element) || !e.target.closest("#app")) return
  const b = e.target.closest("button,a"), row = e.target.closest("[data-track]")
  if (row && (b ? "play" in b.dataset : isPhone())) {
    e.preventDefault()
    early = null
    Player.play(trackOf(row), queueOf(document))
  } else if (b?.localName === "button") early = {b, at: performance.now()}
}, true)
function replayEarly() {
  const {b, at} = early || {}
  early = null
  if (b?.isConnected && performance.now() - at < 5000) b.click()
}

export const Page = {
  mounted() {
    window.A2N_PAGE = this
    Player.setUrlFetcher(id => new Promise((resolve, reject) => {
      const page = window.A2N_PAGE
      if (!page) return reject()
      page.pushEvent("play_url", {id}, r => (r && r.url ? resolve(r.url) : reject()))
    }))
    this.handleEvent("toast", ({msg}) => toast(msg))
    this.handleEvent("track-updated", t => Player.refresh(t))
    this.el.addEventListener("click", e => this.onClick(e))
    // Ricerca nel browser: filtra mentre scrivi, senza aspettare il server
    this.el.addEventListener("input", e => { if (e.target.id === "q") setList({q: e.target.value}) })
    this.el.addEventListener("submit", e => {
      if (!e.target.closest("#searchBox")) return
      e.preventDefault(); $("#q")?.blur()
      // Fuori da una lista (Proposte, Carica…) la ricerca porta in libreria
      const v = e.target.q.value.trim()
      if (!$("#list[data-filterable]") && v) { pendingQ = v; this.js().navigate("/") }
    })
    this.bindDrops()
    this.bindLongPress()
    // Prima volta dopo l'accesso: su iPhone l'invito a installare l'app, poi quello per le notifiche
    if (!onboardChecked) { onboardChecked = true; setTimeout(() => this.onboard(), 1400) }
    // Ingresso della pagina (stagger del prototipo), solo al primo disegno
    // Cambiando sezione niente cascata lunga: la pagina nuova compare subito con una dissolvenza breve
    if (!RM()) {
      const cls = pageEntered ? "enter-quick" : "enter"; pageEntered = true
      this.el.classList.add(cls); setTimeout(() => this.el.classList.remove(cls), cls === "enter" ? 900 : 260)
    }
    this.after()
    this.updateDates = () => {
      if (document.hidden) return
      if (syncDates(this.el)) {
        applyListState()
        drawAll(this.el)
      }
      if ($("#np .b-life")) Player.syncDetails(this.el)
    }
    this.clock = setInterval(this.updateDates, 60000)
    document.addEventListener("visibilitychange", this.updateDates)
    replayEarly()
  },
  updated() { this.after() },
  destroyed() {
    clearInterval(this.clock)
    document.removeEventListener("visibilitychange", this.updateDates)
    if (window.A2N_PAGE === this) window.A2N_PAGE = null
    closeMenu(true)
  },

  after() {
    applyViewMode()
    // Ogni pagina con lista riparte dai filtri puliti (l'ordinamento scelto resta su questo dispositivo)
    if (this.el.dataset.view !== listView) {
      listView = this.el.dataset.view
      let sort = "recent"; try { sort = localStorage.getItem("a2n-sort") || "recent" } catch (_) {}
      listState = {...LIST_DEF, sort, q: pendingQ}
      if (pendingQ) { const q = $("#q"); if (q) q.value = pendingQ; $("#searchBox")?.classList.add("open"); pendingQ = "" }
    }
    syncDates(this.el)
    applyListState()
    if (pushSupported() && Notification.permission === "granted") markPushLinks()
    Player.syncDetails(this.el)
    this.exportState()
    document.body.classList.toggle("v-proposte", this.el.dataset.view === "proposte")
    document.body.classList.toggle("v-carica", this.el.dataset.view === "carica")
    requestAnimationFrame(() => drawAll(this.el))
    Player.syncButtons()
    Player.applyAura(this.el)
    // Warm the first screen. Pointer down and playback prefetch cover subsequent tracks.
    Player.warmUrls($$("[data-track]", this.el).slice(0, 24).map(r => r.dataset.id || r.dataset.card || trackOf(r)?.id), ids => new Promise(res => this.pushEvent("urls", {ids}, res)))
    this.bindDeck()
    this.bindSort()
    remakeOld($$(".row[data-old]", this.el))
  },

  crates() { return jsonAttr(this.el, "data-crates", []) },
  // Coda nell'ordine che vedi: solo i brani visibili coi filtri attivi, nell'ordinamento scelto
  // Senza chiedere al telefono di misurare la pagina: visibilità dai filtri, ordine dalle posizioni nelle righe
  queue() { return queueOf(this.el) },

  exportState(requested = false) {
    const link = $("#crate-zip", this.el), state = $("#crate-last-request", this.el)
    if (!link || !state || !link.dataset.version) return
    const key = "a2n-zip:" + link.dataset.crateId
    try {
      if (requested) localStorage.setItem(key, link.dataset.version)
      const last = localStorage.getItem(key)
      state.textContent = !last ? "" : last === link.dataset.version
        ? " · già scaricata qui"
        : " · cambiata, riscaricala"
      state.classList.toggle("changed", !!last && last !== link.dataset.version)
    } catch (_) { state.textContent = "" }
  },

  onClick(e) {
    if (e.target.closest("#crate-zip") && !e.defaultPrevented) this.exportState(true)
    const b = e.target.closest("button,[data-play],a[data-dl]")
    if (!b) {
      const r = e.target.closest(".row[data-track]")
      if (r && isPhone() && !e.target.closest("canvas")) Player.play(trackOf(r), this.queue())
      return
    }
    const d = b.dataset
    if ("changeDest" in d) {
      $("#dest [aria-checked=true]")?.focus({preventScroll: true})
      return $("#dest")?.scrollIntoView({block: "start", behavior: RM() ? "instant" : "smooth"})
    }
    if ("ftype" in d) return setList({type: d.ftype}, e)
    if (d.sortby) return setList({sort: d.sortby})
    if ("sortmenu" in d) return openMenu(b, SORTS.map(([v, l]) => ({label: l, on: listState.sort === v, run: () => setList({sort: v})})), `<div class="sh-h">Ordina per</div>`)
    if (d.focus) return setList({focus: listState.focus === d.focus ? "" : d.focus, type: ""}, e)
    if ("resetfilters" in d) {
      setList({type: "", focus: "", q: ""}, e)
      $(".list-header [data-list-title]")?.focus({preventScroll: true})
      return
    }
    if ("clearq" in d) { const q = $("#q"); if (q) q.value = ""; return setList({q: ""}) }
    if (d.dropplay) { e.preventDefault(); return Player.playDrop(trackOf(b), this.queue()) }
    if (d.play) { e.preventDefault(); Player.play(trackOf(b) || jsonAttr(b, "data-track-json"), this.queue()) }
    else if (d.menu) this.trackMenu(b, trackOf(b), jsonAttr(b, "data-menu", []))
    else if ("typeMenu" in d) this.typeMenu(b, trackOf(b))
    else if (d.inset) this.toggleSet(b, d.inset)
    else if ("newcrate" in d) this.newCrate(null)
    else if (d.addto) this.picker(d.addto, d.cratename, d.cratescope)
    else if ("upcrate" in d) $("#pick", this.el)?.click()
    else if (d.cratemore) this.crateMenu(b, d.cratemore, d.cratename)
    else if (d.cratepic) this.pickCrateCover(d.cratepic)
    else if ("copy" in d) this.copyTracklist(d.cratename)
    else if ("zip" in d) this.downloadAll()
    else if ("enablepush" in d) this.enablePush(d.vapid)
    else if ("profile" in d) this.profileModal(d.name)
  },

  // "In set" si accende al tocco; se il server dice di no torna com'era (l'avviso lo manda lui)
  toggleSet(button, id) {
    const show = on => {
      button.classList.toggle("on", on); button.setAttribute("aria-pressed", String(on))
      button.closest(".row")?.toggleAttribute("data-set", on)
    }
    const on = button.getAttribute("aria-pressed") !== "true"
    show(on)
    this.pushEvent("toggle_set", {id}, r => { if (r?.ok === false) show(!on) })
  },

  // ---- Menu del brano (⋯) ----
  // Pressione lunga su un brano (riga, card, play di una proposta): parte dal drop.
  // Mentre tieni premuto la copertina si abbassa appena; se muovi il dito (scorri) si annulla.
  bindLongPress() {
    let timer = null, el = null, x0 = 0, y0 = 0
    const cancel = () => { clearTimeout(timer); timer = null; el?.classList.remove("pressing"); el = null }
    this.el.addEventListener("pointerdown", e => {
      if (e.button > 0) return
      const t = e.target.closest(".row[data-track], .card[data-track], .dcard .bigplay")
      if (!t || e.target.closest(".acts, [data-menu], [data-type-menu], canvas, .grip, input, a[data-dl]")) return
      cancel(); el = t; x0 = e.clientX; y0 = e.clientY
      // il dito è giù: se manca, si chiede subito l'indirizzo del file (arriva prima del rilascio)
      Player.warm(t.closest("[data-track]")?.dataset.id || trackOf(t)?.id)
      // la copertina si abbassa solo se tieni premuto davvero (un tocco normale non deve "rimbalzare")
      const hold = setTimeout(() => el?.classList.add("pressing"), 260)
      timer = setTimeout(() => {
        clearTimeout(hold)
        const target = el; cancel()
        target.classList.add("dropfire"); setTimeout(() => target.classList.remove("dropfire"), 500)
        // il clic che segue il rilascio non deve far partire il brano dall'inizio
        const swallow = ev => { ev.stopPropagation(); ev.preventDefault() }
        document.addEventListener("click", swallow, {capture: true, once: true})
        setTimeout(() => document.removeEventListener("click", swallow, {capture: true}), 600)
        Player.playDrop(trackOf(target), this.queue())
      }, 480)
    })
    this.el.addEventListener("pointermove", e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 9) cancel() }, {passive: true})
    for (const ev of ["pointerup", "pointercancel", "scroll"]) this.el.addEventListener(ev, () => { if (timer) cancel() }, {passive: true, capture: ev === "scroll"})
    this.el.addEventListener("contextmenu", e => { if (e.target.closest(".row[data-track], .card[data-track], .dcard")) e.preventDefault() })
  },

  trackMenu(anchor, t, items) {
    if (!t) return
    // In cima al menu: ascolto veloce dal drop
    items = [{label: Player.previewLabel(t), icon: "play", drop: true}, ...items]
    const run = it => {
      if (it.drop) return () => Player.playDrop(t, this.queue())
      if (it.href) return () => { window.location.href = it.href }
      if (it.sub === "type") return later(() => this.typeMenu(anchor, t))
      if (it.sub === "crate") return later(() => this.crateSub(anchor, t))
      if (it.confirm === "trash") return later(() => this.confirmTrash(t))
      if (it.prompt === "propose") return later(() => this.proposeModal(t, it.label))
      if (it.form === "meta") return later(() => this.metaModal(t))
      if (it.event) return () => this.pushEvent(it.event, it.value || {id: t.id})
      return () => {}
    }
    openMenu(anchor, items.map(it => it === "-" ? "-" : {...it, run: run(it)}), isPhone() ? sheetHead(t) : "")
  },

  typeMenu(anchor, t) {
    if (!t) return
    openMenu(anchor, [{label: "Sposta in"}, ...TYPES.map(ty => ({label: ty.plural, tc: ty.c, on: t.type === ty.id,
      run: () => { if (t.type !== ty.id) this.pushEvent("set_type", {id: t.id, type: ty.id}) }}))], isPhone() ? sheetHead(t) : "")
  },

  crateSub(anchor, t) {
    const crates = this.crates()
    openMenu(anchor, [{label: "Aggiungi a"},
      ...crates.map(c => ({label: c.name + (c.personal ? " · solo tua" : ""), icon: "crate", on: c.ids.includes(t.id),
        run: e => {
          const toggle = click => this.pushEvent("toggle_crate", {crate_id: c.id, id: t.id},
            crateFeedback(click, this.el, c.id, () => t))
          if (c.personal || c.ids.includes(t.id) || t.scope === "shared") return toggle(e)
          later(() => this.confirmAccess(t, c, toggle))()
        }})),
      "-", {label: "Nuova serata", icon: "plus", run: later(() => this.newCrate(t))}], isPhone() ? sheetHead(t) : "")
  },

  confirmAccess(t, c, confirm) {
    modal(`<h3>Aggiungere “${esc(t.title)}”?</h3>
      <p>${esc(this.el.dataset.other)} potrà ascoltare e scaricare il brano in “${esc(c.name)}”.</p>
      <div class="row-b"><button class="ghost" data-x>Annulla</button><button class="cta" data-ok>Aggiungi</button></div>`, (m, close) => {
      $("[data-x]", m).onclick = close
      $("[data-ok]", m).onclick = e => { close(); confirm(e) }
    })
  },

  confirmTrash(t) {
    modal(`<h3>Eliminare “${esc(t.title)}”?</h3><p>${t.scope === "shared" ? "Sparisce anche per l’altro DJ. " : ""}Resta nel cestino per 7 giorni.</p><div class="row-b"><button class="ghost" data-x>Annulla</button><button class="cta" data-ok style="background:#ff8f8f">Elimina</button></div>`, (m, close) => {
      $("[data-x]", m).onclick = close; setTimeout(() => $("[data-x]", m).focus(), 60)
      $("[data-ok]", m).onclick = () => { close(); this.pushEvent("trash", {id: t.id}) }
    })
  },

  proposeModal(t, label) {
    const pos = Player.positionFor(t.id)
    modal(`<h3>${esc(label)}</h3><p>“${esc(t.title)}” arriverà nelle Proposte.</p><form>
      <label class="pnote"><span>Ascolta da (facoltativo)</span><input id="pcue" placeholder="0:00" maxlength="6" autocomplete="off"></label>
      ${pos ? `<button type="button" class="cue-here" data-here>Usa il punto in ascolto · ${pos}</button>` : ""}
      <label class="pnote"><span>Nota (facoltativa)</span><textarea id="pnote" maxlength="240" placeholder="Es. Per la chiusura di sabato"></textarea></label>
      <div class="row-b"><button type="button" class="ghost" data-x>Annulla</button><button class="cta">Proponi</button></div></form>`, (m, close) => {
      setTimeout(() => $("#pnote", m).focus(), 60); $("[data-x]", m).onclick = close
      const cue = $("#pcue", m), note = $("#pnote", m)
      const here = $("[data-here]", m)
      if (here) here.onclick = () => { cue.value = pos; cue.setCustomValidity("") }
      cue.oninput = () => cue.setCustomValidity("")
      note.oninput = () => note.setCustomValidity("")
      $("form", m).onsubmit = e => {
        e.preventDefault()
        const at = cue.value.trim(), value = note.value.trim()
        if (at && !Player.validCue(at, t.dur)) {
          cue.setCustomValidity("Usa minuti e secondi (es. 1:15) entro la durata del brano.")
          return cue.reportValidity()
        }
        const text = [at, value].filter(Boolean).join(" · ")
        if (text.length > 240) {
          note.setCustomValidity("Accorcia la nota per includere il punto di ascolto.")
          return note.reportValidity()
        }
        close(); this.pushEvent("propose", {id: t.id, note: text})
      }
    })
  },

  metaModal(t) {
    const f = (name, label, value, extra = "") => `<label class="mf"><span>${label}</span><input name="${name}" value="${esc(value ?? "")}" ${extra} autocomplete="off" data-1p-ignore data-lpignore="true"></label>`
    modal(`<h3>Modifica</h3><form class="metaf">
      ${f("title", "Titolo", t.title, 'required maxlength="200"')}${f("artist", "Artista", t.artist, 'maxlength="200"')}
      <div class="mf2">${f("bpm", "BPM", t.bpm, 'inputmode="numeric" maxlength="3"')}${f("key", "Tonalità", t.key, 'maxlength="8" placeholder="8A"')}</div>
      <div class="mf2">${f("genre", "Genere", t.genre, 'maxlength="80"')}<label class="mf"><span>Tipo</span><select name="type">${TYPES.map(ty => `<option value="${ty.id}" ${t.type === ty.id ? "selected" : ""}>${ty.label}</option>`).join("")}</select></label></div>
      <div class="row-b"><button type="button" class="ghost" data-x>Annulla</button><button class="cta">Salva</button></div></form>`, (m, close) => {
      if (!isPhone()) setTimeout(() => $("input", m).focus(), 60)
      $("[data-x]", m).onclick = close
      this.pushEvent("storage_usage", {}, u => fillUsage($("#usage", m), u))
      $("form", m).onsubmit = e => {
        e.preventDefault(); const {type, ...d} = Object.fromEntries(new FormData(e.target)); close()
        this.pushEvent("edit_meta", {id: t.id, ...d})
        if (type && type !== t.type) this.pushEvent("set_type", {id: t.id, type})
      }
    })
  },

  // Profilo: nome visto dall'altro DJ, cambio password, uscita (su telefono è l'unico punto per uscire)
  profileModal(name) {
    const csrf = document.querySelector("meta[name='csrf-token']")?.content || ""
    modal(`<h3>Il tuo profilo</h3><p>Il nome lo vede anche l’altro DJ.</p>
      <section class="usage" id="usage" aria-live="polite"><div class="u-head"><b>Spazio usato</b><span class="num">…</span></div><div class="u-bar"><i></i></div><p class="u-note">Calcolo lo spazio…</p></section>
      <form class="metaf">
      <label class="mf"><span>Nome</span><input name="name" value="${esc(name || "")}" maxlength="30" required autocomplete="nickname"></label>
      <details class="pwd"><summary>Cambia password</summary>
        <label class="mf"><span>Password attuale</span><input name="current" type="password" autocomplete="current-password"></label>
        <label class="mf"><span>Nuova password, almeno 10 caratteri</span><input name="new" type="password" minlength="10" autocomplete="new-password"></label>
      </details>
      <div class="row-b"><a class="ghost out" href="/sign-out" data-method="delete" data-to="/sign-out" data-csrf="${esc(csrf)}">Esci</a><span class="sp"></span><button type="button" class="ghost" data-x>Annulla</button><button class="cta">Salva</button></div></form>`, (m, close) => {
      if (!isPhone()) setTimeout(() => $("input", m).focus(), 60)
      $("[data-x]", m).onclick = close
      this.pushEvent("storage_usage", {}, u => fillUsage($("#usage", m), u))
      $("form", m).onsubmit = e => {
        e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); close()
        this.pushEvent("save_profile", d)
      }
    })
  },

  newCrate(t) {
    modal(`<h3>Nuova serata</h3><p>Dalle il nome del locale o della data. Poi la riempi dalla libreria, dalla tua lista o caricando i file.</p><form><input id="cname" placeholder="Es. Sabato al Molo" maxlength="40" autocomplete="off" data-1p-ignore data-lpignore="true" aria-label="Nome della serata">
      <div class="seg" role="radiogroup" aria-label="Chi la vede"><button type="button" role="radio" aria-checked="true" data-sc="shared">Condivisa</button><button type="button" role="radio" aria-checked="false" data-sc="personal">Solo mia</button></div>
      ${t && t.scope !== "shared" ? `<p data-access>${esc(this.el.dataset.other)} potrà ascoltare e scaricare questo brano.</p>` : ""}
      <div class="row-b"><button type="button" class="ghost" data-x>Annulla</button><button class="cta">Crea serata</button></div></form>`, (m, close) => {
      const inp = $("#cname", m); setTimeout(() => inp.focus(), 60); let sc = "shared"
      $$("[data-sc]", m).forEach(b => { b.onclick = () => { sc = b.dataset.sc; const info = $("[data-access]", m); if (info) info.hidden = sc === "personal"; $$("[data-sc]", m).forEach(x => x.setAttribute("aria-checked", x === b)) } })
      $("[data-x]", m).onclick = close
      $("form", m).onsubmit = e => {
        e.preventDefault(); const n = inp.value.trim(); if (!n) return inp.focus()
        close(); this.pushEvent("create_crate", {name: n, scope: sc, track_id: t ? t.id : null})
      }
    })
  },

  crateMenu(anchor, id, name) {
    openMenu(anchor, [
      {label: "Tutta in set", icon: "pin", run: () => this.pushEvent("crate_all_in_set", {id})},
      {label: "Copia tracklist", icon: "copy", run: () => this.copyTracklist(name)},
      {label: "Scarica playlist per rekordbox o Serato (M3U)", icon: "dl", run: () => { window.location.href = `/crate/${id}/playlist.m3u8` }},
      {label: "Rinomina", icon: "tag", run: later(() => this.renameCrate(id, name))},
      {label: "Cambia immagine", icon: "image", run: () => this.pickCrateCover(id)},
      ...($("#crate-cover")?.dataset.hascover ? [{label: "Togli immagine", icon: "x", run: () => this.pushEvent("crate_cover_clear", {id})}] : []),
      "-", {label: "Elimina serata", icon: "trash", danger: true, run: later(() => this.confirmDeleteCrate(id, name))},
    ])
  },

  // Immagine della serata: scegli una foto, il browser la ritaglia quadrata (centro) e la comprime
  // in JPEG da 900 px prima di mandarla. Anche le foto HEIC dell'iPhone arrivano già come JPEG.
  pickCrateCover(id) {
    const inp = document.createElement("input")
    inp.type = "file"; inp.accept = "image/*"
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return
      const box = $("#crate-cover"); box?.classList.add("busy")
      try {
        const data = await squareJpeg(f, 900)
        await new Promise(res => this.pushEvent("crate_cover", {id, data}, res))
      } catch (_) {
        toast("Non riesco a leggere questa immagine: prova con un'altra")
      } finally { box?.classList.remove("busy") }
    }
    inp.click()
  },

  renameCrate(id, name) {
    modal(`<h3>Rinomina serata</h3><form><input id="rname" value="${esc(name)}" maxlength="40" autocomplete="off" data-1p-ignore data-lpignore="true" aria-label="Nome della serata"><div class="row-b"><button type="button" class="ghost" data-x>Annulla</button><button class="cta">Salva nome</button></div></form>`, (m, close) => {
      const inp = $("#rname", m); setTimeout(() => { inp.focus(); inp.select() }, 60); $("[data-x]", m).onclick = close
      $("form", m).onsubmit = e => { e.preventDefault(); const n = inp.value.trim(); if (!n) return; close(); this.pushEvent("rename_crate", {id, name: n}) }
    })
  },

  confirmDeleteCrate(id, name) {
    modal(`<h3>Eliminare “${esc(name)}”?</h3><p>Si cancella solo la serata: i brani restano dove sono.</p><div class="row-b"><button class="ghost" data-x>Annulla</button><button class="cta" data-ok style="background:#ff8f8f">Elimina serata</button></div>`, (m, close) => {
      $("[data-x]", m).onclick = close; setTimeout(() => $("[data-x]", m).focus(), 60)
      $("[data-ok]", m).onclick = () => { close(); this.pushEvent("delete_crate", {id}) }
    })
  },

  copyTracklist(name) {
    const lines = this.queue().map((t, i) => `${i + 1}. ${t.artist ? t.artist + " - " : ""}${t.title}${t.bpm ? ` (${t.bpm} BPM${t.key ? ", " + t.key : ""})` : ""}`)
    const text = `${name || ""}\n${lines.join("\n")}`.trim()
    const ok = () => toast("Tracklist copiata"), no = () => toast("Il browser non mi lascia copiare: riprova")
    try { navigator.clipboard.writeText(text).then(ok, no) } catch (_) { no() }
  },

  // "Scarica tutta": un download per brano, uno dopo l'altro (il browser chiede il permesso una volta)
  downloadAll() {
    const ids = this.queue().map(t => t.id)
    if (!ids.length) return
    toast(`Scarico ${ids.length} ${ids.length > 1 ? "brani" : "brano"}…`)
    ids.forEach((id, i) => setTimeout(() => {
      const a = document.createElement("a"); a.href = `/download/${id}`; a.rel = "noopener"; a.style.display = "none"
      document.body.append(a); a.click(); setTimeout(() => a.remove(), 2000)
    }, i * 900))
  },

  // ---- "Aggiungi brani" a una crate: Libreria / La mia lista, ricerca, selezione multipla ----
  picker(crateId, crateName, crateScope) {
    this.pushEvent("picker_data", {crate_id: crateId}, data => {
      let tab = "lib", q = ""; const sel = new Set(), inside = new Set(data.inside || [])
      const src = () => (tab === "lib" ? data.lib : data.mine) || []
      modal(`<div class="ph"><h3>Aggiungi a “${esc(crateName)}”</h3>
          <div class="seg" role="tablist"><button type="button" role="tab" aria-selected="true" data-tab="lib">Libreria <span class="n">${data.lib.length}</span></button><button type="button" role="tab" aria-selected="false" data-tab="mine">La mia lista <span class="n">${data.mine.length}</span></button></div>
          <label class="search psearch"><span class="sr">Cerca</span>${use("search")}<input type="search" placeholder="Cerca titolo o artista" autocomplete="off" data-1p-ignore data-lpignore="true" data-pq></label></div>
        <div class="pk-list" role="group" aria-label="Brani"></div>
        <div class="pf"><span class="note" role="status"></span><button type="button" class="ghost" data-x>Annulla</button><button type="button" class="cta" data-go disabled>Aggiungi</button></div>`, (m, close) => {
        m.classList.add("picker")
        const listEl = $(".pk-list", m), note = $(".note", m), go = $("[data-go]", m)
        const mineIds = new Set(data.mine.map(t => t.id))
        const foot = () => {
          const n = sel.size, fromMine = [...sel].some(id => mineIds.has(id))
          go.disabled = !n; go.textContent = n ? `Aggiungi ${n} ${n > 1 ? "brani" : "brano"}` : "Aggiungi"
          note.textContent = crateScope !== "personal" && fromMine ? `${this.el.dataset.other} potrà ascoltare e scaricare anche i brani della tua lista.` : ""
        }
        const paint = () => {
          const qq = q.trim().toLowerCase()
          const items = src().filter(t => !qq || (t.title + " " + (t.artist || "")).toLowerCase().includes(qq))
          const row = t => {
            const ins = inside.has(t.id), on = sel.has(t.id), ty = T[t.type] || T.original
            return `<button type="button" class="pk ${ins ? "in" : ""}" role="checkbox" aria-checked="${ins || on}" data-pk="${t.id}" ${ins ? 'aria-disabled="true"' : ""}>
              <span class="art">${coverHtml(t, "span")}</span>
              <span class="tx"><span class="tt">${esc(t.title)}</span><span class="ar">${esc(t.artist || "")}${t.bpm ? ` · <span class="num">${t.bpm} BPM${t.key ? " · " + esc(t.key) : ""}</span>` : ""}</span></span>
              <span class="tp" style="--tc:${ty.c}"><i></i>${ty.label}</span>
              <span class="ck">${ins ? "<em>Già dentro</em>" : use("check")}</span></button>`
          }
          // In cima i brani che reggono il passaggio dall'ultimo della scaletta, poi gli altri com'erano
          const fits = data.last ? items.filter(t => t.tx === "good" && !inside.has(t.id)) : []
          const rest = fits.length ? items.filter(t => !fits.includes(t)) : items
          listEl.innerHTML = (fits.length
            ? `<p class="pk-h"><i class="txdot tx-good"></i>Si mixano con ${esc(data.last)}</p>${fits.map(row).join("")}${rest.length ? `<p class="pk-h">Gli altri</p>` : ""}`
            : "") + rest.map(row).join("") || `<div class="empty" style="padding:40px 10px"><h3>Niente qui</h3><p>${q ? "Nessun brano con questo nome." : "Questa lista è vuota."}</p></div>`
          foot()
        }
        listEl.onclick = e => {
          const b = e.target.closest("[data-pk]"); if (!b || b.classList.contains("in")) return
          const id = b.dataset.pk; sel.has(id) ? sel.delete(id) : sel.add(id); b.setAttribute("aria-checked", sel.has(id)); foot()
        }
        $$("[data-tab]", m).forEach(b => { b.onclick = () => { tab = b.dataset.tab; $$("[data-tab]", m).forEach(x => x.setAttribute("aria-selected", x === b)); paint(); listEl.scrollTop = 0 } })
        $("[data-pq]", m).oninput = e => { q = e.target.value; paint() }
        $("[data-x]", m).onclick = close
        go.onclick = e => {
          close()
          this.pushEvent("add_tracks", {crate_id: crateId, ids: [...sel]},
            crateFeedback(e, this.el, crateId, id => data.lib.find(t => t.id === id) || data.mine.find(t => t.id === id)))
        }
        paint(); if (!isPhone()) setTimeout(() => $("[data-pq]", m).focus(), 60)
      })
    })
  },

  // ---- File: scelta, trascinamento, lettura dei tag, poi caricamento con le upload di LiveView ----
  bindDrops() {
    const el = this.el
    el.addEventListener("change", e => {
      if (e.target.id !== "pick") return
      this.addFiles([...e.target.files]); e.target.value = ""
    })
    let depth = 0
    const accepts = () => !!$("[data-dropzone]", el)
    el.addEventListener("dragenter", e => {
      if (!accepts() || !e.dataTransfer.types.includes("Files")) return
      e.preventDefault(); if (++depth === 1) this.showDrop()
    })
    el.addEventListener("dragover", e => { if (accepts() && e.dataTransfer.types.includes("Files")) e.preventDefault() })
    el.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; this.hideDrop() } })
    el.addEventListener("drop", e => {
      if (!accepts() || !e.dataTransfer.files.length) return
      e.preventDefault(); depth = 0; this.hideDrop(); this.addFiles([...e.dataTransfer.files])
    })
  },

  showDrop() {
    const z = $("[data-dropzone]", this.el); if (!z) return
    if (z.dataset.dropzone === "page") {
      if ($("#dropov")) return
      const o = document.createElement("div"); o.id = "dropov"; o.className = "dropov"
      o.innerHTML = `<div>${use("up")}<b>${esc(z.dataset.droptitle || "Rilascia per caricare")}</b><span>${esc(z.dataset.dropnote || "")}</span></div>`
      document.body.append(o)
    } else z.classList.add("over")
  },
  hideDrop() {
    const o = $("#dropov"); if (o) { o.classList.add("out"); setTimeout(() => o.remove(), 180) }
    $$("[data-dropzone].over", this.el).forEach(z => z.classList.remove("over"))
  },

  async addFiles(files) {
    const audio = files.filter(f => /^audio\//.test(f.type) || /\.(mp3|wav|aiff?|flac|m4a)$/i.test(f.name))
    if (!audio.length) return toast("File illeggibile. Scegli un altro brano.")
    // La lettura dei tag (ID3 e simili) serve solo qui: si scarica al primo caricamento di brani
    let readTags, audioShape, guessType
    try { ({readTags, audioShape, guessType} = await import("./tags")) } catch (_) { return toast("Non riesco a preparare il caricamento: riprova") }
    const active = () => this.el.isConnected && window.A2N_PAGE === this
    const pending = new Set($$("[data-up-key]", this.el).map(row => row.dataset.upKey))
    const good = []
    for (const f of audio) {
      const key = `${f.name}|${f.size}`
      if (pending.has(key)) { toast(`“${f.name}” è già in caricamento.`); continue }
      if (f.size > 400_000_000) { toast(`“${f.name}” supera il limite di 400 MB.`); continue }
      if (pending.size >= 30) { toast("Puoi caricare fino a 30 brani alla volta."); break }
      const tags = await readTags(f).catch(() => ({ok: false}))
      if (!active()) return
      if (!tags.ok) { toast(`“${f.name}”: file illeggibile. Scegli un altro brano.`); continue }
      const base = f.name.replace(/\.[^.]+$/, ""), k = base.indexOf(" - ")
      const title = tags.title || (k > 0 ? base.slice(k + 3) : base)
      const analysis = this.analysisId = (this.analysisId || 0) + 1
      const meta = {
        key, analysis, title: title.slice(0, 200), artist: (tags.artist || (k > 0 ? base.slice(0, k) : "")).slice(0, 200),
        title_tag: !!tags.title, artist_tag: !!tags.artist, duration: tags.duration || null,
        genre: tags.genre || "", bpm: tags.bpm || null, tonality: tags.key || "", type: guessType(title + " " + base),
        cover: tags.cover || null, thumb: tags.thumb || null, tint: tags.tint || null, cover_bad: !!tags.coverBad, palette: tags.pal || null,
      }
      this.pushEvent("meta", meta)
      pending.add(key)
      good.push(f)
      // Anche un'analisi senza risultati chiude la relativa attesa sul server.
      audioShape(f, {active, bpm: tags.bpm, key: tags.key}).then(s => {
        // La copertina grande (200 KB) viaggia qui e non con i tag: prima devono comparire titolo e miniatura
        if (active()) this.pushEvent("meta_shape", {key, analysis, peaks: s.peaks, duration: s.duration, bpm: s.bpm, tonality: s.key, shape: s.shape, art: tags.art})
      })
    }
    if (good.length && active()) this.upload("audio", good)
  },

  // ---- Mazzo delle proposte (fisica dello Swipe Deck di 21st.dev) ----
  bindDeck() {
    const deck = $("#deck", this.el); if (!deck || deck._bound === deck.dataset.top) return
    deck._bound = deck.dataset.top
    const REACH = 92, FLICK = 520, STEPS = 6
    const setStamp = (card, dir, step) => {
      const y = $(".stamp.yes", card), n = $(".stamp.no", card); if (!y) return
      y.style.opacity = dir > 0 ? step / STEPS : 0; n.style.opacity = dir < 0 ? step / STEPS : 0
      y.style.transform = `scale(${dir > 0 && step ? 1 : 0.94})`; n.style.transform = `scale(${dir < 0 && step ? 1 : 0.94})`
    }
    const decide = (dir, card, vx = 0) => {
      card = card || $(".dcard.top", deck); if (!card || this._deciding) return
      this._deciding = true
      const cards = $$(".dcard", deck), next = cards[cards.length - 2]
      const sgn = dir === "right" ? 1 : -1, dur = Math.round(Math.max(200, Math.min(300, 300 - Math.abs(vx) / 12)))
      setStamp(card, sgn, STEPS)
      card.style.transition = `transform ${dur}ms var(--ease-out),opacity ${dur}ms ease`
      card.style.transform = RM() ? "" : `translateX(${sgn * (Math.min(innerWidth, 900) * 0.7 + 200)}px) rotate(${sgn * 16}deg)`
      card.style.opacity = 0
      if (next) { next.style.transition = `transform ${dur + 80}ms var(--ease-out)`; next.style.transform = "translateY(0) scale(1)" }
      setTimeout(() => { this._deciding = false; this.pushEvent("decide", {id: card.dataset.card, dir}) }, dur + 40)
    }
    this._decide = decide
    $$("[data-decide]", this.el).forEach(b => { b.onclick = () => decide(b.dataset.decide) })
    deck.onkeydown = e => {
      if (e.target !== deck) return
      if (e.key === "ArrowLeft") { e.preventDefault(); decide("left") }
      if (e.key === "ArrowRight") { e.preventDefault(); decide("right") }
      if (e.key === "Backspace") { e.preventDefault(); this.pushEvent("undo", {}) }
    }
    const card = $(".dcard.top", deck); if (!card) return
    const cards = $$(".dcard", deck), next = cards[cards.length - 2]
    let sx = 0, dx = 0, lx = 0, lt = 0, vx = 0, on = false, id = null
    card.onpointerdown = e => { if (e.target.closest("button,canvas") || id !== null) return; id = e.pointerId; on = true; sx = lx = e.clientX; lt = performance.now(); card.setPointerCapture(id); card.classList.add("drag"); if (next) next.style.transition = "none" }
    card.onpointermove = e => {
      if (!on || e.pointerId !== id) return
      dx = e.clientX - sx; const tn = performance.now(); vx = (e.clientX - lx) / Math.max(1, tn - lt) * 1000; lx = e.clientX; lt = tn
      const step = Math.min(STEPS, Math.round(Math.abs(dx) / REACH * STEPS)), dir = Math.sign(dx)
      card.style.transform = RM() ? "" : `translateX(${dx}px) rotate(${dx / 200 * 8}deg) scale(1.03)`
      card.style.opacity = Math.abs(dx) < 150 ? 1 : Math.max(0.2, 1 - (Math.abs(dx) - 150) / 190)
      setStamp(card, dir, step)
      if (next) { const k = step / STEPS; next.style.transform = `translateY(${10 - k * 10}px) scale(${0.955 + k * 0.045})` }
    }
    card.onpointerup = card.onpointercancel = e => {
      if (!on || e.pointerId !== id) return; on = false; id = null; card.classList.remove("drag")
      const far = Math.abs(dx) >= REACH, fast = Math.abs(vx) >= FLICK && Math.abs(dx) >= REACH * 0.35
      if (far || fast) decide((far ? dx : vx) > 0 ? "right" : "left", card, vx)
      else { card.style.transform = ""; card.style.opacity = ""; setStamp(card, 0, 0); if (next) { next.style.transition = ""; next.style.transform = "translateY(10px) scale(.955)" } }
      dx = vx = 0
    }
  },

  // ---- Riordino della scaletta in una crate (maniglia a destra, come Apple Music) ----
  bindSort() {
    const list = $("#list.sortable", this.el); if (!list || list._sortBound) return
    list._sortBound = true
    const crateId = list.dataset.crate
    const send = (ids, rows) => this.pushEvent("reorder", {crate_id: crateId, ids, before: rows.map(r => r.dataset.id)})
    const say = (id, ids) => { const n = ids.indexOf(id); const live = $("#sortlive", this.el); if (live) live.textContent = `Posizione ${n + 1} di ${ids.length}` }
    list.addEventListener("keydown", e => {
      const g = e.target.closest("[data-grip]"); if (!g || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return
      e.preventDefault()
      const rows = $$(".row[data-id]", list), ids = rows.map(r => r.dataset.id), i = ids.indexOf(g.dataset.grip), j = i + (e.key === "ArrowUp" ? -1 : 1)
      if (j < 0 || j >= ids.length) return
      const [x] = ids.splice(i, 1); ids.splice(j, 0, x)
      if (j < i) rows[j].before(rows[i]); else rows[j].after(rows[i])
      g.focus(); say(x, ids); send(ids, rows)
    })
    list.addEventListener("pointerdown", e => {
      const g = e.target.closest("[data-grip]"); if (!g || e.button > 0) return
      e.preventDefault()
      const rowEl = g.closest(".row"), rows = $$(".row[data-id]", list), i0 = rows.indexOf(rowEl); if (i0 < 0) return
      const main = $("#main"), st0 = main.scrollTop, y0 = e.clientY
      const step = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : rowEl.offsetHeight
      let to = i0, ly = y0, raf = 0, moved = false
      try { g.setPointerCapture(e.pointerId) } catch (_) {}
      const frame = () => {
        const r = main.getBoundingClientRect(), bottom = Math.min(r.bottom, innerHeight) - (isPhone() ? 160 : 110)
        if (ly < r.top + 60) main.scrollTop -= Math.ceil((r.top + 60 - ly) / 5)
        else if (ly > bottom) main.scrollTop += Math.ceil((ly - bottom) / 5)
        const dy = ly - y0 + (main.scrollTop - st0)
        to = Math.max(0, Math.min(rows.length - 1, i0 + Math.round(dy / step)))
        rowEl.style.transform = `translateY(${dy}px) scale(${RM() ? 1 : 1.02})`
        rows.forEach((rw, j) => { if (rw === rowEl) return; const sh = i0 < to && j > i0 && j <= to ? -step : to < i0 && j >= to && j < i0 ? step : 0; rw.style.transform = sh ? `translateY(${sh}px)` : "" })
        raf = requestAnimationFrame(frame)
      }
      const move = ev => { ly = ev.clientY; if (!moved && Math.abs(ly - y0) > 3) { moved = true; list.classList.add("sorting"); rowEl.classList.add("lift"); rowEl.style.transition = "none"; raf = requestAnimationFrame(frame) } }
      const up = () => {
        g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up)
        cancelAnimationFrame(raf); if (!moved) return
        rowEl.style.transition = RM() ? "none" : "transform .2s var(--ease-out)"; rowEl.style.transform = `translateY(${(to - i0) * step}px)`
        setTimeout(() => {
          const ids = rows.map(r => r.dataset.id), [x] = ids.splice(i0, 1); ids.splice(to, 0, x)
          rows.forEach(r => { r.style.transform = ""; r.style.transition = "" }); rowEl.classList.remove("lift"); list.classList.remove("sorting")
          if (to !== i0) { if (to > i0) rows[to].after(rowEl); else rows[to].before(rowEl); say(x, ids); send(ids, rows) }
        }, RM() ? 0 : 210)
      }
      g.addEventListener("pointermove", move); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up)
    })
  },

  // ---- Notifiche push ----
  async enablePush(vapid) {
    try {
      if (!pushSupported()) return toast(isIOS() ? "Su iPhone: prima aggiungi A2N alla schermata Home" : "Questo browser non supporta le notifiche")
      const perm = await Notification.requestPermission()
      if (perm !== "granted") return toast(perm === "denied" ? "Notifiche bloccate: riattivale dalle impostazioni del telefono" : "Notifiche non attivate")
      await this.subscribePush(vapid, false)
      markPushLinks()
    } catch (_) { toast("Non riesco ad attivare le notifiche su questo dispositivo") }
  },

  async subscribePush(vapid, silent) {
    const reg = await navigator.serviceWorker.ready
    const key = Uint8Array.from(atob(vapid.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((vapid.length + 3) % 4)), c => c.charCodeAt(0))
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key}))
    const j = sub.toJSON()
    this.pushEvent("push_subscribe", {endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, silent: !!silent})
  },

  // Una volta sola, all'apertura dell'app:
  // - iPhone nel browser: spiega come aggiungerla alla Home (solo così è a schermo intero e ha le notifiche)
  // - notifiche mai chieste: propone di attivarle; "Più tardi" la ripropone dopo 3 giorni
  // - già permesse: ricollega in silenzio questo dispositivo, se serve; negate: non chiede più
  onboard() {
    const vapid = $("[data-enablepush]")?.dataset.vapid
    if (isIOS() && !standalone()) {
      if (!snoozed("a2n-install")) this.installSheet()
      return
    }
    if (!vapid || !pushSupported()) return
    if (Notification.permission === "granted") {
      markPushLinks()
      if (!sessionFlag("a2n-push-sync")) this.subscribePush(vapid, true).catch(() => {})
      return
    }
    if (Notification.permission === "default" && isPhone() && !snoozed("a2n-push")) this.pushSheet(vapid)
  },

  installSheet() {
    modal(`<h3>A2N a schermo intero</h3>
      <p>Aggiungila alla schermata Home: si apre come un'app, senza barre del browser, e ricevi le notifiche.</p>
      <ol class="steps">
        <li>Se vedi una <b>X</b> in alto, tocca prima la <b>bussola</b> in basso per aprire in Safari.</li>
        <li>Tocca <b>Condividi</b> ${use("share")}</li>
        <li>Scegli <b>Aggiungi alla schermata Home</b></li>
        <li>Apri A2N dall'icona ed entra</li>
      </ol>
      <div class="row-b"><button type="button" class="cta" data-x>Ho capito</button></div>`, (m, close) => {
      $("[data-x]", m).onclick = () => { snooze("a2n-install", 7); close() }
    })
  },

  pushSheet(vapid) {
    modal(`<h3>Attiva le notifiche</h3>
      <p>Ti avvisiamo quando l'altro DJ ti propone un brano e un giorno prima che un brano scada. Te lo chiediamo una volta sola.</p>
      <div class="row-b"><button type="button" class="ghost" data-x>Più tardi</button><button type="button" class="cta" data-ok>Attiva</button></div>`, (m, close) => {
      $("[data-x]", m).onclick = () => { snooze("a2n-push", 3); close() }
      // Il permesso va chiesto dentro il tocco: per questo enablePush parte subito, prima di chiudere
      $("[data-ok]", m).onclick = () => { this.enablePush(vapid); close() }
    })
  },
}

// Ricerca su telefono: icona che apre il campo
export const Search = {
  mounted() {
    this.el.addEventListener("click", e => {
      if (e.target.closest("[data-opensearch]")) { $("#searchBox", this.el)?.classList.add("open"); $("#q", this.el)?.focus() }
      if (e.target.closest("[data-clearq]")) { e.preventDefault(); $("#searchBox", this.el)?.classList.remove("open") }
    })
  },
}

// iOS 26.0, app installata: dopo che si chiude la tastiera (es. la password all'accesso) Safari
// lascia la pagina "spostata" e la barra in basso resta sollevata con una fascia nera sotto.
// Apple l'ha corretto in iOS 26.1; qui, appena la tastiera si chiude, si rimette a posto la pagina.
const typing = () => !!document.activeElement?.matches?.("input,textarea,select,[contenteditable]")
// Pagina ingrandita (pizzico): non si tocca niente, altrimenti la correzione combatte lo zoom e l'app si blocca
const zoomed = () => (window.visualViewport?.scale || 1) > 1.01
function resetViewport() {
  if (typing() || zoomed()) return
  // Solo uno spostamento in giù. Nell'app dalla Home con la barra di stato trasparente la posizione
  // normale è negativa (-62, la pagina passa sotto l'ora): riportarla a 0 accorcia la finestra di
  // 62 punti fino alla chiusura dell'app (misurato nel simulatore iOS 27).
  if (window.scrollY > 0 || (window.visualViewport && window.visualViewport.offsetTop > 0)) window.scrollTo(0, 0)
  const h = document.documentElement.style
  h.minHeight = "calc(100% + 1px)"
  requestAnimationFrame(() => { h.minHeight = ""; fixShrink() })
}

// iOS 26 e successivi, app sulla schermata Home con la barra di stato trasparente (black-translucent,
// le icone aggiunte prima del 17/12/2026): solo il primo caricamento dopo l'avvio riempie lo schermo.
// Ogni caricamento successivo nella stessa sessione dell'app (redirect da /sign-in, ricarica dopo un
// deploy, accesso, uscita) lascia la finestra 62 punti più bassa e sotto WebKit non disegna niente:
// la barra delle schede sale con una fascia vuota sotto. Da JavaScript non si ripara (provati
// scrollTo, scrollRestoration, meta viewport, display:none): si toglie solo lo spazio per l'indicatore
// Home, che in quello stato è fuori dalla finestra, e la fascia prende lo sfondo della pagina.
// Le icone aggiunte dopo hanno la barra di stato opaca (root.html.heex) e non ci cadono.
// Solo iPhone/iPad: sulle app installate su computer la finestra non coincide con lo schermo
const inApp = navigator.standalone === true && /iP(hone|ad|od)/.test(navigator.userAgent + (navigator.maxTouchPoints > 1 ? " iPad" : ""))
function screenH() { return innerWidth < innerHeight ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height) }
let insetProbe = null
function safeTop() {
  if (!insetProbe) {
    insetProbe = document.createElement("div")
    insetProbe.style.cssText = "position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top,0px)"
    document.documentElement.append(insetProbe)
  }
  return insetProbe.getBoundingClientRect().height
}
export function fixShrink() {
  if (!inApp || typing() || zoomed()) return false
  const top = safeTop(), gap = screenH() - innerHeight
  // Barra di stato trasparente (top > 0) e finestra che non arriva al fondo dello schermo
  const short = top > 0 && gap >= top - 2 && gap <= 140
  document.documentElement.classList.toggle("vp-short", short)
  return short
}
if (inApp) {
  // Prima misura subito, poi qualche controllo nei primi secondi (sotto la schermata d'avvio)
  for (const ms of [0, 250, 700, 1500, 3000]) setTimeout(fixShrink, ms)
  window.addEventListener("resize", () => setTimeout(fixShrink, 150))
  window.addEventListener("orientationchange", () => setTimeout(fixShrink, 300))
}
document.addEventListener("focusout", () => setTimeout(resetViewport, 80))
window.visualViewport?.addEventListener("resize", () => setTimeout(resetViewport, 120))
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(resetViewport, 120) })
window.addEventListener("pageshow", () => setTimeout(resetViewport, 120))

// Avvio (brand book, tavola 05): una volta per sessione
export function splash() {
  // La scritta si centra sull'altezza dello schermo, come nell'immagine d'avvio di iOS
  if (inApp) {
    const h = document.documentElement.style
    h.setProperty("--scrh", screenH() + "px")
    // Barra di stato opaca: la finestra parte sotto l'ora, la scritta si alza dello stesso tanto
    if (!safeTop()) h.setProperty("--scrtop", -Math.max(0, screenH() - innerHeight) + "px")
  }
  const sp = document.getElementById("splash"); if (!sp) return
  let seen = false
  try { seen = sessionStorage.getItem("a2n-splash") === "1"; sessionStorage.setItem("a2n-splash", "1") } catch (_) {}
  if (seen) sp.remove(); else sp.addEventListener("animationend", e => { if (e.animationName === "splash-out") sp.remove() })
}

// Il menu del lettore grande usa le stesse azioni della pagina corrente
document.addEventListener("click", e => {
  const b = e.target.closest("[data-menu-track],[data-np-inset],[data-np-crate],[data-np-edit],[data-np-add]"); if (!b) return
  const page = window.A2N_PAGE, t = Player.current(); if (!page || !t) return
  // "+" su un brano di "Si mixa con": lo stesso elenco di serate del tasto Serata, per quel brano
  if (b.dataset.npAdd) { const m = Player.npTrack(b.dataset.npAdd); return m && page.crateSub(b, m) }
  if (b.dataset.npInset) return page.pushEvent("toggle_set", {id: t.id})
  if ("npCrate" in b.dataset) return page.crateSub(b, t)
  if ("npEdit" in b.dataset) return page.metaModal(t)
  // Se il brano è nella pagina, stesso menu della sua riga (con Modifica info, Elimina…)
  const rowMenu = document.querySelector(`.row[data-id="${t.id}"] [data-menu]`)
  let items = rowMenu ? jsonAttr(rowMenu, "data-menu", null) : null
  if (!items) {
    items = [{label: "Scarica", icon: "dl", href: `/download/${t.id}`}]
    if (t.scope === "shared") items.push({label: t.inSet ? "Togli dal set" : "Metti in set", icon: "pin", event: "toggle_set"})
    items.push({label: "Modifica", icon: "edit", form: "meta"}, {label: "Aggiungi a una serata", icon: "crate", sub: "crate"})
  }
  page.trackMenu(b, t, items)
})

// Vista Lista / Card delle liste di brani: la scelta resta su questo dispositivo
// ---- Spazio usato (scheda del profilo): barra sui 5 GB gratuiti, chi occupa cosa ----
const gb = b => { const g = b / 1073741824; return g >= 10 ? `${g.toFixed(0)} GB` : g >= 0.95 ? `${(Number.isInteger(+g.toFixed(1)) ? g.toFixed(0) : g.toFixed(1)).replace(".", ",")} GB` : `${Math.max(1, Math.round(b / 1048576))} MB` }
function fillUsage(el, u) {
  if (!el || !u || !u.free) { if (el) el.remove(); return }
  const pct = Math.min(100, u.total / u.free * 100), over = u.total > u.free
  el.classList.toggle("warn", pct >= 80 && !over); el.classList.toggle("over", over)
  $(".u-head span", el).textContent = `${gb(u.total)} di ${gb(u.free)} gratis`
  const bar = $(".u-bar", el); bar.innerHTML = ""
  for (const p of u.people || []) {
    const i = document.createElement("i"); i.style.width = `${Math.min(100, p.bytes / u.free * 100)}%`; i.style.background = p.color; i.title = p.name; bar.append(i)
  }
  if (u.other > 0) { const i = document.createElement("i"); i.className = "o"; i.style.width = `${Math.min(100, u.other / u.free * 100)}%`; bar.append(i) }
  const rows = (u.people || []).map(p => `<span><i style="background:${esc(p.color)}"></i>${esc(p.me ? "Tu" : p.name)} <b class="num">${gb(p.bytes)}</b> <small class="num">${p.count} ${p.count === 1 ? "brano" : "brani"}</small></span>`)
  if (u.other > 0) rows.push(`<span><i class="o"></i>Copertine e backup <b class="num">${gb(u.other)}</b></span>`)
  const left = u.free - u.total
  const note = over ? `Oltre i 5 GB gratuiti: circa ${String(u.cost.toFixed(2)).replace(".", ",")} $ al mese. Svuota il cestino o scarica e togli i brani che non usate.`
    : pct >= 80 ? `Restano ${gb(left)} gratis. Il cestino si svuota da solo dopo 7 giorni.`
    : `Restano ${gb(left)} gratis (circa ${Math.floor(left / 12e6)} brani da 12 MB).`
  $(".u-note", el).innerHTML = `<span class="u-rows">${rows.join("")}</span>${u.trash > 0 ? `<span class="u-trash">Nel cestino ${gb(u.trash)}: si libera da solo dopo 7 giorni.</span>` : ""}<span>${esc(note)}</span>`
}

// A track may cross the warning threshold while the library stays open.
function syncDates(root) {
  const now = new Date(), dates = new Map()
  let changed = false
  for (const label of $$("[data-expiry]", root)) {
    const time = label.parentElement
    if (!dates.has(time.dateTime)) dates.set(time.dateTime, expiryLabel(time.dateTime, now))
    const expiry = dates.get(time.dateTime)
    if (!expiry) continue
    const text = time.classList.contains("m-st") ? expiry.label.replace(/ \d{4}$/, "") : expiry.label
    if (label.textContent !== text) label.textContent = text
    if (time.title !== expiry.detail) {
      time.title = expiry.detail
      time.setAttribute("aria-label", expiry.detail)
    }
    time.classList.toggle("hot", expiry.hot)
    time.classList.toggle("expired", !!expiry.expired)
    const row = time.closest(".row")
    if (row && row.hasAttribute("data-hot") !== expiry.hot) {
      row.toggleAttribute("data-hot", expiry.hot)
      changed = true
    }
  }
  const alert = $('[data-focus="hot"]', root)
  if (alert) {
    const count = $$("#list .row[data-hot]", root).length
    alert.classList.toggle("alert", count > 0)
    const number = $("b", alert)
    if (number.textContent !== String(count)) number.textContent = count
  }
  return changed
}

// ---- Filtri, ricerca e ordinamento nel browser ----
// Il server manda tutti i brani una volta; qui un foglio di stile li nasconde e li riordina.
// Niente viaggio al server a ogni tocco, e sopravvive agli aggiornamenti di LiveView.
const LIST_DEF = {type: "", sort: "recent", focus: "", q: ""}
const SORTS = [["recent", "Recenti"], ["bpm", "BPM"], ["key", "Tonalità"], ["title", "A–Z"]]
let listState = {...LIST_DEF}, listView = null, pendingQ = "", pageEntered = false

// Tocco su una sezione (barra in basso o laterale): si accende subito, prima che il server risponda
document.addEventListener("pointerdown", e => {
  const a = e.target.closest(".tabs a, .nav a"); if (!a || a.classList.contains("on")) return
  a.parentElement.querySelectorAll("a.on").forEach(x => x.classList.remove("on"))
  a.classList.add("on")
}, {passive: true})
const cssq = v => String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')

function setList(patch, event) {
  const animate = event?.detail && !RM() && Element.prototype.animate && Object.keys(patch).some(k => listState[k] !== patch[k])
  const from = animate && $(".chip.on .indicator")?.getBoundingClientRect()
  listState = {...listState, ...patch}
  if (patch.sort) { try { localStorage.setItem("a2n-sort", patch.sort) } catch (_) {} }
  applyListState()
  if (animate) {
    const line = $(".chip.on .indicator")
    const to = line?.getBoundingClientRect()
    if (from?.width && to?.width && from.x !== to.x) {
      line.animate([{transform: `translateX(${from.x - to.x}px) scaleX(${from.width / to.width})`}, {transform: "none"}],
        {duration: 210, easing: "cubic-bezier(.23,1,.32,1)"})
    }
    revealList($("#list[data-filterable]"))
  }
  const page = window.A2N_PAGE
  requestAnimationFrame(() => { if (page) drawAll(page.el); Player.syncButtons() })
}

function revealList(list) {
  if (!list?.animate || RM() || !$("#cempty")?.hidden) return
  list.getAnimations().filter(a => a.id === "filter").forEach(a => a.cancel())
  list.animate([{opacity: .65, transform: "translateY(4px)"}, {opacity: 1, transform: "none"}],
    {id: "filter", duration: 170, easing: "cubic-bezier(.23,1,.32,1)"})
}

function applyListState() {
  const st = listState, L = ".list[data-filterable]"
  let css = ""
  if (st.type) css += `${L} .row:not([data-type="${cssq(st.type)}"]){display:none}`
  if (st.focus) css += `${L} .row:not([data-${st.focus}]){display:none}`
  const words = st.q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length) css += `${L} .row:not(${words.map(w => `[data-s*="${cssq(w)}"]`).join("")}){display:none}`
  if (filtering()) css += ".rail-sec{display:none}"
  const ord = {bpm: "--ob", key: "--ok", title: "--ot"}[st.sort]
  if (ord) css += `${L} .row{order:var(${ord})}`
  let el = document.getElementById("a2n-list-style")
  if (!el) { el = document.createElement("style"); el.id = "a2n-list-style"; document.head.append(el) }
  if (el.textContent !== css) el.textContent = css

  $$("[data-ftype]").forEach(b => { const on = b.dataset.ftype === st.type; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)) })
  const sl = (SORTS.find(x => x[0] === st.sort) || SORTS[0])[1]
  $$("[data-sortlabel]").forEach(el => { if (el.textContent !== sl) el.textContent = sl })
  $$("[data-sortby]").forEach(b => { const on = b.dataset.sortby === st.sort; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)) })
  $$("[data-focus]").forEach(b => {
    const on = b.dataset.focus === st.focus
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on))
  })
  const q = $("#q"); if (q && document.activeElement !== q && q.value !== st.q) q.value = st.q

  // "Nessun risultato" solo se ci sono brani ma i filtri li nascondono tutti
  const list = $(L), ce = $("#cempty")
  if (list && ce) {
    const rows = list.querySelectorAll(".row")
    const active = filtering()
    const counts = new Map()
    for (const row of rows) {
      if (!rowVisible(row, true)) continue
      for (const type of ["", row.dataset.type]) counts.set(type, (counts.get(type) || 0) + 1)
    }
    const count = counts.get(st.type) || 0
    const chips = $(".chips[role=tablist]")
    if (chips) chips.hidden = !counts.size || (!st.type && counts.size <= 2)
    for (const chip of $$("[data-ftype]")) {
      const n = counts.get(chip.dataset.ftype) || 0
      const label = $(".n", chip)
      if (label && label.textContent !== String(n)) label.textContent = n
      chip.hidden = !!chip.dataset.ftype && !n && st.type !== chip.dataset.ftype
    }
    ce.hidden = !rows.length || !active || count > 0
    if (!ce.hidden) {
      const byFocus = {
        hot: ["Nessuna scadenza vicina", "Nelle prossime 24 ore non scade nessun brano."],
        set: ["Nessun brano in set", "Usa la puntina su un brano per tenerlo qui."],
        new: ["Nessun nuovo brano", "Qui trovi le tracce aggiunte nelle ultime 48 ore."]
      }
      const empty = !words.length && !counts.size && byFocus[st.focus]
      $("h3", ce).textContent = empty ? empty[0] : "Nessun risultato"
      $("p", ce).textContent = empty ? empty[1] : "Prova con un’altra parola o un altro filtro."
    }
    const heading = $("[data-list-title]"), reset = $(".reset-list")
    if (heading) {
      const title = active ? (count === 1 ? "1 brano" : `${count} brani`) : heading.dataset.listTitle
      const header = heading.closest(".list-header")
      header.classList.toggle("filtered", active)
      header.classList.toggle("no-matches", !ce.hidden)
      if (heading.textContent !== title) heading.textContent = title
    }
    if (reset) reset.hidden = !active || !count
  }
}

// Una riga passa i filtri attivi? (stesse regole del foglio di stile, senza misurare niente)
const filtering = () => !!(listState.type || listState.focus || listState.q.trim())
function rowVisible(r, ignoreType = false) {
  if (!r.closest(".list[data-filterable]")) return true
  const st = listState
  if (!ignoreType && st.type && r.dataset.type !== st.type) return false
  if (st.focus && !(st.focus in r.dataset)) return false
  const words = st.q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return !words.length || words.every(w => (r.dataset.s || "").includes(w))
}

// ---- Installazione e notifiche ----
let onboardChecked = false
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true
const pushSupported = () => "Notification" in window && "serviceWorker" in navigator && "PushManager" in window
function snoozed(k) { try { return +(localStorage.getItem(k) || 0) > Date.now() } catch (_) { return false } }
function snooze(k, days) { try { localStorage.setItem(k, String(Date.now() + days * 864e5)) } catch (_) {} }
function sessionFlag(k) { try { if (sessionStorage.getItem(k)) return true; sessionStorage.setItem(k, "1") } catch (_) {} return false }
// Con le notifiche già attive, la voce "Attiva notifiche" diventa una conferma
function markPushLinks() {
  $$("[data-enablepush]").forEach(b => { b.textContent = "Notifiche attive"; b.disabled = true; b.classList.add("done") })
}

const VIEW_KEY = "a2n-view"
let viewMode = "list"
try { viewMode = localStorage.getItem(VIEW_KEY) || "list" } catch (_) {}
function viewButtons() {
  $$("[data-viewmode]").forEach(b => {
    const on = b.dataset.viewmode === viewMode
    b.classList.toggle("on", on)
    b.setAttribute("aria-pressed", String(on))
  })
}
export function applyViewMode() {
  document.body.classList.toggle("cards", viewMode === "cards" && !!$("#list[data-filterable]"))
  viewButtons()
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-viewmode]")
  if (!b || b.dataset.viewmode === viewMode) return
  viewMode = b.dataset.viewmode
  try { localStorage.setItem(VIEW_KEY, viewMode) } catch (_) {}
  viewButtons()
  const list = $("#list[data-filterable]")
  if (!list) return
  const swap = () => {
    if (!list.isConnected) return
    applyViewMode()
    if (viewMode === "list") drawAll(list)
  }
  if (!list.animate || RM() || !$("#cempty")?.hidden) return swap()

  // Fade only the catalog, and reverse from its actual opacity on rapid switches.
  const opacity = getComputedStyle(list).opacity
  list.getAnimations().filter(a => a.id === "view" || a.id === "filter").forEach(a => a.cancel())
  const show = from => list.animate([{opacity: from}, {opacity: 1}],
    {id: "view", duration: 155, easing: "cubic-bezier(.23,1,.32,1)"})
  if (document.body.classList.contains("cards") === (viewMode === "cards")) return show(opacity)
  const hide = list.animate([{opacity}, {opacity: 0}], {id: "view", duration: 95, easing: "ease-out"})
  hide.onfinish = () => { if (list.isConnected) { swap(); show(0) } }
})

// Foto → quadrato centrale di `size` px, JPEG. Riduce a meno di ~1,4 MB abbassando la qualità se serve.
async function squareJpeg(file, size) {
  let img
  try { img = await createImageBitmap(file, {imageOrientation: "from-image"}) }
  catch (_) {
    img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file) })
  }
  const w = img.width, h = img.height, s = Math.min(w, h)
  if (!s) throw new Error("vuota")
  const out = Math.min(size, s)
  const c = document.createElement("canvas"); c.width = c.height = out
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"
  g.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, out, out)
  img.close?.()
  for (const q of [0.86, 0.75, 0.6]) {
    const url = c.toDataURL("image/jpeg", q)
    if (url.length < 1_800_000) return url
  }
  throw new Error("troppo grande")
}

// Finestra ridimensionata (o ruotata): le onde nascoste su telefono e mostrate su desktop
// non erano mai state disegnate. Si ridisegnano quando il ridimensionamento si ferma.
let waveResize = 0
window.addEventListener("resize", () => { clearTimeout(waveResize); waveResize = setTimeout(() => drawAll(), 200) })
