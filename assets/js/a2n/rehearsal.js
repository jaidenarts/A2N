import {$, esc, use, fmt, coverHtml, RM} from "./ui"
import {audioContext, prepareTransition, stopPreview} from "./transition"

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
      <button data-points title="Copia punti del mix" aria-label="Copia punti del mix" disabled>${use("copy")}<span>Copia punti</span></button>
      <button class="ib" data-dismiss aria-label="Chiudi la prova">${use("x")}</button>
    </div>
    <div class="pass-note" hidden>
      <label for="mix-note">Seleziona e copia i punti del mix</label>
      <textarea id="mix-note" rows="4" readonly></textarea>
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
        <div class="pass-status"><span class="pass-stage"></span><span class="pass-tuning num"></span></div>
        <div class="pass-timeline">
          <span class="pass-in">Entra B</span><span class="pass-out">Esce A</span>
          <div class="pass-plot" aria-hidden="true">
            <div class="pass-cross"></div>
            <canvas></canvas>
            <span class="pass-cursor"></span>
          </div>
          <input type="range" min="0" step="0.01" value="0" aria-label="Posizione nella prova" />
        </div>
        <div class="pass-stamps num"><span data-time>0:00</span><span class="pass-source"></span><span data-length></span></div>
        <div class="pass-controls">
          <button data-repeat aria-pressed="false" title="Ripeti la parte in cui i brani si sovrappongono">${repeatIcon}<span>Loop mix</span></button>
          <button class="pass-play" data-listen aria-label="Pausa" autofocus>${use("pause")}</button>
          <button data-continue title="Continua nel player con il secondo brano">${use("next")}<span>Passa a B</span></button>
        </div>
      </div>
    </div>
  </div>`
}

// Paint the audio once per size. Only the playhead and the two sleeves follow the audio clock.
function paintLanes(canvas, plan) {
  const scale = Math.min(devicePixelRatio || 1, 2)
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const c = canvas.getContext("2d")
  c.scale(scale, scale)
  const colors = getComputedStyle(canvas)
  const n = Math.min(plan.peaksA.length, Math.round(w / (w < 430 ? 2.45 : 3.2)))
  const dx = w / n
  const max = Math.max(.25, ...plan.peaksA, ...plan.peaksB)
  for (const [lane, peaks] of [plan.peaksA, plan.peaksB].entries()) {
    const mid = h * (lane ? .75 : .25)
    c.fillStyle = colors.getPropertyValue(lane ? "--pass-b" : "--pass-a").trim()
    c.globalAlpha = .24
    c.fillRect(0, mid, w, 1)
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n * plan.total
      let level = 0
      for (let j = Math.floor(i * peaks.length / n); j < Math.floor((i + 1) * peaks.length / n); j++) level = Math.max(level, peaks[j])
      if (level <= 0) continue
      const gain = Math.min(1, plan.gains(t)[lane])
      const bar = Math.max(2, (level / max) * h * .44 * (.24 + .76 * gain))
      c.globalAlpha = .38 + .62 * gain
      c.fillRect(i * dx, mid - bar / 2, dx * .68, bar)
    }
  }
}

function mixNotes(a, b, plan, source, speed) {
  const song = t => [t.artist, t.title].filter(Boolean).join(" – ")
  const stamp = t => fmt(Math.round(t))
  const entry = `A ${stamp(plan.fromA + plan.enter)} → B ${stamp(plan.fromB)}`
  const cue = plan.dropAt != null && source ? `${source.label} ${stamp(source.seconds)}` : ""
  const text = [
    `A · ${song(a)}`, `B · ${song(b)}`,
    `Ingresso indicativo: ${entry}`,
    `Uscita A: ${stamp(plan.fromA + plan.exit)}`, speed, cue
  ].filter(Boolean).join("\n")
  return {entry, cue, text}
}

function bindCopy(el, text) {
  const button = $("[data-points]", el)
  const note = $(".pass-note", el)
  const area = $("textarea", note)
  area.value = text
  button.disabled = false
  let timer
  button.onclick = async () => {
    if (!note.hidden) { note.hidden = true; return }
    try {
      await navigator.clipboard.writeText(text)
      if (!el.open) return
      button.innerHTML = use("check") + "<span>Copiati</span>"
      button.setAttribute("aria-label", "Punti copiati")
      clearTimeout(timer)
      timer = setTimeout(() => {
        button.innerHTML = use("copy") + "<span>Copia punti</span>"
        button.setAttribute("aria-label", "Copia punti del mix")
      }, 1800)
    } catch (_) {
      if (!el.open) return
      note.hidden = false
      area.focus()
      area.select()
    }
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
  const {enter, exit, total, rate} = plan
  slider.max = total
  el.style.setProperty("--enter", percent(enter / total))
  el.style.setProperty("--exit", percent(exit / total))
  at(".pass-timeline").classList.toggle("tight", (exit - enter) / total < .28)
  at("[data-length]").textContent = fmt(Math.ceil(total))
  const tuning = rate !== 1
    ? `Velocità B ${rate > 1 ? "+" : "−"}${Math.abs(100 * (rate - 1)).toFixed(1).replace(".", ",")}%` : "Velocità originale"
  at(".pass-tuning").textContent = tuning
  const notes = mixNotes(first, second, plan, source, tuning)
  bindCopy(el, notes.text)
  at(".pass-source").textContent = [notes.entry, notes.cue].filter(Boolean).join("  ·  ")
  at(".pass-source").title = "Punti indicativi nei brani originali"
  const observer = new ResizeObserver(() => paintLanes(canvas, plan))
  observer.observe(canvas)
  paintLanes(canvas, plan)
  let lastSecond = -1
  const render = (time, force = false) => {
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
    renderArt(mix)
  }
  return {render, destroy: () => observer.disconnect()}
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
  let loopStart, loopEnd
  const close = (mode = "return") => {
    if (controller.signal.aborted) return
    controller.abort()
    stopPreview()
    view?.destroy()
    el.close()
    el.remove()
    finish(mode, plan?.continueAt(time))
  }
  function status(on) {
    playing = on
    play.innerHTML = use(on ? "pause" : "play")
    play.setAttribute("aria-label", on ? "Pausa" : time >= plan.total ? "Riascolta" : "Riproduci")
  }
  function pause() {
    if (!plan || !playing) return
    stopPreview()
    status(false)
    view.render(time, true)
  }
  function start(from = time) {
    if (!plan || controller.signal.aborted) return
    if (loop && (from < loopStart || from >= loopEnd)) from = loopStart
    if (from >= plan.total) from = 0
    if (ctx.state === "suspended") ctx.resume().catch(() => pause())
    time = from
    view.render(time, true)
    status(true)
    try {
      plan.play({
        from, until: loop ? loopEnd : plan.total,
        onTick(t) { time = t; view.render(time) },
        onEnd() {
          if (controller.signal.aborted) return
          if (loop) return start(loopStart)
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
    if (e.button || drag) return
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
      loopStart = Math.max(0, plan.enter - 1.5)
      loopEnd = Math.min(plan.total, plan.exit + 1.5)
      at(".pass-wait").hidden = true
      at(".pass-scene").removeAttribute("inert")
      view = timeline(el, plan, source, a, b, renderArt)
      play.focus({preventScroll: true})
      if (document.hidden) { status(false); view.render(0, true) }
      else start(0)
    } catch (_) { if (!controller.signal.aborted) close("error") }
  }
  return {prepare, close, pause, resume: () => { if (!playing) start() }, toggle}
}
