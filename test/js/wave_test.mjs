import assert from "node:assert/strict"
import {test} from "node:test"
import "./browser.mjs"
const {barAt, countdown, levels, longWidth, openShape, rowShape, secondsAt} = await import("../../assets/js/a2n/wave.js")

// Un brano a 120 BPM (una battuta = 2 s) che comincia dopo mezza battuta: l'uno cade a 1,5 s
const pack = (...bands) => Buffer.from(bands.flatMap(b => Array.from({length: Math.ceil(b.length / 2)}, (_, i) => b[i * 2] | (b[i * 2 + 1] || 0) << 4))).toString("base64")
const m = 61, low = Array.from({length: m}, (_, i) => i % 16), mid = low.map(v => 15 - v), high = low.map(() => 3)
const grid = {bpm: 120, first: .5, beat1: 2, sure: true, dur: 121.5, drops: [[16, 33.5], [40, 81.5]], main: 0, bars: pack(low, mid, high), m, n: 0}
const say = (s, t, dur) => countdown(s, t, dur).join("")

test("apre i dati salvati: tre bande in fila, mezzo byte a colonna, l'uno al suo posto", () => {
  const s = openShape({grid: {...grid, n: m}, wave: pack(low, mid, high)}, 121.5)
  assert.deepEqual([...s.near.low], low); assert.deepEqual([...s.near.mid], mid); assert.deepEqual([...s.near.high], high)
  assert.equal(s.bar, 2); assert.equal(s.one, 1.5)
  assert.equal(barAt(s, 1.5), 0); assert.equal(barAt(s, 33.5), 16)
  // I sedicesimi cominciano a mezzo secondo: il brano comincia quattro colonne prima della prima e finisce dopo l'ultima
  assert.equal(s.bass.from, -4); assert.equal(s.bass.to, 968)
  assert.equal(openShape({grid}, 121.5).near, null, "senza i sedicesimi resta la struttura")
})

test("il punto toccato sull'onda diventa il secondo giusto, senza uscire dal brano", () => {
  const s = openShape({grid}, 121.5)
  assert.equal(secondsAt(s, .5), 60.75); assert.equal(secondsAt(s, 0), 0); assert.equal(secondsAt(s, 1), 121)
})

test("vicino a un drop la linea si aggancia una battuta prima, più in là no", () => {
  const s = openShape({grid}, 121.5), at = 33.5 / 121.5
  assert.equal(secondsAt(s, at, 370), 31.5)
  assert.equal(secondsAt(s, at + 9 / 370, 370), 31.5); assert.equal(secondsAt(s, at - 9 / 370, 370), 31.5)
  assert.ok(Math.abs(secondsAt(s, at + 12 / 370, 370) - (33.5 + 12 / 370 * 121.5)) < 1e-9)
  // Un drop nella prima battuta: non si va sotto zero
  assert.equal(secondsAt(openShape({grid: {...grid, drops: [[0, 1]]}}, 121.5), 1 / 121.5, 370), 0)
})

test("il conto alla rovescia dice le battute che mancano, poi quanto manca alla fine", () => {
  const s = openShape({grid}, 121.5)
  assert.equal(say(s, 0), "Drop fra 17 battute")
  assert.equal(say(s, 1.5), "Drop fra 16 battute")
  assert.equal(say(s, 3.4), "Drop fra 16 battute"); assert.equal(say(s, 3.5), "Drop fra 15 battute")
  assert.equal(say(s, 32), "Drop fra 1 battuta")
  // Entrato il primo drop si conta il secondo, e dopo l'ultimo la fine
  assert.equal(say(s, 33.5), "Drop fra 24 battute")
  assert.equal(say(s, 81.5), "Finisce fra 20 battute")
  assert.equal(say(s, 121.4), "Finisce fra 1 battuta")
})

