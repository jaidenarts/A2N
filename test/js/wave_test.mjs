import assert from "node:assert/strict"
import {test} from "node:test"
import "./browser.mjs"
const {barAt, countdown, openShape, secondsAt} = await import("../../assets/js/a2n/wave.js")

// Un brano a 120 BPM (una battuta = 2 s) che comincia dopo mezza battuta: l'uno cade a 1,5 s
const pack = (...bands) => Buffer.from(bands.flatMap(b => Array.from({length: Math.ceil(b.length / 2)}, (_, i) => b[i * 2] | (b[i * 2 + 1] || 0) << 4))).toString("base64")
const m = 61, low = Array.from({length: m}, (_, i) => i % 16), mid = low.map(v => 15 - v), high = low.map(() => 3)
const grid = {bpm: 120, first: .5, beat1: 2, sure: true, dur: 121.5, drops: [[16, 33.5], [40, 81.5]], main: 0, bars: pack(low, mid, high), m, n: 0}
const say = (s, t, dur) => countdown(s, t, dur).join("")

test("apre i dati salvati: tre bande in fila, mezzo byte a colonna, l'uno al suo posto", () => {
  const s = openShape({grid}, 121.5)
  assert.deepEqual([...s.far.low], low); assert.deepEqual([...s.far.mid], mid); assert.deepEqual([...s.far.high], high)
  assert.equal(s.bar, 2); assert.equal(s.one, 1.5); assert.equal(s.lead, 1)
  assert.equal(barAt(s, 1.5), 0); assert.equal(barAt(s, 33.5), 16)
  assert.equal(s.near, null, "l'onda da vicino arriva dopo, quando si ascolta")
})

test("il punto toccato sulla linea diventa il secondo giusto, senza uscire dal brano", () => {
  const s = openShape({grid}, 121.5), at = bar => (bar + s.lead) / m
  assert.ok(Math.abs(secondsAt(s, at(16)) - 33.5) < 1e-9)
  assert.equal(secondsAt(s, 0), 0); assert.equal(secondsAt(s, 1), 121)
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

test("un file troppo grande per la struttura mostra l'onda semplice, uno senza niente nessuna", () => {
  const s = openShape({peaks: Array.from({length: 160}, (_, i) => i / 160)}, 300)
  assert.equal(s.sure, false); assert.equal(s.far.mid.length, 110); assert.ok(s.far.low.every(v => v === 0))
  assert.ok(s.far.mid[100] > s.far.mid[10]); assert.equal(say(s, 0), "Finisce fra 5:00")
  assert.equal(openShape({peaks: []}, 300), null); assert.equal(openShape({}, null), null)
})
