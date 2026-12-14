import {mixPlan, peakSampler, syncRate} from "./mix_plan.js"
import {lockPitch} from "./pitch_lock.js"
import {connectFilter} from "./mix_filters.js"

const SEG = 34
const MAX_FILE = 45e6
let current = null

export const previewing = () => current !== null
export function stopPreview() { current?.stop() }
export function filterPreview(enabled) { current?.setFilter(enabled) }

// Called from a user gesture, including resume on mobile.
export function audioContext() {
  const C = window.AudioContext || window.webkitAudioContext
  if (!window.__a2nCtx || window.__a2nCtx.state === "closed") window.__a2nCtx = new C()
  window.__a2nCtx.resume?.()
  return window.__a2nCtx
}

function check(signal) {
  if (signal?.aborted) throw signal.reason || new DOMException("Interrotto", "AbortError")
}

export async function prepareTransition({ctx, a, b, urlA, urlB, dropB = null, signal}) {
  check(signal)
  const controller = new AbortController()
  const abort = () => controller.abort(signal.reason)
  signal?.addEventListener("abort", abort, {once: true})
  let segments
  try {
    segments = await Promise.all([
      segment(ctx, urlA, a, true, null, controller.signal),
      segment(ctx, urlB, b, false, dropB, controller.signal)
    ])
  } catch (error) {
    controller.abort()
    throw error
  } finally {
    signal?.removeEventListener("abort", abort)
  }
  check(signal)
  const [first, second] = segments
  const describe = ({buf, from}, bpm) => ({
    from, duration: buf.duration, bpm, phase: a.bpm && b.bpm ? beatPhase(buf, bpm) : 0
  })
  const left = describe(first, a.bpm)
  const right = {...describe(second, b.bpm), trackDuration: b.dur}
  const original = mixPlan(left, right, dropB)
  const ratio = syncRate(left.bpm, right.bpm)
  let synced
  async function synchronize() {
    check(signal)
    if (!ratio) throw new Error("BPM non disponibili")
    if (!synced) {
      synced = lockPitch(ctx, second.buf, ratio, signal).then(buffer => {
        check(signal)
        return deck(mixPlan(left, right, dropB, original), buffer)
      }).catch(error => { synced = null; throw error })
    }
    return synced
  }

  function deck(base, bufferB) {
    const {total, rate} = base
    const sampleA = peakSampler(first.buf, total), sampleB = peakSampler(bufferB, total)
    const offsetA = Math.max(0, base.fromA - first.from)
    const guideA = sampleA(0, total, offsetA)
    function playable(plan) {
      const {enter, exit, fromB} = plan
      // The processed buffer is already at target tempo. File cues stay in original seconds.
      const offsetB = Math.max(0, (fromB - second.from) / rate)
      const tracks = [
        {buf: first.buf, start: 0, end: exit, offset: offsetA},
        {buf: bufferB, start: enter, end: total, offset: offsetB}
      ]
      return {
        ...plan, syncRate: ratio, synchronize,
        guideA, guideB: sampleB(0, total, offsetB - enter),
        peaksA: sampleA(0, exit, offsetA), peaksB: sampleB(enter, total, offsetB),
        adjust: values => playable(plan.adjust(values)),
        play: options => play(ctx, tracks, plan, signal, options)
      }
    }
    return playable(base)
  }
  return deck(original, second.buf)
}

