import {$, $$} from "./ui"

const round = seconds => Math.round(seconds * 100) / 100
const decimal = seconds => seconds.toFixed(2).replace(".", ",")
const delta = n => (n > 0 ? "+" : "") + decimal(n) + " s"
export function cueTime(time) {
  const ticks = Math.round(time * 100)
  return Math.floor(ticks / 6000) + ":" + decimal((ticks % 6000) / 100).padStart(5, "0")
}

export function mixEditor(el, initial, {pause, apply}) {
  const get = selector => $(selector, el)
  const plot = get(".pass-plot")
  const toggle = get("[data-adjust]"), reset = get("[data-reset]")
  const handles = $$("[data-edit]", el)
  const nudges = $$("[data-nudge]", el)
  let current = initial, editing = false, drag = null

  function refresh() {
    const {shift, enter, exit, limits, fromA, fromB} = current
    const modified = shift !== 0 || enter !== initial.enter || exit !== initial.exit
    reset.disabled = !modified
    get(".pass-offset").textContent = delta(round(shift))
    for (const handle of handles) {
      const field = handle.dataset.edit
      const [min, max] = limits[field]
      const text = field === "shift" ? delta(round(shift)) : cueTime(field === "enter" ? fromB : fromA + exit)
      handle.setAttribute("aria-valuemin", round(min))
      handle.setAttribute("aria-valuemax", round(max))
      handle.setAttribute("aria-valuenow", round(current[field]))
      handle.setAttribute("aria-valuetext", text)
      if (field !== "shift") $("span", handle).textContent = text
    }
    nudges[0].disabled = shift <= limits.shift[0] + .00001
    nudges[1].disabled = shift >= limits.shift[1] - .00001
    return modified
  }

  function update(plan, resume) {
    current = plan
    const modified = refresh()
    apply(plan, {editing, modified, resume})
  }

  toggle.disabled = false
  toggle.onclick = () => {
    if (drag) return
    editing = !editing
    el.classList.toggle("editing", editing)
    toggle.setAttribute("aria-expanded", String(editing))
    $("span", toggle).textContent = editing ? "Fine" : "Regola"
    update(current, false)
  }
  reset.onclick = () => { if (!drag) update(initial, pause()) }
  for (const button of nudges) {
    button.onclick = () => {
      if (!drag) update(current.adjust({shift: round(current.shift + Number(button.dataset.nudge) * .01)}), pause())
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
      drag = {id: e.pointerId, plan: current, x: e.clientX, width: plot.clientWidth, resume: pause()}
      handle.classList.add("held")
    }
    // Always use the original pointer and timeline. A label can stop moving at the edge.
    handle.onpointermove = e => {
      if (drag?.id !== e.pointerId) return
      const seconds = (e.clientX - drag.x) * drag.plan.total / drag.width
      const value = round(drag.plan[field] + seconds)
      if (value !== round(current[field])) update(drag.plan.adjust({[field]: value}), false)
    }
    handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = e => {
      if (drag?.id !== e.pointerId) return
      const prior = drag
      drag = null
      handle.classList.remove("held")
      update(e.type === "pointercancel" ? prior.plan : current, prior.resume && !document.hidden)
    }
  }
  refresh()
}
