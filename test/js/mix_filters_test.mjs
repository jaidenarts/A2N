import assert from "node:assert/strict"
import {test} from "node:test"
import {connectFilter} from "../../assets/js/a2n/mix_filters.js"

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`)

function setup(lane, opts = {}, now = 90) {
  const events = []
  const source = {connect(node) { assert.ok(!this.to); this.to = node }}, gain = {}
  const ctx = {sampleRate: 48000, currentTime: now, createBiquadFilter: () => filter}
  const filter = {
    Q: {}, connect(node) { this.to = node }, disconnect() { this.to = null },
    frequency: {
      value: 350,
      setValueAtTime(v, t) { events.push(["set", v, t]) },
      linearRampToValueAtTime(v, t) { events.push(["linear", v, t]) },
      exponentialRampToValueAtTime(v, t) { assert.ok(v > 0); events.push(["exp", v, t]) },
      cancelScheduledValues(t) {
        while (events.length && events.at(-1)[2] >= t) events.pop()
        this.value = events.at(-1)?.[1] ?? this.value
      }
    }
  }
  const fx = connectFilter(ctx, source, gain, {
    lane, at: lane ? 4 : 0, stop: lane ? 20 : 12, enter: 4, exit: 12, clock: t => 100 + t, enabled: true, ...opts
  })
  return {ctx, filter, source, gain, events, fx}
}

test("A sheds bass during the overlap, B opens to Nyquist, and neither touches the fader", () => {
  for (const lane of [0, 1]) {
    const {source, gain, filter, events} = setup(lane)
    assert.equal(source.to, filter)
    assert.equal(filter.to, gain)
    assert.equal(filter.type, lane ? "lowpass" : "highpass")
    assert.ok(filter.Q.value <= 0)
    assert.deepEqual(events.at(-1), ["exp", lane ? 24000 : 2000, 112])
    assert.ok(events.every(([, v, t]) => t >= 104 || v === (lane ? 24000 : 0)))
  }
})

test("seeks and a shortened loop sample the same exponential curve as an uninterrupted pass", () => {
  for (const lane of [0, 1]) {
    const {events} = setup(lane, {at: 8, stop: 10, clock: t => 300 + t - 8})
    const lo = lane ? 240 : 15, hi = lane ? 24000 : 2000
    near(events[0][1], Math.sqrt(lo * hi))
    near(events[0][2], 300)
    near(events.at(-1)[1], lo * (hi / lo) ** .75)
    near(events.at(-1)[2], 302)
  }
})

test("live switching ramps from the current cutoff without restarting or disconnecting the source", () => {
  for (const lane of [0, 1]) {
    const {ctx, fx, events, filter, source} = setup(lane, {enabled: false})
    const bypass = lane ? 24000 : 0
    assert.equal(filter.frequency.value, bypass)
    ctx.currentTime = 108
    fx.set(true)
    const bridge = events.at(-2)
    near(bridge[2], 108.05)
    assert.ok(bridge[1] > 0 && bridge[1] < 24000)
    assert.deepEqual(events.at(-1), ["exp", lane ? 24000 : 2000, 112])
    ctx.currentTime = 108.012
    filter.frequency.value = 415
    fx.set(false)
    assert.deepEqual(events.at(-2), ["set", 415, 108.012])
    near(events.at(-1)[2], 108.062)
    assert.equal(events.at(-1)[1], bypass)
    ctx.currentTime = 108.032
    filter.frequency.value = 196
    fx.set(true)
    assert.deepEqual(events.at(-3), ["set", 196, 108.032])
    assert.equal(source.to, filter)
    const count = events.length
    fx.disconnect()
    fx.set(true)
    assert.equal(filter.to, null)
    assert.equal(events.length, count)
  }
})

test("already running sources do not schedule events in the past, or reschedule after exit", () => {
  const {events, ctx, fx} = setup(1, {}, 108)
  assert.deepEqual(events[0], ["set", 2400, 108])
  ctx.currentTime = 113
  const count = events.length
  fx.set(false)
  assert.equal(events.length, count)
})

test("an already queued pass can be updated before its downbeat, without shifting the sweep", () => {
  const {fx, events, ctx} = setup(1, {enabled: false})
  ctx.currentTime = 101
  fx.set(true)
  assert.deepEqual(events.at(-2), ["set", 240, 104])
  assert.deepEqual(events.at(-1), ["exp", 24000, 112])
  ctx.currentTime = 111.995
  fx.set(false)
  assert.ok(events.every(([, , t]) => t <= 112))
  assert.equal(events.at(-1)[1], 24000)
})

test("outside the transition or without a filter node the original path is untouched", () => {
  for (const lane of [0, 1]) {
    const {source, gain} = setup(lane, lane ? {at: 12} : {stop: 4})
    assert.equal(source.to, gain)
  }
  const gain = {}, source = {connect(node) { this.to = node }}
  const fx = connectFilter({}, source, gain, {})
  fx.set(true)
  fx.disconnect()
  assert.equal(source.to, gain)
})
