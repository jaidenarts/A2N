// All offsets refer to decoded audio. Only the public fromA/fromB include the file origin.
const tempo = bpm => Number.isFinite(bpm) && bpm > 0 ? bpm : 0
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
const value = (n, fallback) => Number.isFinite(n) ? n : fallback

export function syncRate(a, b) {
  if (!tempo(a) || !tempo(b)) return null
  let ratio = a / b
  // For half-time and double-time tags, match the nearest musical pulse.
  if (ratio > Math.SQRT2) ratio /= 2
  else if (ratio < Math.SQRT1_2) ratio *= 2
  return ratio >= Math.SQRT1_2 && ratio <= Math.SQRT2 ? ratio : null
}

export function mixPlan(a, b, dropB, reference = null) {
  if (![a.duration, b.duration].every(n => Number.isFinite(n) && n > 0)) throw new Error("Audio vuoto")
  const rate = reference ? syncRate(a.bpm, b.bpm) : 1
  if (!rate) throw new Error("BPM non compatibili")
  const bpm = tempo(a.bpm) || tempo(b.bpm) * rate
  const originA = a.from || 0, originB = b.from || 0
  const hasCue = Number.isFinite(dropB) && dropB >= originB && dropB < originB + b.duration
  const target = hasCue ? dropB - originB : b.duration * (originB > 0 ? 0.5 : 0.3)

  // Leave both a solo intro and a tail even for very short edits.
  const overlap = Math.min(8, a.duration * 0.6, b.duration / rate * 0.6,
    reference ? reference.exit - reference.enter : Infinity)
  let offsetB = Math.max(0, Math.min(target - overlap * rate, b.duration - 2 * overlap * rate))
  let entryA = a.duration - overlap
  if (reference) {
    // Switching Sync must not move deck A. Choose the closest beat of B near the cue.
    entryA = reference.fromA - originA + reference.enter
    const periodA = 60 / a.bpm, periodB = 60 / b.bpm
    const phaseA = a.phase || 0
    const nearest = phaseA + Math.round((entryA - phaseA) / periodA) * periodA
    const aligned = (b.phase || 0) + (entryA - nearest) * rate
    const first = Math.ceil(-aligned / periodB)
    const last = Math.floor((b.duration - overlap * rate - aligned) / periodB)
    if (first <= last) offsetB = aligned + clamp(Math.round((offsetB - aligned) / periodB), first, last) * periodB
  } else if (tempo(a.bpm) && tempo(b.bpm)) {
    // Move the entire window on A, not just B's start. A must still reach the end of the fade.
    const period = 60 / bpm
    const aligned = (a.phase || 0) - ((b.phase || 0) - offsetB) / rate
    const beat = aligned + Math.floor((entryA - aligned) / period) * period
    if (beat >= Math.min(1, entryA / 2)) entryA = Math.min(beat, entryA)
  }
  const autoEnter = reference?.enter ?? Math.min(6, entryA), autoExit = autoEnter + overlap
  const total = autoEnter + Math.min(overlap + 8, (b.duration - offsetB) / rate)
  const fromA = reference?.fromA ?? originA + (entryA - autoEnter)
  const autoDrop = autoEnter + (target - offsetB) / rate
  const minimum = Math.min(0.5, overlap)
  const tail = Math.min(0.25, total - autoExit)
  const maxExit = Math.max(autoExit, Math.min(total - tail, autoEnter + (a.duration - entryA)))

  // B must cover the whole interval [enter, total]. Moving a fade handle must never
  // move the audio underneath it, while shifting B moves its cue by the same amount.
  const earliestB = autoEnter - offsetB / rate
  const minShift = Math.min(0, total - autoEnter - (b.duration - offsetB) / rate)
  const minEnter = shift => Math.max(0, earliestB + shift)
  const maxShift = enter => enter - earliestB

  function build(shift, enter, exit) {
    // At a hard stop, subtracting the minimum overlap can round past the current handle.
    const limits = {
      shift: [minShift, Math.max(shift, maxShift(enter))],
      enter: [Math.min(enter, minEnter(shift)), Math.max(enter, exit - minimum)],
      exit: [Math.min(exit, enter + minimum), maxExit]
    }
    const fromB = originB + Math.max(0, offsetB + (enter - autoEnter - shift) * rate)
    const beats = tempo(a.bpm) && tempo(b.bpm) ? [
      {origin: (a.phase || 0) - (entryA - autoEnter), period: 60 / a.bpm},
      {origin: (b.phase || 0) / rate + earliestB + shift, period: 60 / (b.bpm * rate)}
    ] : null
    const cue = autoDrop + shift
    const dropAt = hasCue && cue >= enter && cue < total ? cue : null
    const fade = total - Math.min(1, (total - exit) / 2, total - (dropAt ?? exit))
    const gains = t => {
      if (t < 0 || t >= total) return [0, 0]
      if (t <= enter) return [1, 0]
      if (t < exit) {
        const progress = (t - enter) / (exit - enter)
        return [1 - progress, progress]
      }
      return [0, t <= fade ? 1 : (total - t) / (total - fade)]
    }
    // Jumping into the last fraction of a short edit would instantly advance the queue.
    const continueAt = t => {
      const position = fromB + Math.max(0, t - enter) * rate
      return (b.trackDuration || originB + b.duration) - position < .5 ? fromB : position
    }
    function adjust(next = {}) {
      const s = value(next.shift, shift), start = value(next.enter, enter)
      const low = s === shift ? limits.enter[0] : 0
      const minOut = start === enter ? limits.exit[0] : Math.min(exit, low + minimum)
      const out = clamp(value(next.exit, exit), minOut, maxExit)
      const into = clamp(start, low, out === exit ? limits.enter[1] : out - minimum)
      return build(clamp(s, minShift, into === enter ? limits.shift[1] : maxShift(into)), into, out)
    }
    return {total, enter, exit, fade, dropAt, rate, bpm, fromA, fromB, gains, continueAt, shift, limits, beats, adjust}
  }
  return build(0, autoEnter, autoExit)
}

// Each bin covers the same time range on both decks. The display applies gain separately.
export function timelinePeaks(buffer, total, start, end, offset, rate = 1, count = 650) {
  const channels = Array.from({length: buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i))
  return samplePeaks(channels, buffer.sampleRate, total, start, end, offset, rate, count)
}

// Keep a millisecond envelope per decoded clip. Dragging only samples this index,
// never crosses back into AudioBuffer or scans an entire recording again.
export function peakSampler(buffer, total, rate = 1) {
  const count = Math.min(buffer.length, Math.ceil(buffer.duration * 1000))
  const samples = timelinePeaks(buffer, buffer.duration, 0, buffer.duration, 0, 1, count)
  const hz = count / buffer.duration
  return (start, end, offset) => samplePeaks([samples], hz, total, start, end, offset, rate, 650)
}

function samplePeaks(channels, hz, total, start, end, offset, rate, count) {
  const peaks = new Float32Array(count)
  const index = t => Math.floor((offset + (t - start) * rate) * hz)
  for (let i = 0; i < count; i++) {
    const mid = (i + 0.5) * total / count
    if (mid < start || mid >= end || index(mid) < 0 || index(mid) >= channels[0].length) continue
    const first = Math.max(0, index(Math.max(start, i * total / count)))
    const last = Math.min(channels[0].length, Math.max(first + 1, index(Math.min(end, (i + 1) * total / count))))
    let peak = 0
    for (const ch of channels) {
      for (let j = first; j < last; j++) peak = Math.max(peak, Math.abs(ch[j]))
    }
    peaks[i] = Math.min(peak, 1)
  }
  return peaks
}
