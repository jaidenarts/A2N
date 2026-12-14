import assert from "node:assert/strict"
import {test} from "node:test"
import {stretchChannels} from "../../assets/js/a2n/time_stretch.js"

const pairs = [[120, 100], [100, 120]]
const wave = (n, hz, sr) => Float32Array.from({length: n}, (_, i) => Math.sin(2 * Math.PI * hz * i / sr))

// Coherent projection also catches accumulated phase drift that a zero-crossing count misses.
function amplitude(samples, hz, sr) {
  const margin = Math.round(.06 * sr)
  let real = 0, imag = 0
  for (let i = margin; i < samples.length - margin; i++) {
    const phase = i * 2 * Math.PI * hz / sr
    real += samples[i] * Math.cos(phase)
    imag += samples[i] * Math.sin(phase)
  }
  return 2 * Math.hypot(real, imag) / (samples.length - 2 * margin)
}

for (const [from, to] of pairs) {
  const rate = to / from
  test(`${from} → ${to} BPM keeps pitch instead of transposing the recording`, () => {
    const sr = 44100
    for (const hz of [55, 440, 997]) {
      const source = wave(3 * sr, hz, sr)
      const [out] = stretchChannels([source], sr, rate)
      assert.equal(out.length, Math.round(source.length / rate))
      const pitch = amplitude(out, hz, sr)
      assert.ok(pitch > .97, `${hz} Hz amplitude: ${pitch}`)
      assert.ok(amplitude(out, hz * rate, sr) < .02)
    }
  })

  test(`${from} → ${to} BPM preserves every attack once on the target clock`, () => {
    const sr = 48000
    const source = wave(6 * sr, 220, sr).map(v => v * .03)
    const expected = []
    for (let beat = 0; ; beat++) {
      const attack = Math.round((.013 + beat * 60 / from) * sr)
      if (attack >= source.length) break
      source[attack] = 1
      expected.push(Math.round(attack / rate))
    }
    const [out] = stretchChannels([source], sr, rate)
    const heard = []
    for (let i = 0; i < out.length; i++) if (out[i] > .04) heard.push(i)
    assert.deepEqual(heard, expected)
    for (const i of expected) assert.equal(out[i], 1)
  })
}

test("one offset sequence preserves the stereo image, including a silent mid channel", () => {
  const sr = 48000
  const left = wave(2 * sr, 440, sr)
  const right = left.map(v => -v)
  const [a, b] = stretchChannels([left, right], sr, 1.2)
  assert.ok(amplitude(a, 440, sr) > .97)
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] + b[i]) < 1e-7)
  assert.deepEqual(left, wave(2 * sr, 440, sr))

  const cosine = Float32Array.from(left, (_, i) => Math.cos(2 * Math.PI * 440 * i / sr))
  const [l, r] = stretchChannels([left, cosine], sr, 1 / 1.2)
  for (let i = sr / 10; i < l.length - sr / 10; i++) {
    assert.ok(Math.abs(l[i] ** 2 + r[i] ** 2 - 1) < .01, `stereo energy at sample ${i}`)
  }
})

test("identity, silence, short tails and invalid data", () => {
  const x = Float32Array.of(0, .2, -.5, .2)
  const [same] = stretchChannels([x], 44100, 1)
  assert.deepEqual(same, x)
  assert.notEqual(same, x)
  for (const length of [0, 1, 7, 9, 31, 699, 2205, 8000]) {
    for (const rate of [.5, .7, 100 / 120, 1.2, 1.5, 2]) {
      const [out] = stretchChannels([new Float32Array(length).fill(.25)], 44100, rate)
      assert.equal(out.length, Math.round(length / rate))
      assert.ok(out.every(v => v === .25))
    }
  }
  const [silence] = stretchChannels([new Float32Array(5000)], 48000, 1.2)
  assert.ok(silence.every(v => v === 0))
  assert.throws(() => stretchChannels([x], 44100, 0), RangeError)
  assert.throws(() => stretchChannels([x, x.subarray(1)], 44100, 1.2), RangeError)
})

test("a full stereo rehearsal window stays finite and has the exact target length", t => {
  const sr = 48000
  const n = 34 * sr
  const left = new Float32Array(n), right = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const beat = (i % (sr / 2)) / sr
    const kick = .7 * Math.exp(-beat * 25) * Math.sin(2 * Math.PI * 55 * beat)
    left[i] = kick + .2 * Math.sin(2 * Math.PI * 440 * i / sr)
    right[i] = kick + .2 * Math.sin(2 * Math.PI * 660 * i / sr)
  }
  for (const [from, to] of pairs) {
    const started = performance.now()
    const out = stretchChannels([left, right], sr, to / from)
    t.diagnostic(`34 s stereo at 48 kHz, ${from} → ${to} BPM: ${(performance.now() - started).toFixed(1)} ms`)
    for (const channel of out) {
      assert.equal(channel.length, Math.round(n / (to / from)))
      assert.ok(channel.every(v => Math.abs(v) <= 1))
    }
  }
})
