// Le regole che vivono sia nel browser sia sul server: gli stessi casi li legge test/a2n_web/same_rules_test.exs
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {test} from "node:test"
import "./browser.mjs"
import {expiryLabel} from "../../assets/js/a2n/expiry.js"

process.env.TZ = "Europe/Rome"
const cases = JSON.parse(readFileSync(new URL("../support/same_rules.json", import.meta.url)))
const {bpmDelta, nearKeys, passage, titleHtml, typeLine} = await import("../../assets/js/a2n/ui.js")

test("titolo e versione", () => {
  for (const [title, bpm, name, version] of cases.titles) assert.equal(titleHtml({title, bpm}), version ? `${name} <i>${version}</i>` : name)
  // Da sola su una riga, dentro un brano, la versione non comincia con un trattino
  assert.equal(titleHtml({title: "Notte - Afro Edit"}, true), "Notte <i>Afro Edit</i>")
})

test("cosa va gestito in un passaggio", () => {
  for (const [a, b, level, far, shift] of cases.passages) {
    assert.deepEqual(passage(a, b), {level, key: far ? `${b.key} lontana` : null, bpm: shift ? `BPM ${shift}` : null}, JSON.stringify([a, b]))
  }
})

test("le tonalità che reggono il passaggio", () => {
  for (const [key, near] of cases.near) assert.deepEqual(nearKeys(key), near)
  for (const wrong of [null, "", "13A", "0B", "C#m"]) assert.deepEqual(nearKeys(wrong), [])
})

test("quando scade un brano", () => {
  for (const [at, now, text] of cases.expiries) {
    const e = expiryLabel(at, new Date(now))
    // Come lo scrive syncDates in hooks.js
    assert.equal(e.expired ? "scaduto" : "scade " + e.label.replace(/ \d{4}$/, "").toLowerCase(), text, `${at} visto alle ${now}`)
  }
})

test("la distanza in BPM si dice a parole quando è metà o doppio", () => {
  assert.deepEqual([[124, 126], [126, 124], [124, 124], [174, 87], [87, 174], [124, null]].map(([a, b]) => bpmDelta(a, b)),
    ["+2 BPM", "−2 BPM", "stesso BPM", "mezzo tempo", "doppio tempo", ""])
})

test("quello che arriva dai tag di un file non diventa mai codice nella pagina", () => {
  const evil = `<img src=x onerror=alert(1)>`
  for (const html of [titleHtml({title: evil}), titleHtml({title: `Brano (${evil})`}), typeLine({artist: evil, type: "edit"})]) assert.ok(!html.includes("<img"), html)
})
