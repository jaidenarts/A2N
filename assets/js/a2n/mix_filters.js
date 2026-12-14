// One filter per scheduled source, including the next loop. Only the audio clock
// drives the sweep, so slow frames cannot move it relative to the crossfade.
export function connectFilter(ctx, source, gain, {lane, at, stop, enter, exit, clock, enabled}) {
  if (!ctx.createBiquadFilter || Math.max(at, enter) >= Math.min(stop, exit)) {
    source.connect(gain)
    return {set() {}, disconnect() {}}
  }

  const outgoing = lane === 0, nyquist = ctx.sampleRate / 2
  const bypass = outgoing ? 0 : nyquist
  const low = outgoing ? 15 : 240, high = outgoing ? Math.min(2000, nyquist) : nyquist
  const start = clock(at), first = clock(enter), last = clock(exit)
  const begin = Math.max(start, first), end = Math.min(clock(stop), last)
  const cutoff = t => t >= last ? high : low * (high / low) ** ((t - first) / (last - first))
  const filter = ctx.createBiquadFilter(), frequency = filter.frequency
  filter.type = outgoing ? "highpass" : "lowpass"
  // Web Audio expresses low/high-pass Q in dB. A Butterworth response avoids a resonant boost.
  filter.Q.value = -10 * Math.log10(2)
  frequency.value = bypass
  source.connect(filter)
  filter.connect(gain)

  let active = !!enabled, released = false
  function sweep(now, level) {
    const from = Math.max(begin, now)
    if (from >= end) return
    // At a seek or a future source start the gain is zero. On an audible
    // source, glide from its actual cutoff to the curve instead of jumping.
    let join = from
    if ((level !== undefined && now >= begin) || (start < begin && now <= begin)) {
      join = Math.min(end, from + .05)
      frequency.setValueAtTime(now >= begin ? (level ?? bypass) : bypass, from)
      frequency.linearRampToValueAtTime(cutoff(join), join)
    } else {
      frequency.setValueAtTime(cutoff(from), from)
    }
    if (join < end) frequency.exponentialRampToValueAtTime(cutoff(end), end)
    if (outgoing && exit < stop) frequency.setValueAtTime(bypass, last)
  }

  if (active) sweep(ctx.currentTime)
  return {
    set(on) {
      const now = ctx.currentTime
      if (released || now >= end || active === !!on) return
      active = !!on
      const level = frequency.value
      frequency.cancelScheduledValues(now)
      if (active) sweep(now, level)
      else if (now >= begin) {
        frequency.setValueAtTime(level, now)
        frequency.linearRampToValueAtTime(bypass, Math.min(end, now + .05))
      }
    },
    disconnect() {
      if (!released) filter.disconnect()
      released = true
    }
  }
}