function play(ctx, tracks, plan, signal, {from = 0, until, loopStart, filtered = false, blend = false, onTick, onEnd} = {}) {
  check(signal)
  const {enter, exit, fade, total, gains} = plan
  const startTime = ctx.currentTime + 0.008
  // The playhead follows animation frames. Use the audio clock to keep A in phase on Sync.
  const overlap = blend && current ? .025 : 0
  if (overlap) {
    from = current.position(startTime)
    current.replace(startTime, overlap)
  } else stopPreview()
  until = Number.isFinite(until) ? Math.max(0, Math.min(total, until)) : total
  from = Number.isFinite(from) ? Math.max(0, from) : 0
  const period = Number.isFinite(loopStart) && loopStart >= 0 && loopStart < until ? until - loopStart : 0
  if (period && (from < loopStart || from >= until)) from = loopStart
  if (from >= until) { onTick?.(until); onEnd?.(); return }
  const firstEnd = startTime + (until - from)
  const nodes = new Set()
  let raf, nextAt = firstEnd
  const session = {
    stop: () => finish(false),
    replace: (at, duration) => finish(false, at, duration),
    position: now => now < firstEnd ? from + Math.max(0, now - startTime)
      : period ? loopStart + (now - firstEnd) % period : until,
    setFilter(enabled) {
      filtered = enabled
      for (const node of nodes) node.filter.set(enabled)
    }
  }
  function finish(natural, at = 0, duration = .005) {
    if (current !== session) return
    current = null
    signal?.removeEventListener("abort", session.stop)
    cancelAnimationFrame(raf)
    for (const {source, gain, filter, start, end} of nodes) {
      source.onended = null
      const release = () => { source.disconnect(); filter?.disconnect(); gain.disconnect() }
      const now = ctx.currentTime
      // Silence the previous slice just before the new one starts when seeking mid-beat.
      if (!natural && ctx.state === "running" && now > start && now < end) {
        const hold = Math.min(end, Math.max(at, now))
        const stop = Math.min(hold + duration, end)
        const level = gain.gain.value
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(level, now)
        if (hold > now) gain.gain.setValueAtTime(level, hold)
        gain.gain.linearRampToValueAtTime(0, stop)
        source.onended = release
        source.stop(stop)
        continue
      }
      try { source.stop() } catch (_) {}
      release()
    }
    if (natural) { onTick?.(until); onEnd?.() }
  }
  function tick() {
    if (current !== session) return
    const now = ctx.currentTime
    if (!period && now >= firstEnd) return finish(true)
    onTick?.(session.position(now))
    if (current === session) raf = requestAnimationFrame(tick)
  }

  // Keep one full pass queued. If JS stalls longer than that, rejoin the audio clock in phase.
  function queueNext() {
    const when = Math.max(nextAt, ctx.currentTime)
    const skipped = (when - nextAt) % period
    nextAt = when + (period - skipped)
    schedule(loopStart + skipped, when)
  }

  function schedule(begin, when) {
    const clock = t => when + (t - begin)
    const pass = []
    tracks.forEach(({buf, start, end, offset}, i) => {
      if (begin >= end || until <= start) return
      // Only source nodes are single-use. Pause, seek and replay all reuse the decoded buffers.
      const source = ctx.createBufferSource(), gain = ctx.createGain()
      const at = Math.max(start, begin), stop = Math.min(end, until)
      const node = {source, gain, start: clock(at), end: clock(stop)}
      pass.push(node)
      nodes.add(node)
      source.buffer = buf
      source.playbackRate.value = 1
      node.filter = connectFilter(ctx, source, gain, {lane: i, at, stop, enter, exit, clock, enabled: filtered})
      gain.connect(ctx.destination)
      // Short ramps avoid clicks when a seek or a loop cuts through a non-zero waveform.
      const edge = Math.min(0.005, (stop - at) / 3)
      const attack = overlap && when === startTime && begin === at ? Math.min(overlap, (stop - at) / 3) : edge
      const first = at + attack, last = stop - edge
      gain.gain.setValueAtTime(0, clock(at))
      gain.gain.linearRampToValueAtTime(gains(first)[i], clock(first))
      for (const t of [enter, exit, fade]) {
        if (t > first && t < last) gain.gain.linearRampToValueAtTime(gains(t)[i], clock(t))
      }
      gain.gain.linearRampToValueAtTime(gains(last)[i], clock(last))
      gain.gain.linearRampToValueAtTime(0, clock(stop))
      if (i === 1 || until <= enter) source.onended = () => {
        if (current !== session || !nodes.has(node)) return
        if (!period) return finish(true)
        for (const n of pass) {
          nodes.delete(n)
          n.source.disconnect()
          n.filter.disconnect()
          n.gain.disconnect()
        }
        queueNext()
      }
      source.start(clock(at), offset + (at - start))
      source.stop(clock(stop))
    })
  }

  current = session
  signal?.addEventListener("abort", session.stop, {once: true})
  try {
    schedule(from, startTime)
    if (period) queueNext()
    raf = requestAnimationFrame(tick)
  } catch (error) {
    session.stop()
    throw error
  }
}

// A ends at the tail of the decoded file. B keeps room on both sides of the requested cue.
function windowStart(duration, tail, cue) {
  const last = Math.max(0, duration - SEG)
  if (tail) return last
  const target = Number.isFinite(cue) && cue >= 0 && cue < duration ? cue : duration * 0.3
  return Math.min(last, Math.max(0, target - SEG / 2))
}

