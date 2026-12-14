import assert from "node:assert/strict"
import {test} from "node:test"
import {prepareTransition, previewing, stopPreview} from "../../assets/js/a2n/transition.js"

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} ≠ ${b}`)

// Keep the audio clock independent of animation frames and delayed onended events.
async function setup(t) {
  const sources = [], controller = new AbortController()
  const {requestAnimationFrame, cancelAnimationFrame} = globalThis
  let frame
  t.after(() => {
    stopPreview()
    Object.assign(globalThis, {requestAnimationFrame, cancelAnimationFrame})
  })
  globalThis.requestAnimationFrame = fn => { frame = fn; return 1 }
  globalThis.cancelAnimationFrame = () => { frame = null }
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array([1])))
  const ctx = {
    currentTime: 10, state: "running",
    async decodeAudioData() {
      const pcm = new Float32Array(3000)
      return {duration: 30, length: pcm.length, sampleRate: 100, numberOfChannels: 1, getChannelData: () => pcm}
    },
    createGain: () => ({gain: {value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}}, connect() {}, disconnect() {}}),
    createBufferSource() {
      const source = {
        playbackRate: {}, connect() {}, disconnect() { this.released = true },
        start(when, offset) { this.when = when; this.offset = offset },
        stop(when) { this.stopAt = when }
      }
      sources.push(source)
      return source
    }
  }
  const plan = await prepareTransition({
    ctx, a: {bpm: 126}, b: {bpm: 120}, urlA: "A", urlB: "B", dropB: 12, signal: controller.signal
  })
  return {ctx, sources, controller, plan, frame: () => frame?.()}
}

test("adjusted loop schedules the next downbeat before the first frame, even after a seek", async t => {
  const {ctx, sources, controller, plan, frame} = await setup(t)
  const p = plan.adjust({enter: 7, exit: 10})
  let time
  p.play({from: 9, loopStart: p.enter, until: p.exit, onTick: t => { time = t }, onEnd: assert.fail})
  assert.equal(sources.length, 4)
  const [a, b, nextA, nextB] = sources
  near(nextA.when, b.stopAt)
  near(nextB.when, b.stopAt)
  near(nextB.offset, p.fromB)
  near(b.offset - nextB.offset, (9 - p.enter) * p.rate)
  assert.equal(nextA.buffer, a.buffer)
  assert.equal(nextB.buffer, b.buffer)

  ctx.currentTime = b.stopAt + .25
  b.onended()
  near(sources[4].when, nextB.stopAt)
  assert.ok(a.released && b.released)
  frame()
  near(time, p.enter + .25)
  const late = nextB.onended
  controller.abort()
  late()
  assert.equal(sources.length, 6)
  assert.ok(sources[4].released && sources[5].released)
  assert.equal(previewing(), false)
})

test("switching tempo crossfades at the current audio sample even if the UI frame is stale", async t => {
  const {ctx, sources, plan} = await setup(t)
  plan.play({from: 6, loopStart: 6, until: 14})
  const [a] = sources
  ctx.currentTime = a.when + 2.4
  plan.play({from: 6, loopStart: 6, until: 14, blend: true})
  const next = sources[4]
  near(next.offset - a.offset, next.when - a.when)
  assert.ok(a.stopAt > next.when, "deck A should overlap its phase-aligned replacement")
})

test("automatic loop retains both margins and catches up without replaying missed rounds", async t => {
  const {ctx, sources, plan, frame} = await setup(t)
  const loopStart = plan.enter - 1.5, until = plan.exit + 1.5
  const period = until - loopStart
  let time
  plan.play({from: loopStart, loopStart, until, onTick: t => { time = t }, onEnd: assert.fail})
  assert.equal(sources.length, 4)
  const [a, b, nextA, nextB] = sources
  near(nextA.when - a.when, period)
  near(nextB.when - nextA.when, 1.5)
  near(nextB.stopAt - nextA.stopAt, 1.5)
  ctx.currentTime = nextB.stopAt + period * 3 + .25
  b.onended()
  nextB.onended()
  assert.equal(sources.length, 8)
  near(sources[4].when, ctx.currentTime)
  near(sources[4].offset, a.offset + .25)
  near(sources[6].when, sources[5].stopAt)
  frame()
  near(time, loopStart + .25)
  const stale = sources[5].onended
  plan.play({from: plan.exit + .25})
  stale()
  assert.equal(sources.length, 9)
  assert.ok(previewing())
})
