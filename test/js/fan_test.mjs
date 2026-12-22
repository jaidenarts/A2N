// La fila di copertine di una serata: dove sta ognuna mentre si scorre (assets/js/a2n/fan.js)
import test from "node:test"
import assert from "node:assert/strict"
import {between, closed, fan} from "../../assets/js/a2n/fan.js"

const near = (a, b, say) => assert.ok(Math.abs(a - b) < .01, `${say}: ${a}, atteso ${b}`)
const end = ({x, w}) => x.at(-1) + w.at(-1)
const TEL = {width: 402, big: 301}, MAC = {width: 820, big: 340}

test("dove ci si ferma la copertina è intera, e col telefono in mezzo allo schermo", () => {
  for (const [{width, big}, n, f] of [[TEL, 8, 4], [TEL, 14, 6], [TEL, 100, 50], [MAC, 14, 6], [MAC, 100, 50]]) {
    const {x, w} = fan(f, n, width, big)
    near(w[f], big, "larga come alta")
    // Sul Mac, se ci stanno tutte, quella grande segue il suo posto nella fila
    if (width === TEL.width || n === 100) near(x[f] + w[f] / 2, width / 2, `la ${f + 1} di ${n} sta al centro`)
    assert.ok(w.every((v, j) => j === f || v < big / 2), "le altre sono molto più strette")
  }
})

test("ai due capi quella grande sta sul bordo", () => {
  const first = fan(0, 14, TEL.width, TEL.big), last = fan(13, 14, TEL.width, TEL.big)
  near(first.x[0], 0, "la prima a sinistra"); near(end(last), TEL.width, "l'ultima a destra")
})

test("lo schermo è sempre pieno, senza buchi né sovrapposizioni", () => {
  for (const {width, big} of [TEL, MAC]) for (const n of [1, 2, 3, 8, 100]) for (let f = 0; f <= n - 1; f += .13) {
    const spots = fan(f, n, width, big, n === 1 ? width : big), {x, w} = spots
    assert.ok(x[0] <= .01 && end(spots) >= width - .01, `${n} copertine a ${f.toFixed(2)}: da ${x[0]} a ${end(spots)} su ${width}`)
    for (let j = 1; j < n; j++) near(x[j], x[j - 1] + w[j - 1] + 1, `la ${j + 1} comincia dove finisce quella prima`)
    assert.ok(w.every(v => v >= 0), "nessuna larghezza negativa")
  }
})

test("scorrendo piano niente salta: un centesimo di passo sposta tutto di pochi pixel", () => {
  for (const {width, big} of [TEL, MAC]) for (const n of [2, 3, 8, 30]) {
    let was = fan(0, n, width, big)
    for (let f = .01; f <= n - 1; f += .01) {
      const now = fan(f, n, width, big)
      now.x.forEach((v, j) => assert.ok(Math.abs(v - was.x[j]) < width * .04, `${n} copertine a ${f.toFixed(2)}: la ${j + 1} salta di ${Math.abs(v - was.x[j]).toFixed(1)} px`))
      was = now
    }
  }
})

test("la foto della serata è larga quasi tutto lo schermo, poi tocca ai brani", () => {
  const start = fan(0, 9, 402, 301, 338), next = fan(1, 9, 402, 301, 338)
  near(start.w[0], 338, "la foto"); near(start.x[1], 339, "accanto si vede il primo brano"); near(next.w[1], 301, "il primo brano è quadrato")
})

test("appena disegnata dal server: sedici strisce uguali, o la foto da sola", () => {
  const many = closed(30, 402), photo = closed(9, 402, true)
  assert.equal(many.w.filter(Boolean).length, 16); near(many.w[0], many.w[15], "tutte uguali"); near(many.x[15] + many.w[15], 402, "fino al bordo")
  assert.deepEqual([photo.x[0], photo.w[0], photo.w[1]], [0, 402, 0])
})

test("mentre si apre dall'elenco non si vedono vuoti fra una copertina e l'altra", () => {
  for (const [n, f, poster] of [[8, 0, false], [14, 6, false], [30, 20, false], [9, 0, true], [9, 4, true]]) {
    const from = closed(n, 402, poster), to = fan(f, n, 402, 301, poster ? 338 : 301)
    for (let t = 0; t <= 1.001; t += .05) {
      const spots = between(from, to, t), {x, w} = spots
      assert.ok(x[0] <= .01 && end(spots) >= 401.9, `${n} copertine, aperta al ${Math.round(t * 100)}%: da ${x[0]} a ${end(spots)}`)
      for (let j = 1; j < n; j++) assert.ok(x[j] - x[j - 1] - w[j - 1] <= 1.01, `la ${j + 1} è staccata al ${Math.round(t * 100)}%`)
    }
  }
})