async function segment(ctx, url, track, tail, cue, signal) {
  const {size, dur} = track
  const start = windowStart(dur || 0, tail, cue)
  const partial = size > 1e6 && dur > SEG
  const begin = partial ? Math.floor(start * size / dur) : 0
  const end = partial ? Math.min(size - 1, Math.ceil((start + SEG) * size / dur) + 65536) : 0
  if (partial) {
    let whole = false
    try {
      const response = await fetch(url, {signal, headers: {Range: `bytes=${begin}-${end}`}})
      if (response.ok) {
        whole = response.status === 200
        if (whole && size > MAX_FILE) {
          await response.body?.cancel()
          throw new Error("File troppo grande per la prova")
        }
        const buf = await decode(ctx, response, signal)
        if (whole) return fullWindow(ctx, buf, tail, cue)
        const range = /^bytes (\d+)-(\d+)\/(\d+)/i.exec(response.headers.get("Content-Range") || "")
        const first = range ? Number(range[1]) : begin
        const last = range ? Number(range[2]) : end
        const bytes = range ? Number(range[3]) : size
        if (!first && last + 1 >= bytes) return fullWindow(ctx, buf, tail, cue)
        // The bitrate can vary. At EOF the decoded duration gives a better origin than a byte ratio.
        const from = !first ? 0 : last + 1 >= bytes ? Math.max(0, dur - buf.duration) : first * dur / bytes
        const needsCue = !tail && Number.isFinite(cue) && cue >= 0 && cue < dur
        if (buf.duration >= 8 && (!needsCue || (cue >= from && cue < from + buf.duration))) return {buf, from}
      }
    } catch (error) {
      check(signal)
      if (whole || size > MAX_FILE) throw error
    }
  }
  check(signal)
  if (size > MAX_FILE) throw new Error("File troppo grande per la prova")
  const response = await fetch(url, {signal})
  if (!response.ok) throw new Error("File non disponibile")
  return fullWindow(ctx, await decode(ctx, response, signal), tail, cue)
}

// decodeAudioData cannot be cancelled by the browser. Discard its result on abort immediately.
async function decode(ctx, response, signal) {
  if (Number(response.headers.get("Content-Length")) > MAX_FILE) {
    await response.body?.cancel()
    throw new Error("File troppo grande per la prova")
  }
  const bytes = await response.arrayBuffer()
  check(signal)
  if (bytes.byteLength > MAX_FILE) throw new Error("File troppo grande per la prova")
  let abort
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason || new DOMException("Interrotto", "AbortError"))
    signal.addEventListener("abort", abort, {once: true})
  })
  try {
    const buf = await Promise.race([ctx.decodeAudioData(bytes), cancelled])
    if (!buf?.duration) throw new Error("Audio vuoto")
    return buf
  } finally {
    signal.removeEventListener("abort", abort)
  }
}

// Some servers ignore Range. Keep only the selected PCM window for subsequent seeks.
function fullWindow(ctx, buf, tail, cue) {
  if (buf.duration <= SEG) return {buf, from: 0}
  const length = Math.round(SEG * buf.sampleRate)
  const first = tail ? buf.length - length : Math.round(windowStart(buf.duration, false, cue) * buf.sampleRate)
  const part = ctx.createBuffer(buf.numberOfChannels, length, buf.sampleRate)
  for (let i = 0; i < buf.numberOfChannels; i++) {
    part.getChannelData(i).set(buf.getChannelData(i).subarray(first, first + length))
  }
  return {buf: part, from: first / buf.sampleRate}
}

// Dove cade la prima battuta (secondi) nel pezzo: inviluppo della cassa (passa-basso ~160 Hz),
// salite di energia, poi un pettine al passo dei BPM: vince lo sfasamento che somma più colpi.
export function beatPhase(buf, bpm) {
  if (!Number.isFinite(bpm) || bpm <= 0) return 0
  const ch = buf.getChannelData(0), sr = buf.sampleRate
  const hop = Math.max(64, Math.round(sr / 344)), fps = sr / hop, frames = Math.floor(ch.length / hop)
  const a = 1 - Math.exp(-2 * Math.PI * 160 / sr), c = 1 - Math.exp(-2 * Math.PI * 25 / sr)
  const env = new Float32Array(frames)
  let y = 0, z = 0
  for (let f = 0; f < frames; f++) {
    const o = f * hop
    for (let i = 0; i < hop; i++) { y += a * (ch[o + i] - y); z += c * (y * y - z) }
    env[f] = Math.log1p(z * 1000)
  }
  const on = new Float32Array(frames)
  for (let f = 1; f < frames; f++) on[f] = Math.max(0, env[f] - env[f - 1])
  const P = fps * 60 / bpm
  let best = -1, at = 0
  for (let p = 0; p < P; p += 0.25) {
    let s = 0
    for (let x = p; x < frames - 1; x += P) { const i = Math.floor(x), t = x - i; s += on[i] * (1 - t) + on[i + 1] * t }
    if (s > best) { best = s; at = p }
  }
  return at / fps
}