test("se il battito è incerto si conta il tempo: niente battute inventate", () => {
  const s = openShape({grid: {...grid, sure: false}}, 121.5)
  assert.equal(say(s, 0), "Drop fra 0:33"); assert.equal(say(s, 100), "Finisce fra 0:21")
  // File mai analizzato: solo la durata, se si conosce
  assert.equal(say(null, 60, 200), "Finisce fra 2:20"); assert.equal(say(null, 0, null), "")
})

test("un brano senza struttura mostra l'onda semplice, uno senza niente nessuna", () => {
  const peaks = Array.from({length: 160}, (_, i) => i / 160), s = openShape({peaks}, 300)
  assert.equal(s.sure, false); assert.equal(s.near, null); assert.equal(s.bass, null); assert.deepEqual(s.drops, [])
  assert.deepEqual(s.amp, {v: peaks, from: 0, to: 160}); assert.equal(say(s, 0), "Finisce fra 5:00")
  assert.equal(openShape({peaks: []}, 300), null); assert.equal(openShape({}, null), null)
})

test("l'onda della card: sempre la stessa velocità, finché il brano non dura mezz'ora", () => {
  assert.ok(Math.abs(longWidth(200) / 200 - longWidth(600) / 600) < 1e-9)
  assert.equal(longWidth(3600), 4000)
})

test("l'onda della card: sopra le voci, sotto i bassi; senza i sedicesimi non si inventano", () => {
  // 120 BPM, otto battute: prima metà solo voci, seconda metà solo cassa
  const n = 128, half = i => i < n / 2, s = openShape({grid: {...grid, first: 0, dur: 16, n, drops: []}, wave: pack(...[i => half(i) ? 0 : 15, i => half(i) ? 15 : 2, () => 0].map(f => Array.from({length: n}, (_, i) => f(i))))}, 16)
  const [up, bass] = levels(s, 32)
  assert.equal(up.length, 32); assert.ok(up[4] > .9 && up[28] < .2, "le voci stanno all'inizio"); assert.ok(bass[4] < .1 && bass[28] > .9, "la cassa alla fine")
  assert.ok([...up, ...bass].every(x => x > 0 && x <= 1), "una barra c'è sempre, e nessuna esce")
  const vecchio = openShape({peaks: Array.from({length: 160}, (_, i) => 40 + i % 50)}, 300)
  assert.equal(levels(vecchio, 200).length, 1, "un brano vecchio ha solo l'ampiezza"); assert.ok([...levels(vecchio, 200)[0]].every(x => x > 0 && x <= 1))
  // Più barre che sedicesimi, o un brano che comincia dopo mezzo secondo: nessun buco e niente che non sia un numero
  assert.ok(levels(openShape({grid: {...grid, first: .5, dur: 16, n, drops: []}, wave: pack(...[0, 1, 2].map(() => Array(n).fill(9)))}, 16), 500).every(v => v.every(Number.isFinite)))
})

test("la riga di una serata usa l'onda di una colonna per battuta, allineata al brano", () => {
  // Attacco di due battiti: la prima colonna è quella d'anticipo, e la seconda comincia sull'uno, a 1,5 s
  const s = rowShape({grid}, 121.5)
  assert.equal(s.first + s.step, 1.5); assert.equal(s.step, 2); assert.equal(s.dur, 121.5)
  assert.deepEqual([...s.near.low], low); assert.deepEqual(s.drops, [])
  assert.equal(rowShape({grid: {...grid, beat1: 0}}, 121.5).first, .5, "senza anticipo si comincia dall'uno")
  const [up, bass] = levels(s, 60); assert.equal(up.length, 60); assert.equal(bass.length, 60); assert.ok(Math.max(...bass) === 1)
  // Mai analizzato: resta l'ampiezza, o niente
  assert.equal(rowShape({grid: null, peaks: Array(160).fill(9)}, 200).near, null); assert.equal(rowShape({grid: null, peaks: []}, 200), null)
})
