import assert from "node:assert/strict"
import {test} from "node:test"
import "./browser.mjs"
const Player = await import("../../assets/js/a2n/player.js")

test("una domanda al server aspetta la pagina, e se resta senza risposta si rifà a quella dopo", async () => {
  const sent = [], leaves = (event, {id}) => { sent.push(["prima", event, id]) }
  const answers = (event, {id}, reply) => { sent.push(["dopo", event, id]); reply({url: `/file/${id}`}) }
  // Tocco prima che la pagina sia collegata
  const url = Player.ask("play_url", {id: 7})
  assert.deepEqual(sent, [])
  Player.connect(leaves)
  assert.deepEqual(sent, [["prima", "play_url", 7]])
  // La pagina cambia prima della risposta
  Player.connect(answers)
  assert.deepEqual(await url, {url: "/file/7"})
  // Risposta avuta: cambiando ancora pagina non si chiede più niente
  Player.connect(leaves)
  assert.equal(sent.length, 2)
})

test("si comincia dal punto scritto nella nota, sennò una battuta prima del drop, sennò dall'inizio", () => {
  const {entry} = Player
  assert.deepEqual(entry({cue: "1:30", dur: 200, drop: 64, bpm: 120}), {seconds: 90, label: "Da 1:30", cue: true})
  assert.deepEqual(entry({cue: "9:30", dur: 200, drop: 64, bpm: 120}), {seconds: 62, label: "Dal drop · 1:04", drop: 64})
  assert.deepEqual(entry({drop: 1, bpm: 120}), {seconds: 0, label: "Dal drop · 0:01", drop: 1})
  assert.deepEqual(entry({}), {seconds: 0, label: "Ascolta dall’inizio"})
})

test("prima di suonare si vede già chi viene dopo; riordinando la serata cambia, da un'altra lista no", () => {
  const list = (view, ...ids) => Object.assign(ids.map(id => ({id})), {view}), said = []
  Player.listen(what => said.push(what))
  Player.offer({id: 1}, list("crate-a", 1, 2, 3))
  assert.equal(Player.current(), null); assert.equal(Player.following().id, 2)
  Player.offer({id: 1}, list("crate-a", 1)); assert.equal(Player.following(), null, "un brano solo non ha un dopo")
  Player.offer({id: 1}, list("crate-a", 1, 2, 3))
  // Scelto senza farlo partire: la coda è già la serata
  Player.choose()
  assert.equal(Player.current().id, 1); assert.equal(Player.isPlaying(), false); assert.equal(Player.following().id, 2)
  Player.requeue(list("crate-a", 1, 3, 2)); assert.equal(Player.following().id, 3); assert.ok(said.includes("queue"))
  Player.requeue(list("crate-b", 1, 2, 3)); assert.equal(Player.following().id, 3, "un'altra serata non tocca la coda")
  Player.requeue(list("crate-a", 2, 3)); assert.equal(Player.following().id, 3, "tolto il brano che suona, la coda resta")
})

test("mentre si trascina il punto mostrato è quello sotto il dito, non quello che suona", () => {
  Player.seek(5); assert.equal(Player.shownAt(), 5)
  Player.hold(90); assert.equal(Player.shownAt(), 90); assert.equal(Player.position(), 5)
  // Il gesto non vale: si torna dov'era. Se vale, il brano va lì
  Player.release(null); assert.equal(Player.shownAt(), 5)
  Player.hold(60); Player.release(60); assert.equal(Player.shownAt(), 60)
})
