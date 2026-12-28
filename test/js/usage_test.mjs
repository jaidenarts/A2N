import assert from "node:assert/strict"
import {test} from "node:test"
import {size, usageText} from "../../assets/js/a2n/usage.js"

const MB = 1048576, free = 5 * 1024 * MB

test("le misure si leggono all'italiana", () => {
  assert.equal(size(0), "0 MB")
  assert.equal(size(300), "1 MB")
  assert.equal(size(102 * MB), "102 MB")
  assert.equal(size(4.3 * 1024 * MB), "4,3 GB")
  assert.equal(size(free), "5 GB")
  assert.equal(size(10 * 1024 * MB), "10 GB")
})

test("con tanto posto dice quanti brani ci stanno", () => {
  assert.deepEqual(usageText({total: 102 * MB, free}), {title: "Posto per altri 438 brani", figure: "102 MB di 5 GB", note: "I primi 5 GB sono gratuiti.", state: ""})
})

test("il cestino prende la riga sotto, ma non se si paga", () => {
  assert.equal(usageText({total: 102 * MB, free, trash: 72 * MB}).note, "72 MB nel cestino: si liberano da soli in 7 giorni.")
  assert.equal(usageText({total: free + 1024 * MB, free, trash: 72 * MB, cost: 0.02}).note, "Costa circa 0,02 $ al mese: togliete qualche brano.")
})

test("verso la fine: avviso dall'80%, poi finito", () => {
  assert.equal(usageText({total: free * 0.8, free}).state, "warn")
  assert.equal(usageText({total: free - 13e6, free}).title, "Posto per un altro brano")
  assert.equal(usageText({total: free - 1e6, free}).title, "Spazio quasi finito")
  const over = usageText({total: free + 1, free})
  assert.equal(over.title, "Spazio gratuito finito")
  assert.equal(over.state, "over")
})
