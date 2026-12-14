import {$, coverHtml, isPhone, RM} from "./ui"

// Keep only the tap coordinates while the server saves. One cover per successful gesture.
export function crateFeedback(event, page, crateId, trackFor) {
  if (!event?.detail || RM() || !Element.prototype.animate) return () => {}
  const {clientX, clientY} = event
  const view = page.dataset.view

  return reply => {
    if (!reply?.added || RM() || !page.isConnected || page.dataset.view !== view || $("#np")) return
    const target = isPhone() ? $('#tabs a[href="/crate"] .ic') : $(`[data-crate-link="${crateId}"] i`, page)
    if (!target) return
    const rect = target.getBoundingClientRect()
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
    const side = target.closest(".crates")?.getBoundingClientRect()
    if (!rect.width || y < 0 || y > innerHeight || (side && (y < side.top || y > side.bottom))) return

    const track = trackFor(reply.added)
    if (!track) return
    const dx = clientX - x, dy = clientY - y
    // On wide screens, keep the gesture near its destination instead of crossing the workspace.
    const distance = Math.hypot(dx, dy)
    const fraction = distance > 520 ? 72 / distance : 1
    const chip = document.createElement("span")
    chip.setAttribute("aria-hidden", "true")
    chip.className = "crate-arrival"
    chip.style.cssText = `position:fixed;z-index:91;pointer-events:none;left:${x - 17}px;top:${y - 17}px;width:34px;height:34px;border-radius:9px;overflow:hidden;box-shadow:0 3px 14px #0006`
    chip.innerHTML = coverHtml(track, "span")
    document.body.append(chip)

    const flight = chip.animate([
      {transform: `translate(${dx * fraction}px,${dy * fraction}px) scale(.9)`, opacity: .8},
      {transform: "translate(0,0) scale(.7)", opacity: 1, offset: .78},
      {transform: "translate(0,0) scale(.4)", opacity: 0}
    ], {duration: 260, easing: "cubic-bezier(.22,.65,.36,1)"})
    flight.onfinish = flight.oncancel = () => chip.remove()
    target.animate([{transform: "scale(1)"}, {transform: "scale(1.16)"}, {transform: "scale(1)"}],
      {duration: 165, delay: 120, easing: "ease-out"})
  }
}
