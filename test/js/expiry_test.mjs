import assert from "node:assert/strict"
import {test} from "node:test"
import {expiryLabel} from "../../assets/js/a2n/expiry.js"

const local = (...parts) => new Date(...parts).toISOString()

test("entro un’ora indica i minuti anche a cavallo della mezzanotte", () => {
  const now = new Date(2026, 11, 31, 23, 30)
  assert.equal(expiryLabel(local(2027, 0, 1, 0, 12), now).label, "Tra 42 min")
  assert.equal(expiryLabel(local(2027, 0, 1, 0, 30), now).label, "Tra 60 min")
  assert.equal(expiryLabel(local(2026, 11, 31, 23, 30, 1), now).label, "Tra 1 min")
})

test("mostra ora locale, data estesa e minuti a due cifre", () => {
  const now = new Date(2026, 0, 2, 6)
  const iso = local(2026, 0, 2, 8, 5).replace(".000Z", ".000000Z")
  assert.deepEqual(expiryLabel(iso, now), {
    label: "Oggi 08:05", date: "2 gennaio · 08:05", detail: "Scade il 2 gennaio 2026 alle 08:05", hot: true
  })
})

test("domani segue il calendario locale, l’avviso segue le ore effettive", () => {
  const now = new Date(2026, 11, 31, 12)
  assert.deepEqual(expiryLabel(local(2027, 0, 1, 12), now), {
    label: "Domani 12:00", date: "1 gennaio 2027 · 12:00", detail: "Scade il 1 gennaio 2027 alle 12:00", hot: true
  })
  assert.deepEqual(expiryLabel(local(2027, 0, 1, 18, 30), now), {
    label: "Domani", date: "1 gennaio 2027 · 18:30", detail: "Scade il 1 gennaio 2027 alle 18:30", hot: false
  })
  const autumn = new Date(2026, 9, 25, 0, 30)
  const after = local(2026, 9, 26, 0, 10)
  const expected = new Date(after) - autumn > 86400000 ? "Domani" : "Domani 00:10"
  assert.equal(expiryLabel(after, autumn).label, expected)
})

test("oltre domani l’anno compare solo quando cambia", () => {
  const iso = local(2027, 0, 2, 18, 30)
  assert.deepEqual(expiryLabel(iso, new Date(2026, 11, 31)), {
    label: "2 gen 2027", date: "2 gennaio 2027 · 18:30", detail: "Scade il 2 gennaio 2027 alle 18:30", hot: false
  })
  assert.equal(expiryLabel(local(2027, 0, 4), new Date(2027, 0, 1)).label, "4 gen")
})

test("alla scadenza non dà per avvenuto lo spostamento nel cestino", () => {
  const now = new Date(2027, 0, 2, 18, 30)
  for (const iso of [now.toISOString(), local(2027, 0, 2, 17)]) {
    const result = expiryLabel(iso, now)
    assert.equal(result.label, "Scaduto")
    assert.equal(result.expired, true)
    assert.equal(result.hot, true)
    assert.match(result.detail, /Scaduto il 2 gennaio 2027 alle .*potrebbe.*cestino/)
  }
})

test("scadenze assenti, non valide o prive di fuso non generano etichette", () => {
  for (const iso of [null, undefined, "", 42, "oggi", "2026-02-30T12:00:00Z", "2026-12-01T10:00:00"]) {
    assert.equal(expiryLabel(iso), null)
  }
})
