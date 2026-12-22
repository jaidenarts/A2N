import assert from "node:assert/strict"
import {test} from "node:test"
import {shapeOf} from "../../assets/js/a2n/analysis.js"

const SR = 44100, pause = () => null
const bytes = s => Buffer.from(s, "base64")

// Un brano da pista finto: cassa e basso sui battiti, piatti sugli ottavi, voci sempre. `out` dice le battute senza cassa
function track({bpm, first, bars, out}) {
  const beat = 60 / bpm, x = new Float32Array(Math.round((first + bars * 4 * beat + .4) * SR))
  let seed = 7
  const noise = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1
  const add = (at, len, f) => { const a = Math.round(at * SR); for (let i = 0; i < len * SR && a + i < x.length; i++) x[a + i] += f(i / SR) }
  for (let b = 0; b < bars * 4; b++) {
    const t = first + b * beat, bar = Math.floor(b / 4)
    if (!out(bar)) {
      add(t, .22, s => .8 * Math.exp(-s * 16) * Math.sin(2 * Math.PI * (52 * s + 5 * (1 - Math.exp(-s * 40)))))
      add(t + beat / 2, beat / 2 * .9, s => .3 * Math.sin(2 * Math.PI * 60 * s))
    }
    for (const h of [0, .5]) add(t + h * beat, .04, s => .12 * Math.exp(-s * 90) * noise())
    if (b % 4 === 0) add(t, beat * 4 * .95, s => .1 * Math.sin(2 * Math.PI * 440 * s) * (1 + (bar % 8 === 0 ? .6 : 0)))
  }
  return x
}

test("trova BPM, primo battito, l'uno e il drop, nel formato che il server controlla", async () => {
  const x = track({bpm: 126, first: .137, bars: 56, out: bar => bar < 8 || (bar >= 32 && bar < 40)})
  const s = await shapeOf([x, x], SR, {pause}), beat = 60 / 126
  assert.equal(s.bpm, 126)
  assert.equal(s.sure, true)
  assert.equal(s.clear, true)
  const one = s.first + s.beat1 * beat, off = ((one - .137) % (4 * beat) + 4 * beat) % (4 * beat)
  assert.ok(Math.min(off, 4 * beat - off) < .02, `l'uno è fuori di ${off} s`)
  // La cassa entra alla battuta 9 e rientra alla 41
  assert.deepEqual(s.drops.map(d => Math.round((d[1] - .137) / beat / 4)), [8, 40])
  assert.ok(s.main === 0 || s.main === 1)
  // A2N.Library.Shape: tre bande in fila, mezzo byte a colonna
  assert.equal(bytes(s.bars).length, 3 * Math.ceil(s.m / 2))
  assert.equal(bytes(s.wave).length, 3 * Math.ceil(s.n / 2))
  assert.ok(Math.abs(s.dur - x.length / SR) < .01)
})

test("senza cassa non inventa un drop, col rumore non inventa un BPM", async () => {
  const calm = await shapeOf([track({bpm: 100, first: 0, bars: 24, out: () => true})], SR, {pause})
  assert.deepEqual(calm.drops, [])
  assert.equal(calm.main, null)
  let seed = 3
  const noise = Float32Array.from({length: SR * 40}, () => ((seed = seed * 16807 % 2147483647) / 1073741823.5 - 1) * .2)
  const s = await shapeOf([noise], SR, {pause})
  assert.equal(s.clear, false)
  assert.equal(s.sure, false)
})

test("il BPM scritto nel file decide fra metà e doppio; un file di pochi secondi non ha struttura", async () => {
  const x = track({bpm: 174, first: .05, bars: 40, out: bar => bar < 8})
  assert.equal((await shapeOf([x], SR, {bpm: 174, pause})).bpm, 174)
  assert.equal(await shapeOf([new Float32Array(SR * 5)], SR, {pause}), null)
})
