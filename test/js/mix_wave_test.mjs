import assert from "node:assert/strict"
import {test} from "node:test"
import {mixPlan} from "../../assets/js/a2n/mix_plan.js"
import {mixColumns, sixteenths} from "../../assets/js/a2n/mix_wave.js"

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} ≠ ${b}`)
const shape = (bpm, dur) => {
  const step = 15 / bpm, n = Math.floor(dur / step), band = f => Uint8Array.from({length: n}, (_, i) => f(i))
  return {first: 0, step, n, dur, near: {low: band(i => i % 4 ? 2 : 15), mid: band(() => 8), high: band(i => i % 2 ? 10 : 4)}}
}
const A = {duration: 34, from: 100, bpm: 120}, B = {duration: 34, from: 0, bpm: 125, trackDuration: 200}
const plan = mixPlan(A, B, 16), a = sixteenths(shape(120, 134)), b = sixteenths(shape(125, 200))
const at = (columns, t) => columns.find(([from, to]) => from <= t && t < to)

test("a column is one sixteenth of its own track, placed where that moment is heard", () => {
  const [from, to] = at(mixColumns(a, plan, 0), 3)
  near(to - from, 15 / 120)
  near((plan.fromA + from) / (15 / 120) % 1, 0, 1e-3)
  const entering = at(mixColumns(b, plan, 1), plan.enter + 1)
  near(entering[1] - entering[0], 15 / 125)
})

test("with Sync the columns of both tracks have the same width", () => {
  const synced = mixPlan(A, B, 16, plan)
  near(synced.rate, 120 / 125)
  const [from, to] = at(mixColumns(b, synced, 1), synced.enter + 1), above = at(mixColumns(a, synced, 0), synced.enter + 1)
  near(to - from, above[1] - above[0])
})

test("shifting the incoming track moves its columns, moving where it enters does not", () => {
  const [from] = at(mixColumns(b, plan, 1), 10), starts = p => mixColumns(b, p, 1).map(column => column[0])
  const has = (list, t) => list.some(x => Math.abs(x - t) < 1e-6)
  assert.ok(has(starts(plan.adjust({shift: -.05})), from - .05))
  assert.ok(!has(starts(plan.adjust({shift: -.05})), from))
  assert.ok(has(starts(plan.adjust({enter: plan.enter + 1})), from))
})

test("levels stay between the axis and the full height, and the beat stands out", () => {
  assert.ok([...a.up, ...a.down].every(x => x >= .05 - 1e-6 && x <= 1))
  assert.ok(a.down[0] > a.down[1] * 3)
})

test("a track with no sixteenths is drawn from the decoded audio, for the whole rehearsal", () => {
  assert.equal(sixteenths(null), null)
  assert.equal(sixteenths({near: null}), null)
  const guide = Float32Array.from({length: 650}, (_, i) => i < 325 ? .1 : .8)
  const columns = mixColumns(null, {...plan, guideA: guide, guideB: guide}, 1)
  near(columns[0][0], 0)
  near(columns.at(-1)[1], plan.total)
  assert.ok(columns.at(-1)[2] > columns[0][2])
})
