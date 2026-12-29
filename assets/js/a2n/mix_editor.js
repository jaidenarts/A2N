import {$, $$} from "./ui"

const round = seconds => Math.round(seconds * 100) / 100
const decimal = seconds => seconds.toFixed(2).replace(".", ",")
const delta = n => (n > 0 ? "+" : n < 0 ? "−" : "") + decimal(Math.abs(n)) + " s"
// 118 o 118,4
export const bpmText = n => `${+n.toFixed(1)} BPM`.replace(".", ",")
export function cueTime(time) {
  const ticks = Math.round(time * 100)
  return Math.floor(ticks / 6000) + ":" + decimal((ticks % 6000) / 100).padStart(5, "0")
}

// Si regola toccando ciò che si vede, senza un modo a parte: i due bordi, l'onda di chi entra, il passo da 10 ms.
// `tap`: un tocco senza trascinare, sull'onda di sotto o su un bordo, va in quel punto. `say`: perché il Sync non si può usare
export function mixEditor(el, initial, {pause, apply, tap, say, names, signal}) {
  const get = selector => $(selector, el)
  const scene = get(".pass-scene"), reset = get("[data-reset]"), play = get("[data-listen]")
  const handles = $$("[data-edit]", el)
  const nudges = $$("[data-nudge]", el)
  const sync = get("[data-sync]"), filter = get("[data-filter]")
  const target = initial.beats && initial.syncRate ? 60 * initial.syncRate / initial.beats[1].period : null
  const why = !initial.beats ? `Per il Sync mancano i BPM di ${names}` : !target ? "Per il Sync i due tempi sono troppo lontani" :
    initial.syncRate === 1 ? "I due brani sono già allo stesso tempo" : ""
  sync.setAttribute("aria-disabled", String(!!why))
  let current = initial, drag = null
  let filters = false, pending = null, deferred = null

  function refresh() {
    const {shift, enter, exit, limits, fromA, fromB} = current
    const modified = shift !== 0 || enter !== initial.enter || exit !== initial.exit || current.rate !== 1
    reset.disabled = !modified && !filters && !pending
    sync.setAttribute("aria-pressed", String(current.rate !== 1))
    sync.setAttribute("aria-busy", String(!!pending))
    sync.textContent = current.rate !== 1 ? bpmText(target) : "Sync"
    filter.setAttribute("aria-pressed", String(filters))
    get(".pass-offset").textContent = delta(round(shift))
    for (const handle of handles) {
      const field = handle.dataset.edit
      const [min, max] = limits[field]
      const text = field === "shift" ? delta(round(shift)) : cueTime(field === "enter" ? fromB : fromA + exit)
      handle.setAttribute("aria-valuemin", round(min))
      handle.setAttribute("aria-valuemax", round(max))
      handle.setAttribute("aria-valuenow", round(current[field]))
      handle.setAttribute("aria-valuetext", text)
      if (field !== "shift") $("b", handle).textContent = text
    }
    nudges[0].disabled = shift <= limits.shift[0] + .00001
    nudges[1].disabled = shift >= limits.shift[1] - .00001
    return modified
  }

  function update(plan, resume) {
    current = plan
    const modified = refresh()
    apply(plan, {modified, resume, filters})
  }

  function changeTempo(base) {
    // A worker can finish while the pointer is down. Keep the gesture's original scale.
    if (drag) { deferred = base; return }
    pending = deferred = null
    const {enter, exit, shift} = current
    update(base.adjust({enter, exit, shift}), false)
  }

  sync.onclick = async () => {
    if (drag) return
    if (why) return say(why)
    if (pending || current.rate !== 1) return changeTempo(initial)
    const request = pending = initial.synchronize()
    refresh()
    try {
      const base = await request
      if (pending === request && !signal.aborted) changeTempo(base)
    } catch (_) {
      if (pending !== request || signal.aborted) return
      pending = null
      say("Il Sync non è riuscito: riprova")
      refresh()
    }
  }
  filter.onclick = () => {
    if (drag) return
    filters = !filters
    update(current, false)
  }
  // Un pulsante che si spegne sotto il fuoco lo lascia cadere fuori dalla finestra: spazio e frecce smetterebbero di rispondere
  function keepFocus(button, run) {
    const focused = document.activeElement === button, keys = focused && button.matches(":focus-visible")
    run()
    if (focused && button.disabled) play.focus({preventScroll: true, focusVisible: keys})
  }
  reset.onclick = () => {
    if (drag) return
    pending = deferred = null
    filters = false
    keepFocus(reset, () => update(initial, pause()))
  }
  for (const button of nudges) {
    button.onclick = () => {
      if (!drag) keepFocus(button, () => update(current.adjust({shift: round(current.shift + Number(button.dataset.nudge) * .01)}), pause()))
    }
  }

  for (const handle of handles) {
    const field = handle.dataset.edit
    handle.onkeydown = e => {
      if (drag || e.altKey || e.ctrlKey || e.metaKey) return
      const step = e.shiftKey ? .1 : .01
      const [min, max] = current.limits[field]
      const up = round(current[field] + step), down = round(current[field] - step)
      const value = {Home: min, End: max, ArrowLeft: down, ArrowDown: down, ArrowRight: up, ArrowUp: up}[e.key]
      if (value == null) return
      e.preventDefault()
      e.stopPropagation()
      update(current.adjust({[field]: value}), pause())
    }
    handle.onpointerdown = e => {
      if (e.button || !e.isPrimary || drag) return
      e.preventDefault()
      if (e.pointerType === "mouse") handle.focus({preventScroll: true})
      handle.setPointerCapture(e.pointerId)
      drag = {id: e.pointerId, plan: current, x: e.clientX, width: scene.clientWidth, moved: false}
    }
    // Always use the original pointer and timeline. Below 4 points it is still a tap, and the music goes on.
    handle.onpointermove = e => {
      if (drag?.id !== e.pointerId) return
      if (!drag.moved) {
        if (Math.abs(e.clientX - drag.x) < 4) return
        drag.moved = true
        drag.resume = pause()
        handle.classList.add("held")
      }
      const seconds = (e.clientX - drag.x) * drag.plan.total / drag.width
      const value = round(drag.plan[field] + seconds)
      if (value !== round(current[field])) update(drag.plan.adjust({[field]: value}), false)
    }
    handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = e => {
      if (drag?.id !== e.pointerId) return
      const prior = drag
      drag = null
      handle.classList.remove("held")
      if (prior.moved) update(e.type === "pointercancel" ? prior.plan : current, prior.resume && !document.hidden)
      else if (e.type === "pointerup") tap(e.clientX)
      if (deferred) changeTempo(deferred)
    }
  }
  refresh()
}
