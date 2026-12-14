// All offsets refer to decoded audio. Only the public fromA/fromB include the file origin.
const tempo = bpm => Number.isFinite(bpm) && bpm > 0 ? bpm : 0

function playbackRate(a, b) {
  if (!a || !b) return 1
  let ratio = a / b
  if (ratio > 1.5) ratio /= 2
  else if (ratio < 0.67) ratio *= 2
  return ratio >= 0.88 && ratio <= 1.12 ? ratio : 1
}

export function mixPlan(a, b, dropB) {
  if (![a.duration, b.duration].every(n => Number.isFinite(n) && n > 0)) throw new Error("Audio vuoto")
  const rate = playbackRate(tempo(a.bpm), tempo(b.bpm))
  const bpm = tempo(a.bpm) || tempo(b.bpm) * rate
  const originA = a.from || 0, originB = b.from || 0
  const hasCue = Number.isFinite(dropB) && dropB >= originB && dropB < originB + b.duration
  const target = hasCue ? dropB - originB : b.duration * 0.3

  // Leave both a solo intro and a tail even for very short edits.
  const overlap = Math.min(8, a.duration * 0.6, b.duration / rate * 0.6)
  const offsetB = Math.max(0, Math.min(target - overlap * rate, b.duration - 2 * overlap * rate))
  let entryA = a.duration - overlap
  if (tempo(a.bpm) && tempo(b.bpm)) {
    // Move the entire window on A, not just B's start. A must still reach the end of the fade.
    const period = 60 / bpm
    const aligned = (a.phase || 0) - ((b.phase || 0) - offsetB) / rate
    const beat = aligned + Math.floor((entryA - aligned) / period) * period
    if (beat >= Math.min(1, entryA / 2)) entryA = Math.min(beat, entryA)
  }
  const enter = Math.min(6, entryA), exit = enter + overlap
  const total = enter + Math.min(overlap + 8, (b.duration - offsetB) / rate)
  const dropAt = hasCue ? enter + (target - offsetB) / rate : null
  const fade = total - Math.min(1, (total - exit) / 2, total - (dropAt ?? exit))
  const gains = t => {
    if (t < 0 || t >= total) return [0, 0]
    if (t <= enter) return [1, 0]
    if (t < exit) {
      const progress = (t - enter) / overlap
      return [1 - progress, progress]
    }
    return [0, t <= fade ? 1 : (total - t) / (total - fade)]
  }
  // Jumping into the last fraction of a short edit would instantly advance the queue.
  const continueAt = t => {
    const position = offsetB + Math.max(0, t - enter) * rate
    const end = b.trackDuration || originB + b.duration
    return originB + (end - (originB + position) < .5 ? offsetB : position)
  }
  return {total, enter, exit, fade, dropAt, rate, bpm, fromA: originA + entryA - enter, fromB: originB + offsetB, gains, continueAt}
}

// Each bin covers the same time range on both decks. The display applies gain separately.
export function timelinePeaks(buffer, total, start, end, offset, rate = 1, count = 650) {
  const peaks = new Float32Array(count)
  const channels = Array.from({length: buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i))
  const index = t => Math.max(0, Math.floor((offset + (t - start) * rate) * buffer.sampleRate))
  for (let i = 0; i < count; i++) {
    const mid = (i + 0.5) * total / count
    if (mid < start || mid >= end) continue
    const first = index(Math.max(start, i * total / count))
    const last = Math.min(buffer.length, index(Math.min(end, (i + 1) * total / count)))
    let peak = 0
    for (const ch of channels) {
      for (let j = first; j < last; j++) peak = Math.max(peak, Math.abs(ch[j]))
    }
    peaks[i] = Math.min(peak, 1)
  }
  return peaks
}
