import assert from "node:assert/strict"
import {test} from "node:test"
import {deep, measure, stage, vivid} from "../../assets/js/a2n/tint.js"

const pixels = (...colors) => Uint8ClampedArray.from({length: 32 * 32}, (_, i) => i).reduce((px, _, i) => { px.set([...colors[i % colors.length], 255], i * 4); return px }, new Uint8ClampedArray(32 * 32 * 4))
const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
const light = hex => [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16))).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0)
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) }

test("una copertina in bianco e nero non ha tinta, una colorata prende il suo colore più presente", () => {
  assert.equal(measure(pixels([0, 0, 0], [255, 255, 255], [120, 120, 120]))[0], 0)
  const [c, h] = measure(pixels([220, 30, 40], [20, 20, 22], [230, 60, 60]))
  assert.ok(c > .1)
  // Rosso: in OKLCH sta attorno a 0,4 radianti
  assert.ok(h > .2 && h < .7, `angolo ${h}`)
  // Un puntino di colore su una foto grigia non basta a tingere la pagina
  assert.equal(measure(pixels(...Array(60).fill([90, 90, 90]), [255, 0, 0]))[0], 0)
})

test("qualunque tinta: testo e accento restano leggibili sul fondo del lettore (AA chiede 4,5)", () => {
  for (let h = 0; h < 6.28; h += .1) for (const c of [.04, .12, .3]) {
    const bg = deep([c, h, .5])
    assert.ok(contrast(vivid([c, h, .5]), bg) > 7, `accento, angolo ${h}`)
    assert.ok(contrast("#c4c2bf", bg) > 7, `testo secondario, angolo ${h}`)
  }
  assert.equal(deep(null), "#1b1b1e")
  assert.equal(deep([0, 0, .1]), "#1b1b1e")
  assert.equal(vivid([0, 0, .1]), "#f7f4ef")
})

test("la card del telefono: l'onda si legge su qualunque tinta, e una copertina grigia prende il colore di chi l'ha caricata", () => {
  for (let h = 0; h < 6.28; h += .1) for (const c of [.04, .12, .3]) {
    const {accent, low, pale, top, base} = stage([c, h, .5], "var(--nico)")
    // La parte alta delle barre sta sul fondo più chiaro solo durante il viaggio: i segni grafici chiedono 3
    for (const bg of [top, base]) for (const [name, color] of Object.entries({accent, low, pale})) assert.ok(contrast(color, bg) > (bg === base ? 5 : 3), `${name}, angolo ${h.toFixed(1)}, croma ${c}: ${contrast(color, bg).toFixed(1)}`)
    assert.ok(contrast("#c4c2bf", base) > 7)
  }
  const nico = stage([0, 0, .2], "var(--nico)"), andrea = stage(null, "var(--andrea)")
  assert.notEqual(nico.accent, andrea.accent); assert.equal(nico.base, andrea.base, "il fondo resta neutro")
  assert.equal(stage(null).accent, nico.accent)
})
