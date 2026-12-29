// Prova il passaggio: come il brano in ascolto sfuma in quello che viene dopo.
//
// Due piste, una sopra e una sotto: chi esce e chi entra, ognuno con la sua copertina intera e i suoi colori. Si sentono insieme dove le
// attraversa la fascia chiara. Si regola lì, senza un modo a parte (mix_editor.js): i due bordi della fascia e l'onda di sotto.
import {$, $$, coverUrl, esc, use, fmt, passage, still, titleHtml, RM} from "./ui"
import {prepareTransition, stopPreview, filterPreview} from "./transition"
import {audioContext} from "./audio_context"
import {bpmText, cueTime, mixEditor} from "./mix_editor"
import {mixLane} from "./mix_wave"
import {findTint, stage, tintOf} from "./tint"

const percent = n => (n * 100).toFixed(3) + "%"
const write = (node, text) => { if (node.textContent !== text) node.textContent = text }
// Il nome senza la versione, per le etichette e gli avvisi
const short = t => t.title.split(/\s+(?=\(|\[|- )/)[0]

// BPM e tonalità. Di chi entra si accende solo la figura che crea il problema, come nelle serate
function facts(t, from) {
  const {level, key, bpm} = from ? passage(from, t) : {}
  return [t.bpm && [`${t.bpm} BPM${bpm ? bpm.replace("BPM", "") : ""}`, bpm], t.key && [key || t.key, key]].filter(Boolean)
    .map(([text, problem]) => `<span${problem ? ` class="${level}"` : ""}>${esc(text)}</span>`).join(" · ")
}
const song = (t, side, from) => `<section class="pass-song ${side}">
    <div class="pass-text"><h3 title="${esc(t.title)}">${titleHtml(t)}</h3><p class="ar">${esc(t.artist || "Artista non scritto")}</p><p class="pass-facts num">${facts(t, from)}</p></div>
  </section>`

const repeatIcon = `<svg viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M32 120v-8a48 48 0 0 1 48-48h140m-28-28 28 28-28 28M224 136v8a48 48 0 0 1-48 48H36m28 28-28-28 28-28"/></svg>`

function markup(a, b) {
  const A = esc(short(a)), B = esc(short(b))
  return `<div class="pass-body">
    <h2 class="sr" id="pass-title">Prova il passaggio</h2>
    ${song(a, "a")}${song(b, "b", a)}
    <div class="pass-scene" inert>
      <i class="pass-both"></i>
      <div class="pass-lane a"></div><div class="pass-lane b"></div>
      <i class="pass-here"></i>
      <input type="range" min="0" step="0.01" value="0" aria-label="Posizione nella prova" />
      <div class="pass-shift" data-edit="shift" role="slider" aria-label="Sposta ${B} rispetto a ${A}" tabindex="0"></div>
      <div class="pass-edge in" data-edit="enter" role="slider" aria-label="Dove entra ${B}" tabindex="0"><b class="num"></b></div>
      <div class="pass-edge out" data-edit="exit" role="slider" aria-label="Dove esce ${A}" tabindex="0"><b class="num"></b></div>
    </div>
    <div class="pass-seam">
      <button class="ib" data-reset disabled title="Torna ai punti automatici" aria-label="Torna ai punti automatici">${use("undo")}</button>
      <button class="play wait" data-listen aria-label="Preparo il passaggio">${use("play")}</button>
      <div class="pass-nudge" role="group" aria-label="Sposta ${B}">
        <span>Sposta</span>
        <button data-nudge="-1" disabled aria-label="Anticipa di 10 millisecondi">−</button>
        <output class="pass-offset num">0,00 s</output>
        <button data-nudge="1" disabled aria-label="Ritarda di 10 millisecondi">+</button>
      </div>
    </div>
    <div class="pass-cmds">
      <button class="ib" data-repeat disabled aria-pressed="false" title="Ripeti il passaggio" aria-label="Ripeti il passaggio">${repeatIcon}</button>
      <button class="pass-pill" data-sync disabled aria-pressed="false" title="Porta ${B} al tempo di ${A}, stessa tonalità">Sync</button>
      <button class="pass-pill" data-filter disabled aria-pressed="false" title="Toglie i bassi a chi esce e apre il suono di chi entra">Filtri</button>
      <button class="ib" data-points disabled title="Copia i punti del passaggio" aria-label="Copia i punti del passaggio">${use("copy")}</button>
      <button class="pass-pill go-on" data-continue disabled title="Continua nel lettore con ${B}" aria-label="Passa a ${B}">Passa${use("next")}</button>
    </div>
    <div class="pass-note" hidden><label for="mix-note">Seleziona e copia i punti</label><textarea id="mix-note" rows="6" readonly></textarea></div>
    <button class="round" data-dismiss aria-label="Chiudi la prova">${use("x")}</button>
    <div class="toasts" role="status"></div>
  </div>`
}

// Gli avvisi della pagina restano sotto una finestra aperta: questi stanno dentro
function speaker(el) {
  const box = $(".toasts", el)
  let timer
  return text => {
    clearTimeout(timer)
    box.innerHTML = `<div class="toast">${esc(text)}</div>`
    timer = setTimeout(() => {
      const toast = box.firstChild
      toast.classList.add("out")
      timer = setTimeout(() => toast.remove(), 220)
    }, 2600)
  }
}

// La copertina: prima la miniatura, già scaricata dalle liste, poi quella nitida
function sleeves(el, songs) {
  songs.forEach(async (t, i) => {
    const box = $$(".pass-song", el)[i], cover = still(t), src = t.art || coverUrl(t)
    box.prepend(cover)
    if (!src || $("img", cover)?.getAttribute("src") === src) return
    const img = new Image()
    img.src = src
    img.alt = ""
    try { await img.decode(); cover.append(img) } catch (_) {}
  })
}

function mixNotes(a, b, plan, source, filtered) {
  const song = t => [t.artist, t.title].filter(Boolean).join(" – ")
  return [
    song(a), `esce a ${cueTime(plan.fromA + plan.exit)}`, "",
    song(b), `entra a ${cueTime(plan.fromB)}, quando il primo è a ${cueTime(plan.fromA + plan.enter)}`,
    plan.dropAt != null && source && `${source.label} a ${fmt(source.seconds)}`,
    plan.rate !== 1 && `Sync a ${bpmText(b.bpm * plan.rate)}, tonalità originale`,
    filtered && "Filtri: via i bassi a chi esce, chi entra si apre"
  ].filter(line => typeof line === "string").join("\n")
}

function bindCopy(el) {
  const button = $("[data-points]", el), note = $(".pass-note", el), area = $("textarea", note)
  let timer
  function restore() {
    clearTimeout(timer)
    timer = null
    button.innerHTML = use("copy")
    button.setAttribute("aria-label", "Copia i punti del passaggio")
  }
  button.onclick = async () => {
    if (!note.hidden) { note.hidden = true; return }
    const text = area.value
    try {
      await navigator.clipboard.writeText(text)
      if (!el.open || area.value !== text) return
      button.innerHTML = use("check")
      button.setAttribute("aria-label", "Punti copiati")
      clearTimeout(timer)
      timer = setTimeout(restore, 1800)
    } catch (_) {
      if (!el.open || area.value !== text) return
      note.hidden = false
      area.focus()
      area.select()
    }
  }
  return text => {
    if (area.value === text) return
    if (timer) restore()
    note.hidden = true
    area.value = text
  }
}

function timeline(el, plan, source, first, second, lanes) {
  const scene = $(".pass-scene", el), slider = $("input", scene), here = $(".pass-here", scene)
  const setCopy = bindCopy(el)
  let frame = 0
  // Trascinando arrivano più eventi che fotogrammi: si ridisegna una volta sola
  // e si guarda se fra i due bordi della fascia ci sta ancora un dito (44 punti, rehearsal.css)
  const paint = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      scene.classList.toggle("tight", scene.clientWidth * (plan.exit - plan.enter) / plan.total < 44)
      lanes.forEach(lane => lane.paint(plan))
    })
  }
  const observer = new ResizeObserver(paint)
  observer.observe(scene)
  function update(next, filtered = false) {
    plan = next
    const {enter, exit, total} = plan
    slider.max = total
    scene.style.setProperty("--enter", percent(enter / total))
    scene.style.setProperty("--exit", percent(exit / total))
    setCopy(mixNotes(first, second, plan, source, filtered))
    paint()
  }
  update(plan)
  let lastSecond = -1
  const render = (time, force = false) => {
    const {total} = plan, second = Math.floor(time)
    if (!force && RM() && lastSecond === second) return
    const ratio = time / total
    here.style.transform = `translateX(${percent(ratio)})`
    lanes.forEach(lane => lane.move(ratio))
    if (force || second !== lastSecond) {
      slider.value = time
      slider.setAttribute("aria-valuetext", `${fmt(time)} su ${fmt(Math.ceil(total))}`)
      lastSecond = second
    }
  }
  return {render, update, paint, destroy: () => { observer.disconnect(); cancelAnimationFrame(frame) }}
}

