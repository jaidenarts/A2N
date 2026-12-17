import {$, esc, use, fmt, coverHtml, RM} from "./ui"
import {prepareTransition, stopPreview, filterPreview} from "./transition"
import {audioContext} from "./audio_context"
import {cueTime, mixEditor} from "./mix_editor"

const percent = n => (n * 100).toFixed(3) + "%"
const write = (node, text) => { if (node.textContent !== text) node.textContent = text }

function deck(track, letter) {
  const meta = [track.bpm && `${track.bpm} BPM`, track.key].filter(Boolean).join(" · ")
  return `<div class="pass-deck deck-${letter}">
    <span class="pass-label">${letter} <span>·</span> ${letter === "A" ? "In uscita" : "In entrata"}</span>
    <h3 title="${esc(track.title)}">${esc(track.title)}</h3>
    <p>${esc(track.artist || "Artista sconosciuto")}</p>
    <div class="pass-meta num">${esc(meta)}</div>
  </div>`
}

const repeatIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11V9a4 4 0 0 1 4-4h13m-3-3 3 3-3 3M21 13v2a4 4 0 0 1-4 4H4m3 3-3-3 3-3"/></svg>`

function markup(a, b) {
  return `<div class="pass-body">
    <div class="pass-light glow-a" aria-hidden="true">${coverHtml(a)}</div>
    <div class="pass-light glow-b" aria-hidden="true">${coverHtml(b)}</div>
    <div class="pass-head"><h2 id="pass-title">Prova il passaggio</h2>
      <button data-adjust aria-expanded="false" disabled>${use("edit")}<span>Regola</span></button>
      <button data-points title="Copia punti del mix" aria-label="Copia punti del mix" disabled>${use("copy")}<span>Copia punti</span></button>
      <button class="ib" data-dismiss aria-label="Chiudi la prova">${use("x")}</button>
    </div>
    <div class="pass-note" inert>
      <div>
        <label for="mix-note">Seleziona e copia i punti del mix</label>
        <textarea id="mix-note" rows="4" readonly></textarea>
      </div>
    </div>
    <div class="pass-pair">
      ${deck(a, "A")}
      <div class="pass-art" aria-hidden="true">
        <div class="pass-sleeve sleeve-a">${coverHtml(a)}</div>
        <div class="pass-sleeve sleeve-b">${coverHtml(b)}</div>
      </div>
      ${deck(b, "B")}
    </div>
    <div class="pass-panel">
      <div class="pass-wait" role="status"><span>Preparo il passaggio…</span></div>
      <div class="pass-scene" inert>
        <div class="pass-status"><span class="pass-stage"></span><span class="pass-tuning num" role="status"></span></div>
        <div class="pass-timeline">
          <span class="pass-in">Entra B</span><span class="pass-out">Esce A</span>
          <div class="pass-handle num" data-edit="exit" role="slider" aria-label="Uscita di A" tabindex="0">
            <b>${use("grip")}OUT A <span></span></b>
          </div>
          <div class="pass-plot">
            <div class="pass-cross"></div>
            <canvas aria-hidden="true"></canvas>
            <div data-edit="shift" role="slider" aria-label="Sposta B rispetto ad A" tabindex="0"></div>
            <span class="pass-cursor"></span>
          </div>
          <div class="pass-handle num" data-edit="enter" role="slider" aria-label="Ingresso di B" tabindex="0">
            <b>${use("grip")}IN B <span></span></b>
          </div>
          <input type="range" min="0" step="0.01" value="0" aria-label="Posizione nella prova" />
        </div>
        <div class="pass-stamps num"><span data-time>0:00</span><span class="pass-source"></span><span data-length></span></div>
        <div class="pass-adjustments" inert>
          <div>
            <div class="pass-tools">
              <span class="pass-hint">Trascina B<span> per allinearla ad A</span></span>
              <div class="pass-nudge">
                <button data-nudge="-1" aria-label="Anticipa B di 10 millisecondi" title="Anticipa B di 10 ms">−</button>
                <span class="pass-offset num" aria-live="polite"></span>
                <button data-nudge="1" aria-label="Ritarda B di 10 millisecondi" title="Ritarda B di 10 ms">+</button>
              </div>
              <button data-reset title="Ripristina i punti automatici" aria-label="Ripristina il passaggio automatico">${use("undo")}<span>Ripristina</span></button>
            </div>
            <div class="pass-effects">
              <button data-sync aria-pressed="false" aria-busy="false" title="Adatta il tempo di B ad A mantenendo la tonalità">
                <span>Sync BPM<small></small></span><i aria-hidden="true"></i>
              </button>
              <button data-filter aria-pressed="false" title="Toglie i bassi ad A e apre il suono di B">
                <span>Filtri IN/OUT<small>A perde i bassi, B si apre</small></span><i aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </div>
        <div class="pass-controls">
          <button data-repeat aria-pressed="false" title="Ripeti la parte in cui i brani si sovrappongono">${repeatIcon}<span>Loop mix</span></button>
          <button class="pass-play" data-listen aria-label="Pausa" autofocus>${use("pause")}</button>
          <button data-continue title="Continua nel player con il secondo brano">${use("next")}<span>Passa a B</span></button>
        </div>
      </div>
    </div>
  </div>`
}

