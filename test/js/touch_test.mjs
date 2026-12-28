import assert from "node:assert/strict"
import {test} from "node:test"
import {drag, trail} from "../../assets/js/a2n/touch.js"

// Un riquadro finto: `sparito` è il pezzo che il dito aveva sotto e che intanto è stato riscritto
function scena(decide) {
  const box = new EventTarget(), pezzo = new EventTarget(), log = []
  let dentro = true
  box.contains = n => n === box || dentro
  drag(box, () => ({}), (it, dx, dy) => { log.push(`decide ${dx},${dy}`); return decide ? decide(dx, dy) : {move: t => log.push(`move ${t.clientX},${t.clientY}`), end: cut => log.push(cut ? "interrotto" : "fine")} })
  const dito = ([identifier, clientX, clientY]) => ({identifier, clientX, clientY})
  const manda = (type, touches, changed = touches, su = box) => {
    const e = Object.assign(new Event(type, {cancelable: true}), {touches: touches.map(dito), changedTouches: changed.map(dito)})
    if (type === "touchstart") Object.defineProperty(e, "target", {value: pezzo})
    su.dispatchEvent(e); return e.defaultPrevented
  }
  return {log, manda, pezzo, sparisce: () => { dentro = false }}
}

test("sotto i sei punti non è ancora un gesto; dopo, si decide una volta e la pagina non scorre più", () => {
  const {log, manda} = scena()
  manda("touchstart", [[1, 100, 100]])
  assert.equal(manda("touchmove", [[1, 103, 104]]), false); assert.deepEqual(log, [])
  assert.equal(manda("touchmove", [[1, 100, 110]]), true); manda("touchmove", [[1, 100, 130]]); manda("touchend", [], [[1, 100, 130]])
  assert.deepEqual(log, ["decide 0,10", "move 100,110", "move 100,130", "fine"])
})

test("un gesto che non interessa resta alla pagina, fino al prossimo tocco", () => {
  const {log, manda} = scena(() => null)
  manda("touchstart", [[1, 0, 0]])
  assert.equal(manda("touchmove", [[1, 0, -20]]), false); assert.equal(manda("touchmove", [[1, 0, 40]]), false)
  assert.deepEqual(log, ["decide 0,-20"])
})

test("un secondo dito non porta via il gesto a quello che lo sta facendo", () => {
  const {log, manda} = scena()
  manda("touchstart", [[1, 0, 0]]); manda("touchmove", [[1, 0, 10]])
  manda("touchstart", [[1, 0, 10], [2, 200, 200]], [[2, 200, 200]]); manda("touchmove", [[2, 200, 260], [1, 0, 20]])
  manda("touchend", [[1, 0, 20]], [[2, 200, 260]]); manda("touchmove", [[1, 0, 30]]); manda("touchend", [], [[1, 0, 30]])
  assert.deepEqual(log, ["decide 0,10", "move 0,10", "move 0,20", "move 0,30", "fine"])
  // Due dita insieme dall'inizio, per ingrandire: non è un trascinamento
  log.length = 0; manda("touchstart", [[3, 0, 0], [4, 50, 50]]); manda("touchmove", [[3, 0, 40], [4, 50, 90]]); assert.deepEqual(log, [])
})

test("se il pezzo sotto il dito viene riscritto, i suoi eventi muovono ancora la card", () => {
  const {log, manda, pezzo, sparisce} = scena()
  manda("touchstart", [[1, 0, 0]]); manda("touchmove", [[1, 0, 10]]); sparisce()
  manda("touchmove", [[1, 0, 50]], undefined, pezzo); manda("touchend", [], [[1, 0, 50]], pezzo)
  assert.deepEqual(log, ["decide 0,10", "move 0,10", "move 0,50", "fine"])
  // Finito il gesto, quel pezzo non comanda più
  manda("touchmove", [[1, 0, 90]], undefined, pezzo); assert.equal(log.length, 4)
})

test("interrotto dal telefono, o perso per strada: il gesto si chiude da sé e il prossimo funziona", () => {
  const {log, manda} = scena()
  manda("touchstart", [[1, 0, 0]]); manda("touchmove", [[1, 0, 10]]); manda("touchcancel", [], [[1, 0, 10]])
  manda("touchstart", [[1, 0, 0]]); manda("touchmove", [[1, 0, 10]]); manda("touchstart", [[2, 0, 0]]); manda("touchmove", [[2, 0, 30]])
  assert.deepEqual(log, ["decide 0,10", "move 0,10", "interrotto", "decide 0,10", "move 0,10", "interrotto", "decide 0,30", "move 0,30"])
})

test("la velocità è quella degli ultimi istanti; un dito fermo prima di staccarsi vale zero", async t => {
  let ora = 1000; t.mock.method(performance, "now", () => ora)
  const s = trail(0); for (let i = 1; i <= 8; i++) { ora += 10; s.add(i * 10) }
  assert.equal(s.speed(), 1)
  ora += 100; assert.equal(s.speed(), 0)
})

test("un dito fermo può valere come una scelta: dopo un attimo parte il suo gesto, senza aspettare che si muova", async () => {
  const box = new EventTarget(), log = [], on = {move: t => log.push(`move ${t.clientX}`), end: cut => log.push(cut ? "interrotto" : "fine")}
  box.contains = () => true
  drag(box, () => ({rest: () => { log.push("fermo"); return on }}), () => { log.push("decide"); return on })
  const manda = (type, x, su = []) => box.dispatchEvent(Object.assign(new Event(type, {cancelable: true}), {touches: su.length ? [] : [{identifier: 1, clientX: x, clientY: 0}], changedTouches: [{identifier: 1, clientX: x, clientY: 0}]}))
  const attesa = ms => new Promise(ok => setTimeout(ok, ms))
  manda("touchstart", 0); await attesa(150); manda("touchmove", 2); manda("touchend", 2, [1])
  assert.deepEqual(log, ["fermo", "move 2", "fine"], "da lì in poi conta ogni punto, anche sotto i sei")
  // Chi si muove subito decide lui; chi stacca subito ha solo toccato
  log.length = 0; manda("touchstart", 0); manda("touchmove", 10); await attesa(150); manda("touchend", 10, [1]); assert.deepEqual(log, ["decide", "move 10", "fine"])
  log.length = 0; manda("touchstart", 0); manda("touchend", 0, [1]); await attesa(150); assert.deepEqual(log, [])
})