export function openRehearsal({a, b, source, opener, urls, shapes, finish}) {
  const el = document.createElement("dialog")
  // Aperta da dentro il brano, che copre tutta la pagina, prende tutta la larghezza; dalle liste lascia vedere il menu
  el.className = $(".np") ? "rehearsal wide" : "rehearsal"
  el.setAttribute("aria-labelledby", "pass-title")
  // Il fuoco va sulla finestra e poi sul play. L'anello che lo mostra serve a chi usa la tastiera: col dito o col mouse no
  el.tabIndex = -1
  el.autofocus = true
  const keys = opener.matches(":focus-visible")
  el.innerHTML = markup(a, b)
  document.body.append(el)
  const at = sel => $(sel, el)
  const play = at("[data-listen]"), repeat = at("[data-repeat]"), slider = at("input")
  const say = speaker(el), palette = t => stage(tintOf(t), t.who)
  const lanes = [a, b].map((t, i) => mixLane($$(".pass-lane", el)[i], i, palette(t)))
  function dress() {
    [a, b].forEach((t, i) => {
      const colors = palette(t), side = "ab"[i]
      lanes[i].colors(colors)
      for (const name of ["top", "base", "accent"]) el.style.setProperty(`--${side}-${name}`, colors[name])
    })
    view?.paint()
  }
  const controller = new AbortController()
  let ctx, plan, view, time = 0, playing = false, loop = false, drag = null
  let loopStart, loopEnd, filtered = false
  sleeves(el, [a, b])
  dress()
  // Un brano vecchio non ha la tinta salvata: la si misura adesso
  Promise.all([a, b].map(findTint)).then(found => { if (found.some(Boolean)) dress() }).catch(() => {})
  function loopBounds(exact) {
    const pad = exact ? 0 : 1.5
    loopStart = Math.max(0, plan.enter - pad)
    loopEnd = Math.min(plan.total, plan.exit + pad)
  }
  const close = (mode = "return") => {
    if (controller.signal.aborted) return
    controller.abort()
    stopPreview()
    view?.destroy()
    // Il fuoco torna a chi l'ha aperta solo adesso: finché la finestra è aperta il resto della pagina non lo prende
    const remove = () => {
      el.close()
      el.remove()
      if ((mode === "return" || mode === "error") && opener.isConnected) opener.focus({preventScroll: true, focusVisible: keys})
    }
    if (RM() || mode === "switch" || !el.open) remove()
    else {
      el.inert = true
      const now = getComputedStyle(el), {opacity, transform} = now
      el.classList.add("closing")
      const exit = el.animate([{opacity, transform}, {opacity: now.getPropertyValue("--gone"), transform: now.getPropertyValue("--away")}],
        {duration: 200, easing: "ease-in", fill: "forwards"})
      exit.onfinish = exit.oncancel = remove
    }
    // Keep audio resumption in the original gesture even as the dialog fades out.
    finish(mode, plan?.continueAt(time))
  }
  function status(on) {
    playing = on
    if ($("use", play).getAttribute("href") !== (on ? "#pause" : "#play")) play.innerHTML = use(on ? "pause" : "play")
    play.setAttribute("aria-label", on ? "Pausa" : time >= plan.total ? "Riascolta" : "Riproduci")
  }
  function pause() {
    if (!plan || !playing) return
    stopPreview()
    status(false)
    view.render(time, true)
  }
  function start(from = time, blend = false) {
    if (!plan || controller.signal.aborted) return
    if (loop && (from < loopStart || from >= loopEnd)) from = loopStart
    if (from >= plan.total) from = 0
    // "interrupted" (iOS, dopo una telefonata o Siri) si sblocca come "suspended"
    if (ctx.state !== "running") ctx.resume().catch(() => pause())
    time = from
    view.render(time, true)
    status(true)
    try {
      plan.play({
        from, blend, filtered, until: loop ? loopEnd : plan.total, loopStart: loop ? loopStart : undefined,
        onTick(t) { time = t; view.render(time) },
        onEnd() {
          if (controller.signal.aborted) return
          time = plan.total
          status(false)
          view.render(time, true)
        }
      })
    } catch (_) { close("error") }
  }
  function setLoop(on) {
    loop = on
    repeat.setAttribute("aria-pressed", String(on))
    el.classList.toggle("looping", on)
  }
  function seek(t, resume) {
    if (!plan) return
    time = Math.max(0, Math.min(plan.total, t))
    if (loop && (time < loopStart || time >= loopEnd)) setLoop(false)
    if (resume && time < plan.total) start(time)
    else { pause(); view.render(time, true) }
  }
  const toggle = () => playing ? pause() : start()
  repeat.onclick = () => {
    setLoop(!loop)
    if (loop) start(loopStart)
    else if (playing) start(time)
  }
  play.onclick = toggle
  at("[data-dismiss]").onclick = () => close()
  at("[data-continue]").onclick = () => close("continue")
  el.addEventListener("cancel", e => { e.preventDefault(); close() })
  el.addEventListener("click", e => { if (e.target === el) close() })
  el.addEventListener("keydown", e => {
    e.stopPropagation()
    if (!plan || e.metaKey || e.ctrlKey || e.altKey || e.target.matches("textarea")) return
    if (e.code === "Space" && !e.target.matches("button:not([data-listen])")) {
      e.preventDefault()
      if (!e.repeat) toggle()
    }
    if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) {
      e.preventDefault()
      seek(e.key === "Home" ? 0 : e.key === "End" ? plan.total : time + (e.key === "ArrowRight" ? 1 : -1), playing)
    }
  })
  const secondsAt = x => {
    const rect = slider.getBoundingClientRect()
    return (x - rect.left) / rect.width * plan.total
  }
  // Scrubbing is silent. Schedule the two sources only when the pointer is released.
  const scrub = e => {
    if (drag?.id !== e.pointerId) return
    seek(secondsAt(e.clientX), false)
  }
  slider.onpointerdown = e => {
    if (e.button || !e.isPrimary || drag) return
    e.preventDefault()
    if (e.pointerType === "mouse") slider.focus({preventScroll: true})
    slider.setPointerCapture(e.pointerId)
    drag = {id: e.pointerId, playing, time}
    pause()
    scrub(e)
  }
  slider.onpointermove = scrub
  slider.onpointerup = slider.onpointercancel = slider.onlostpointercapture = e => {
    if (drag?.id !== e.pointerId) return
    const prior = drag
    drag = null
    seek(e.type === "pointercancel" ? prior.time : time, prior.playing)
  }
  slider.oninput = () => { if (!drag) seek(+slider.value, playing) }
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause() }, {signal: controller.signal})
  async function prepare() {
    try {
      el.showModal()
      ctx = audioContext()
      // Le onde pesano 5 KB e arrivano prima dell'audio. Se tardano si parte lo stesso, e si ridisegna quando ci sono
      const drawn = shapes().then(found => { found.forEach((s, i) => lanes[i].shape(s)); view?.paint() }).catch(() => {})
      const [urlA, urlB] = await urls()
      const signal = controller.signal
      if (signal.aborted) return
      const ready = await prepareTransition({ctx, a, b, urlA, urlB, dropB: source?.seconds ?? null, signal})
      await Promise.race([drawn, new Promise(r => setTimeout(r, 400))])
      if (signal.aborted) return
      plan = ready
      loopBounds(false)
      el.classList.add("ready")
      play.classList.remove("wait")
      at(".pass-scene").removeAttribute("inert")
      for (const button of $$(".pass-cmds button", el)) button.disabled = false
      view = timeline(el, plan, source, a, b, lanes)
      mixEditor(el, plan, {
        say, names: [a, b].filter(t => !t.bpm).map(short).join(" e "),
        tap: x => seek(secondsAt(x), playing),
        pause() {
          const resume = playing
          pause()
          return resume
        },
        signal,
        apply(next, {modified, resume, filters}) {
          const retimed = plan.rate !== next.rate
          if (filtered !== filters) filterPreview(filters)
          filtered = filters
          plan = next
          time = Math.min(time, plan.total)
          const previousStart = loopStart, previousEnd = loopEnd
          loopBounds(modified)
          if (loop && (time < loopStart || time >= loopEnd)) time = loopStart
          view.update(plan, filtered)
          const reschedule = retimed || (loop && (loopStart !== previousStart || loopEnd !== previousEnd))
          if (resume || (playing && reschedule)) start(time, retimed && playing)
          else view.render(time, true)
        }
      })
      play.focus({preventScroll: true, focusVisible: keys})
      // Audio ancora fermo (su iPhone, se Safari non l'ha sbloccato al tocco): niente finta riproduzione
      // col cursore immobile, il pulsante dice "Riproduci" e il prossimo tocco lo avvia.
      if (!document.hidden && ctx.state !== "running") {
        await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 300))])
        if (signal.aborted) return
      }
      if (document.hidden || ctx.state !== "running") { status(false); view.render(0, true) }
      else start(0)
    } catch (_) { if (!controller.signal.aborted) close("error") }
  }
  return {prepare, close, pause, resume: () => { if (!playing) start() }, toggle}
}