// Dissolve the old peaks without interpolating time or delaying any drag gestures.
function fadeLanes(canvas) {
  if (RM() || !canvas.width || !canvas.height) return
  const plot = canvas.parentElement
  $(".pass-trace", plot)?.remove()
  const previous = canvas.cloneNode(false)
  previous.className = "pass-trace"
  previous.getContext("2d").drawImage(canvas, 0, 0)
  canvas.after(previous)
  const fade = previous.animate([{opacity: 1}, {opacity: 0}], {duration: 210, easing: "ease-out"})
  fade.onfinish = fade.oncancel = () => previous.remove()
}

// Paint the audio once per size. Only the playhead and the two sleeves follow the audio clock.
function paintLanes(canvas, plan, editing) {
  const scale = Math.min(devicePixelRatio || 1, 2)
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  const width = Math.round(w * scale), height = Math.round(h * scale)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const c = canvas.getContext("2d")
  c.setTransform(scale, 0, 0, scale, 0, 0)
  c.clearRect(0, 0, w, h)
  const colors = getComputedStyle(canvas)
  const n = Math.min(plan.peaksA.length, Math.round(w / (w < 430 ? 2.45 : 3.2)))
  const dx = w / n
  const lanes = editing ? [plan.guideA, plan.guideB] : [plan.peaksA, plan.peaksB]
  const max = Math.max(.25, ...lanes[0], ...lanes[1])
  for (const [lane, peaks] of lanes.entries()) {
    const mid = h * (lane ? .75 : .25)
    c.fillStyle = colors.getPropertyValue(lane ? "--pass-b" : "--pass-a").trim()
    c.globalAlpha = .24
    c.fillRect(0, mid, w, 1)
    if (editing && plan.beats) {
      const {period, origin} = plan.beats[lane]
      const first = origin - Math.floor(origin / period) * period
      c.globalAlpha = .85
      // The short ticks meet at the seam when the estimated beats line up.
      if (period * w / plan.total > 2) {
        for (let t = first; t < plan.total; t += period) {
          c.fillRect(Math.round(t * w / plan.total), h / 2 + (lane ? 1 : -8), 1.5, 7)
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n * plan.total
      let level = 0
      for (let j = Math.floor(i * peaks.length / n); j < Math.floor((i + 1) * peaks.length / n); j++) level = Math.max(level, peaks[j])
      if (level <= 0) continue
      const gain = Math.min(1, plan.gains(t)[lane])
      const bar = Math.max(2, (level / max) * (editing ? h * .5 - 20 : h * .44) * (editing ? 1 : .24 + .76 * gain))
      const outside = lane ? t < plan.enter : t >= plan.exit
      c.globalAlpha = editing && outside ? .2 : .38 + .62 * gain
      c.fillRect(i * dx, mid - bar / 2, dx * .68, bar)
    }
  }
}

function mixNotes(a, b, plan, source, speed, modified) {
  const song = t => [t.artist, t.title].filter(Boolean).join(" – ")
  const stamp = modified ? cueTime : t => fmt(Math.round(t))
  const entry = `A ${stamp(plan.fromA + plan.enter)} → B ${stamp(plan.fromB)}`
  const cue = plan.dropAt != null && source ? `${source.label} ${stamp(source.seconds)}` : ""
  const text = [
    `A · ${song(a)}`, `B · ${song(b)}`,
    `${modified ? "IN B" : "Ingresso indicativo"}: ${entry}`,
    `Uscita A: ${stamp(plan.fromA + plan.exit)}`, speed, cue
  ].filter(Boolean).join("\n")
  return {entry, cue, text}
}

function bindCopy(el) {
  const button = $("[data-points]", el)
  const note = $(".pass-note", el)
  const area = $("textarea", note)
  button.disabled = false
  let timer
  function restore() {
    clearTimeout(timer)
    button.innerHTML = use("copy") + "<span>Copia punti</span>"
    button.setAttribute("aria-label", "Copia punti del mix")
  }
  button.onclick = async () => {
    if (!note.inert) { note.inert = true; return }
    const text = area.value
    try {
      await navigator.clipboard.writeText(text)
      if (!el.open || area.value !== text) return
      button.innerHTML = use("check") + "<span>Copiati</span>"
      button.setAttribute("aria-label", "Punti copiati")
      clearTimeout(timer)
      timer = setTimeout(restore, 1800)
    } catch (_) {
      if (!el.open || area.value !== text) return
      note.inert = false
      area.focus()
      area.select()
    }
  }
  return text => {
    if (area.value === text) return
    if (timer) { restore(); timer = null }
    note.inert = true
    area.value = text
  }
}

function artwork(el) {
  const at = sel => $(sel, el)
  const a = at(".sleeve-a"), b = at(".sleeve-b"), lightA = at(".glow-a"), lightB = at(".glow-b")
  return mix => {
    const turn = Math.sin(mix * Math.PI)
    a.style.transform = `translateX(${-35 - turn * 13}%) rotate(${-4 - mix * 9}deg) scale(${1 - mix * .19})`
    b.style.transform = `translateX(${35 + turn * 13}%) rotate(${13 - mix * 9}deg) scale(${.81 + mix * .19})`
    a.style.zIndex = mix >= .5 ? "0" : "1"
    a.style.opacity = 1 - mix * .34
    b.style.opacity = .66 + mix * .34
    lightA.style.opacity = .62 - .42 * mix
    lightB.style.opacity = .2 + .42 * mix
  }
}

function timeline(el, plan, source, first, second, renderArt) {
  const at = sel => $(sel, el)
  const slider = at("input"), canvas = at("canvas")
  const cursor = at(".pass-cursor"), stamp = at("[data-time]"), stage = at(".pass-stage")
  const different = first.bpm && second.bpm && first.bpm !== second.bpm
  const tuning = at(".pass-tuning")
  const setCopy = bindCopy(el)
  let editing = false
  const paint = () => paintLanes(canvas, plan, editing)
  const observer = new ResizeObserver(paint)
  observer.observe(canvas)
  function update(next, edit, modified, filtered = false) {
    const changed = editing !== edit || next.rate !== plan.rate
    if (changed) fadeLanes(canvas)
    plan = next
    editing = edit
    const {enter, exit, total, rate} = plan
    slider.max = total
    write(at("[data-length]"), fmt(Math.ceil(total)))
    const speed = rate !== 1 ? `Sync ${+(second.bpm * rate).toFixed(1)} BPM` : different ? "BPM diversi" : "Velocità originale"
    const summary = [speed, filtered && "Filtri"].filter(Boolean).join(" · ")
    if (tuning.textContent !== summary) {
      write(tuning, summary)
      if (!RM()) tuning.animate([{opacity: .3, transform: "translateY(3px)"}, {opacity: 1, transform: "none"}], {duration: 180})
    }
    const settings = [
      rate !== 1 ? `${speed}, tonalità originale di B` : "Velocità originale",
      filtered && "Filtri IN/OUT · passa-alto su A e passa-basso su B"
    ].filter(Boolean).join("\n")
    el.style.setProperty("--enter", percent(enter / total))
    el.style.setProperty("--exit", percent(exit / total))
    const notes = mixNotes(first, second, plan, source, settings, modified)
    setCopy(notes.text)
    at(".pass-source").textContent = editing ? `Mix di ${(exit - enter).toFixed(2).replace(".", ",")} s`
      : [notes.entry, modified ? null : notes.cue].filter(Boolean).join("  ·  ")
    paint()
  }
  update(plan, false, false)
  let lastSecond = -1
  const render = (time, force = false) => {
    const {enter, exit, total} = plan
    const second = Math.floor(time)
    const reduce = RM()
    if (!force && reduce && lastSecond === second) return
    const ratio = time / total
    cursor.style.transform = `translateX(${percent(ratio)})`
    if (force || second !== lastSecond) {
      slider.value = time
      slider.setAttribute("aria-valuetext", `${fmt(time)} su ${fmt(Math.ceil(total))}`)
      write(stamp, fmt(time))
      lastSecond = second
    }
    write(stage, time >= total ? "Prova finita" : time >= exit ? "Solo B" :
      time >= enter ? `A esce tra ${Math.ceil(exit - time)} s` : `B entra tra ${Math.ceil(enter - time)} s`)
    if (reduce) return
    const [outgoing, incoming] = plan.gains(Math.min(time, total - .1))
    const mix = time >= exit ? 1 : incoming / Math.max(.001, outgoing + incoming)
    // Short loops would otherwise flash between both covers at every wrap.
    renderArt(el.classList.contains("looping") && exit - enter < 2 ? .5 : mix)
  }
  return {render, update, destroy: () => observer.disconnect()}
}

export function openRehearsal({a, b, source, urls, finish}) {
  const el = document.createElement("dialog")
  el.className = "rehearsal"
  el.setAttribute("aria-labelledby", "pass-title")
  el.innerHTML = markup(a, b)
  document.body.append(el)
  const at = sel => $(sel, el)
  const play = at("[data-listen]"), repeat = at("[data-repeat]"), slider = at("input")
  const renderArt = artwork(el)
  const controller = new AbortController()
  let ctx, plan, view, time = 0, playing = false, loop = false, drag = null
  let loopStart, loopEnd, filtered = false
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
    const remove = () => { el.close(); el.remove() }
    if (RM() || mode === "switch" || !el.open) remove()
    else {
      el.inert = true
      const {opacity, transform} = getComputedStyle(el)
      el.classList.add("closing")
      const exit = el.animate([{opacity, transform}, {opacity: 0, transform: "translateY(12px) scale(.99)"}],
        {duration: 160, easing: "ease-in", fill: "forwards"})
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
  // Scrubbing is silent. Schedule the two sources only when the pointer is released.
  const scrub = e => {
    if (drag?.id !== e.pointerId) return
    const rect = slider.getBoundingClientRect()
    seek(((e.clientX - rect.left) / rect.width) * plan.total, false)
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
      if (!RM()) renderArt(0)
      el.showModal()
      ctx = audioContext()
      const [urlA, urlB] = await urls()
      const signal = controller.signal
      if (signal.aborted) return
      const ready = await prepareTransition({ctx, a, b, urlA, urlB, dropB: source?.seconds ?? null, signal})
      if (signal.aborted) return
      plan = ready
      loopBounds(false)
      at(".pass-wait").hidden = true
      at(".pass-scene").removeAttribute("inert")
      view = timeline(el, plan, source, a, b, renderArt)
      mixEditor(el, plan, {
        pause() {
          const resume = playing
          pause()
          return resume
        },
        signal,
        apply(next, {editing, modified, resume, filters}) {
          const retimed = plan.rate !== next.rate
          if (filtered !== filters) filterPreview(filters)
          filtered = filters
          plan = next
          time = Math.min(time, plan.total)
          const previousStart = loopStart, previousEnd = loopEnd
          loopBounds(editing || modified)
          if (loop && (time < loopStart || time >= loopEnd)) time = loopStart
          view.update(plan, editing, modified, filtered)
          const reschedule = retimed || (loop && (loopStart !== previousStart || loopEnd !== previousEnd))
          if (resume || (playing && reschedule)) start(time, retimed && playing)
          else view.render(time, true)
        }
      })
      play.focus({preventScroll: true})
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
