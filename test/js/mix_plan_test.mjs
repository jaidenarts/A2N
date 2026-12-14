import assert from "node:assert/strict"
import {test} from "node:test"
import {mixPlan, timelinePeaks} from "../../assets/js/a2n/mix_plan.js"
import {prepareTransition, previewing, stopPreview} from "../../assets/js/a2n/transition.js"
import {stretchChannels} from "../../assets/js/a2n/time_stretch.js"

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} ≠ ${b}`)

test("the outro overlaps B at the cue, with file origins and half-tempo beat matching", () => {
  const a = {duration: 34, from: 146, bpm: 126, phase: 0.21}
  const b = {duration: 34, from: 36, bpm: 60, phase: 0.06}
  const original = mixPlan(a, b, 60)
  near(original.rate, 1)
  const p = mixPlan(a, b, 60, original)
  near(p.rate, 1.05)
  near(p.fromA, original.fromA)
  near(p.fromB + (p.dropAt - p.enter) * p.rate, 60)
  assert.ok(Math.abs(p.dropAt - p.exit) <= 30 / (b.bpm * p.rate))
  const cycles = (p.fromA - a.from + p.enter - a.phase + (b.phase - p.fromB + b.from) / p.rate) * p.bpm / 60
  near(cycles, Math.round(cycles))
  assert.deepEqual(p.gains(0), [1, 0])
  assert.deepEqual(p.gains((p.enter + p.exit) / 2), [0.5, 0.5])
  assert.deepEqual(p.gains(p.exit), [0, 1])
  assert.deepEqual(p.gains(p.total), [0, 0])
  assert.equal(mixPlan(a, {...b, bpm: 160}, null).rate, 1)
})

test("sync anchors A and matches beat phase even for 100 and 120 BPM or a faster master", () => {
  for (const [aBpm, bBpm] of [[100, 120], [120, 100], [125, 128], [130, 130]]) {
    const a = {duration: 34, from: 67, bpm: aBpm, phase: .13}
    const b = {duration: 34, from: 12, bpm: bBpm, phase: .21}
    const original = mixPlan(a, b, 29)
    const sync = mixPlan(a, b, 29, original)
    near(original.rate, 1)
    near(sync.rate * bBpm, aBpm)
    near(sync.fromA, original.fromA)
    const [one, two] = sync.beats
    near(one.period, two.period)
    const cycles = (one.origin - two.origin) / one.period
    near(cycles, Math.round(cycles))
    const edited = sync.adjust({enter: 7, exit: 12, shift: -.38})
    near(edited.fromA, original.fromA)
    near(edited.continueAt(9), edited.fromB + 2 * sync.rate)
    near(edited.fromB + (edited.dropAt - edited.enter) * sync.rate, 29)
  }
})

test("continuing on B keeps the playhead except at the end of a short edit", () => {
  const short = mixPlan({duration: 40}, {duration: 10}, 9.8)
  assert.equal(short.continueAt(short.total), short.fromB)
  assert.equal(short.continueAt(short.enter + 2), short.fromB + 2)
  const long = mixPlan({duration: 34}, {duration: 34, from: 55, trackDuration: 210}, 73)
  assert.equal(long.continueAt(0), long.fromB)
  assert.equal(long.continueAt(long.total), long.fromB + (long.total - long.enter) * long.rate)
})

test("moving B shifts its cue and beat grid while each fade handle leaves the alignment intact", () => {
  const a = {duration: 34, from: 146, bpm: 126, phase: 0.21}
  const b = {duration: 34, from: 43, bpm: 120, phase: 0.06}
  const auto = mixPlan(a, b, 60)
  const moved = auto.adjust({shift: 1.25})
  const edited = moved.adjust({enter: 8}).adjust({exit: 12})
  assert.equal(auto.shift, 0)
  assert.ok(auto.limits.shift[0] < -1 && auto.limits.shift[1] > 1)
  assert.equal(moved.enter, auto.enter)
  assert.equal(moved.exit, auto.exit)
  assert.deepEqual([edited.enter, edited.exit, edited.shift], [8, 12, 1.25])
  assert.deepEqual(edited.beats, moved.beats)
  assert.deepEqual(edited.beats[0], auto.beats[0])
  near(auto.beats[0].origin, a.phase - (auto.fromA - a.from))
  near(edited.beats[0].period, 60 / a.bpm)
  near(edited.beats[1].period, 60 / (b.bpm * edited.rate))
  near(edited.beats[1].origin - auto.beats[1].origin, 1.25)
  near(edited.beats[1].origin, edited.enter + (b.phase - (edited.fromB - b.from)) / edited.rate)
  near(edited.fromB, auto.fromB + (8 - auto.enter - 1.25) * auto.rate)
  near(edited.dropAt, auto.dropAt + 1.25)
  near(edited.continueAt(10), moved.continueAt(10))
  near(edited.continueAt(edited.dropAt), 60)
  assert.deepEqual(edited.gains(10), [0.5, 0.5])
  const reset = edited.adjust(auto)
  assert.deepEqual(reset.limits, auto.limits)
  assert.deepEqual(reset.beats, auto.beats)
  assert.equal(mixPlan(a, {...b, bpm: null}, 60).beats, null)
  assert.equal(mixPlan({...a, bpm: 0}, b, 60).beats, null)
  const different = mixPlan({...a, bpm: 100}, b, 60)
  assert.deepEqual(different.beats.map(grid => grid.period), [0.6, 0.5])
})

test("the cue reappears after dragging B back into the audible range", () => {
  const auto = mixPlan({duration: 34}, {duration: 34}, 17)
  const early = auto.adjust({shift: -100})
  const late = auto.adjust({shift: 100})
  assert.equal(early.shift, auto.limits.shift[0])
  assert.equal(late.shift, auto.limits.shift[1])
  assert.equal(early.dropAt, null)
  assert.equal(late.dropAt, null)
  near(early.adjust({shift: 0}).dropAt, auto.dropAt)
  near(late.adjust({shift: 0}).dropAt, auto.dropAt)
})

test("moving one control against either edge never exposes missing audio or collapses a short fade", () => {
  for (const x of [0.2, 1.1, 3.1, 7, 34]) for (const y of [0.3, 5, 17, 34]) {
    for (const cue of [null, 0, y / 2, y - 0.01]) {
      const auto = mixPlan({duration: x, from: 11, bpm: 124}, {duration: y, from: 5, bpm: 130}, cue == null ? null : cue + 5)
      let p = auto
      for (const key of ["shift", "enter", "exit", "enter", "shift", "exit"]) {
        for (const side of [0, 1]) {
          const next = p.adjust({[key]: side ? 1e4 : -1e4})
          near(next[key], p.limits[key][side])
          for (const other of ["shift", "enter", "exit"]) {
            if (other !== key) near(next[other], p[other])
            const [low, high] = next.limits[other]
            assert.ok(next[other] >= low && next[other] <= high)
          }
          assert.ok(next.enter >= 0 && next.exit < auto.total)
          assert.ok(next.exit - next.enter >= Math.min(0.5, auto.exit - auto.enter) - 1e-8)
          assert.ok(next.fromA >= 11 && next.fromA + next.exit <= 11 + x + 1e-8)
          assert.ok(next.fromB >= 5 && next.fromB + (next.total - next.enter) * next.rate <= 5 + y + 1e-8)
          for (const fixed of ["total", "fromA", "rate"]) assert.equal(next[fixed], auto[fixed])
          near(next.fromB, auto.fromB + (next.enter - auto.enter - next.shift) * auto.rate)
          p = next
        }
      }
    }
  }
})

test("short edits, missing cues and late drops stay inside the decoded sound", () => {
  for (const x of [0.2, 3, 12, 34]) for (const y of [0.4, 4, 9, 34]) {
    for (const cue of [null, 0, y / 2, y - 0.01, y, y + 1]) {
      const p = mixPlan({duration: x, bpm: 128}, {duration: y, bpm: 124}, cue)
      assert.ok(0 < p.enter && p.enter < p.exit && p.exit < p.total)
      assert.ok(p.fromA >= 0 && p.fromA + p.exit <= x + 1e-8)
      assert.ok(p.fromB >= 0 && p.fromB + (p.total - p.enter) * p.rate <= y + 1e-8)
      if (cue == null || cue >= y) assert.equal(p.dropAt, null)
      else {
        assert.ok(p.enter <= p.dropAt && p.dropAt < p.total)
        near(p.fromB + (p.dropAt - p.enter) * p.rate, cue)
      }
    }
  }
})

function pcm(channels, length, sampleRate) {
  const samples = Array.from({length: channels}, () => new Float32Array(length))
  return {length, sampleRate, numberOfChannels: channels, duration: length / sampleRate, getChannelData: i => samples[i]}
}

test("PCM peaks follow offsets and speed, include both channels and leave silent regions blank", () => {
  const buf = pcm(2, 100, 10)
  buf.getChannelData(0).fill(0.25)
  buf.getChannelData(1)[58] = -1.2
  const p = timelinePeaks(buf, 6, 2, 5, 2, 2, 6)
  assert.deepEqual([...p], [0, 0, 0.25, 1, 0.25, 0])
})

// Use a controllable audio clock so scheduling can be checked without a browser or wall-clock timers.
function engine(t, responses) {
  const requests = [], sources = [], frames = new Map()
  let serial = 0, decodes = 0
  const {fetch, requestAnimationFrame, cancelAnimationFrame} = globalThis
  t.after(() => {
    stopPreview()
    Object.assign(globalThis, {fetch, requestAnimationFrame, cancelAnimationFrame})
  })
  globalThis.requestAnimationFrame = fn => { frames.set(++serial, fn); return serial }
  globalThis.cancelAnimationFrame = id => frames.delete(id)
  globalThis.fetch = async (url, opts) => {
    requests.push({url, opts})
    const [duration, range] = responses[url]
    return new Response(new Uint8Array([duration]), range ? {status: 206, headers: {"Content-Range": range}} : {})
  }
  const ctx = {
    currentTime: 10, state: "running", createBuffer: pcm,
    async decodeAudioData(bytes) {
      decodes++
      const buf = pcm(1, new Uint8Array(bytes)[0] * 1000, 1000)
      buf.getChannelData(0).fill(0.5)
      return buf
    },
    createGain: () => ({gain: {value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}}, connect() {}, disconnect() {}}),
    createBufferSource() {
      const node = {
        playbackRate: {}, connect() {}, disconnect() {},
        start(when, offset) { this.when = when; this.offset = offset },
        stop(when) { this.stopAt = when }
      }
      sources.push(node)
      return node
    }
  }
  const frame = () => {
    const callbacks = [...frames.values()]
    frames.clear()
    callbacks.forEach(fn => fn())
  }
  return {ctx, requests, sources, frame, decodes: () => decodes}
}

function trackWorkers(t) {
  const workers = []
  const {Worker, document} = globalThis
  t.after(() => Object.assign(globalThis, {Worker, document}))
  globalThis.document = {body: {dataset: {stretchWorker: "/worker-version.js"}}}
  globalThis.Worker = class {
    constructor(url) {
      assert.equal(url, "/worker-version.js")
      workers.push(this)
    }
    postMessage(data, transfer) { this.data = structuredClone(data, {transfer}) }
    finish() {
      const {channels, sampleRate, rate} = this.data
      this.onmessage({data: stretchChannels(channels, sampleRate, rate)})
    }
    terminate() { this.stopped = true }
  }
  return workers
}

test("Sync renders once, plays the locked buffer at unity and keeps original file times", async t => {
  const {ctx, sources, requests} = engine(t, {A: [34], B: [34]})
  const workers = trackWorkers(t)
  const auto = await prepareTransition({ctx, a: {bpm: 100}, b: {bpm: 120}, urlA: "A", urlB: "B", dropB: 17})
  assert.equal(workers.length, 0)
  const pending = auto.synchronize()
  near(workers[0].data.rate, 100 / 120)
  auto.play()
  const original = sources[1].buffer
  assert.ok(original.getChannelData(0).length > 0)
  workers[0].finish()
  const locked = await pending
  assert.equal(await auto.synchronize(), locked)
  assert.equal(workers.length, 1)
  assert.ok(workers[0].stopped)
  const edited = locked.adjust({shift: .16, enter: 7})
  edited.play({from: 8})
  const b = sources[3]
  assert.equal(b.playbackRate.value, 1)
  near(b.buffer.duration, original.duration / edited.rate)
  near(b.offset * edited.rate, edited.continueAt(8))
  auto.play()
  assert.equal(sources[5].buffer, original)
  assert.equal(requests.length, 2)
})

test("a failed worker can retry, and dismissing the rehearsal terminates it", async t => {
  const {ctx} = engine(t, {A: [34], B: [34]})
  const workers = trackWorkers(t)
  const controller = new AbortController()
  const auto = await prepareTransition({ctx, a: {bpm: 124}, b: {bpm: 126}, urlA: "A", urlB: "B", signal: controller.signal})
  const first = auto.synchronize()
  workers[0].onerror()
  await assert.rejects(first, /Sync non disponibile/)
  const retry = auto.synchronize()
  controller.abort()
  await assert.rejects(retry, {name: "AbortError"})
  assert.equal(workers.length, 2)
  assert.ok(workers.every(w => w.stopped))
})

test("whole-file responses, seeking, bounded loops and replay reuse the actual PCM windows", async t => {
  const {ctx, sources, frame, requests, decodes} = engine(t, {A: [180], B: [120]})
  const a = {size: 5e6, dur: 188}, b = {size: 4e6, dur: 120}
  const p = await prepareTransition({ctx, a, b, urlA: "A", urlB: "B", dropB: 60})
  assert.ok(requests.every(r => r.opts.headers.Range))
  near(p.fromA, 166)
  near(p.fromB, 52)
  assert.equal(p.peaksA.length, 650)
  assert.equal(p.peaksA.at(-1), 0)
  assert.equal(p.peaksB[0], 0)
  assert.equal(p.peaksB.at(-1), 0.5)
  let ends = 0, last = null
  const events = {onTick: t => { last = t }, onEnd: () => ends++}
  p.play({...events, from: 9, until: 15})
  assert.ok(previewing())
  near(sources[0].offset, 29)
  // B's decoded window begins 17 s before the cue, at 43 s in the original file.
  near(sources[1].offset, 12)
  near(sources[0].stopAt - sources[0].when, 5)
  near(sources[1].stopAt - sources[1].when, 6)
  ctx.currentTime = sources[1].when + 2
  frame()
  near(last, 11)
  const end = sources[1].onended
  end()
  frame()
  assert.equal(ends, 1)
  near(last, 15)
  assert.equal(previewing(), false)
  p.play({...events, from: p.exit + 1})
  assert.equal(sources.length, 3)
  assert.equal(sources[2].buffer, sources[1].buffer)
  stopPreview()
  end()
  assert.equal(ends, 1)
  assert.equal(decodes(), 2)
})

test("partial responses respect content ranges and align EOF using decoded duration", async t => {
  const {ctx, sources} = engine(t, {A: [30, "bytes 3300000-3999999/4000000"], B: [36, "bytes 800000-1599999/4000000"]})
  const a = {size: 4e6, dur: 200}, b = {...a}
  const p = await prepareTransition({ctx, a, b, urlA: "A", urlB: "B", dropB: 64})
  near(p.fromA, 186)
  near(p.fromB, 56)
  p.play()
  near(sources[0].offset, 16)
  near(sources[1].offset, 16)
  near(sources[1].when - sources[0].when, p.enter)
})

test("the audible waveform, guide, scheduled sample and seek all follow the same shift without rereading PCM", async t => {
  const {ctx, sources, requests, decodes} = engine(t, {A: [32], B: [28]})
  const decode = ctx.decodeAudioData
  let reads = 0
  ctx.decodeAudioData = async bytes => {
    const buf = await decode(bytes)
    if (buf.duration === 28) buf.getChannelData(0)[14000] = 1
    const read = buf.getChannelData
    buf.getChannelData = i => { reads++; return read(i) }
    return buf
  }
  const p = await prepareTransition({ctx, a: {}, b: {}, urlA: "A", urlB: "B", dropB: 14})
  const initialReads = reads
  const moved = p.adjust({shift: 2, enter: 8, exit: 12})
  const peakAt = (plan, key) => (plan[key].indexOf(1) + 0.5) * plan.total / plan[key].length
  near(moved.dropAt, 16)
  assert.ok(Math.abs(peakAt(p, "peaksB") - 14) < 0.02)
  assert.ok(Math.abs(peakAt(moved, "peaksB") - 16) < 0.02)
  assert.equal(peakAt(moved, "peaksB"), peakAt(moved, "guideB"))
  assert.equal(moved.guideA, p.guideA)
  const at = t => Math.floor(t * moved.peaksA.length / moved.total)
  assert.equal(moved.peaksB[at(4)], 0)
  assert.equal(moved.guideB[at(4)], 0.5)
  assert.equal(moved.peaksA[at(13)], 0)
  assert.equal(moved.guideA[at(13)], 0.5)
  for (let i = 0; i < 80; i++) p.adjust({shift: i / 20})
  assert.equal(reads, initialReads)
  assert.equal(decodes(), 2)
  assert.equal(requests.length, 2)
  moved.play()
  const [a, b] = sources
  near(b.when - a.when, 8)
  near(a.stopAt - a.when, 12)
  near(b.offset, 6)
  const cueSample = Math.round((b.offset + (moved.dropAt - 8) * b.playbackRate.value) * b.buffer.sampleRate)
  assert.equal(b.buffer.getChannelData(0)[cueSample], 1)
  moved.play({from: moved.dropAt})
  assert.equal(sources.length, 3)
  assert.equal(sources[2].buffer, b.buffer)
  near(sources[2].offset, 14)
  assert.equal(b.buffer.getChannelData(0)[Math.round(sources[2].offset * 1000)], 1)
})

test("small files decode once and abort never signals a natural end", async t => {
  const {ctx, requests, sources} = engine(t, {A: [3], B: [2]})
  const controller = new AbortController()
  const opts = {ctx, a: {size: 900}, b: {}, urlA: "A", urlB: "B", signal: controller.signal}
  const p = await prepareTransition(opts)
  assert.equal(requests.length, 2)
  assert.equal(p.dropAt, null)
  let ended = false
  p.play({onEnd: () => { ended = true }})
  const stale = sources[1].onended
  ctx.currentTime = sources[1].when + 0.1
  controller.abort()
  stale()
  near(sources[1].stopAt - ctx.currentTime, 0.005)
  assert.equal(ended, false)
  assert.equal(previewing(), false)
  assert.throws(() => p.play(), {name: "AbortError"})
  await assert.rejects(prepareTransition(opts), {name: "AbortError"})
  assert.equal(requests.length, 2)
})

test("abort interrupts a pending decode without launching a fallback download", async t => {
  const {ctx, requests} = engine(t, {A: [60], B: [60]})
  const controller = new AbortController()
  ctx.decodeAudioData = () => { queueMicrotask(() => controller.abort()); return new Promise(() => {}) }
  const a = {size: 4e6, dur: 60}
  await assert.rejects(prepareTransition({ctx, a, b: a, urlA: "A", urlB: "B", signal: controller.signal}), {name: "AbortError"})
  assert.equal(requests.length, 2)
  assert.equal(previewing(), false)
})

test("a failed range decode falls back only for the affected track", async t => {
  const {ctx, requests} = engine(t, {A: [30, "bytes 3300000-3999999/4000000"], B: [12]})
  const fetch = globalThis.fetch
  globalThis.fetch = async (url, opts) => {
    const response = await fetch(url, opts)
    if (url === "A" && !opts.headers) return new Response(new Uint8Array([200]))
    return response
  }
  const decode = ctx.decodeAudioData
  ctx.decodeAudioData = async bytes => {
    if (new Uint8Array(bytes)[0] === 30) throw new Error("Partial format unsupported")
    return decode(bytes)
  }
  const p = await prepareTransition({ctx, a: {dur: 200, size: 4e6}, b: {}, urlA: "A", urlB: "B", dropB: 11})
  assert.deepEqual(requests.map(r => r.url), ["A", "B", "A"])
  near(p.fromA + p.exit, 200)
  near(p.fromB + p.dropAt - p.enter, 11)
})
