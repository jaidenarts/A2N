// I brani caricati prima del 22/12/2026 non hanno struttura, tinta e misure di copertina. Li rifà il computer di uno
// dei due, dal file, e valgono per tutti: uno alla volta, a pagina ferma, mentre l'app è aperta. Sul telefono mai:
// scaricare e decodificare i file ruberebbe rete e processore al brano che stai ascoltando.
import {trackOf} from "./ui"

// Quelli che non si riescono a leggere non si riprovano a ogni visita
const KEY = "a2n-remake-failed"
const failed = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]") } catch (_) { return [] } }
const idle = () => new Promise(ok => setTimeout(() => (window.requestIdleCallback || setTimeout)(ok), 3000))
const ask = (event, params) => new Promise((ok, no) => {
  setTimeout(no, 20000)
  window.A2N_PAGE ? window.A2N_PAGE.pushEvent(event, params, ok) : no()
})

// Un computer si riconosce dal mouse, non dalla larghezza: un iPhone grande in orizzontale è largo come una finestra
const computer = matchMedia("(hover:hover) and (pointer:fine)")
let busy = false
export async function remakeOld(rows) {
  if (busy || !computer.matches || !rows.length) return
  busy = true
  try {
    for (const t of rows.map(trackOf)) {
      if (!t || t.size > 60e6 || failed().includes(t.id)) continue
      await idle()
      if (!await remake(t)) { try { localStorage.setItem(KEY, JSON.stringify([...failed(), t.id].slice(-200))) } catch (_) {} }
    }
  } catch (_) {} finally { busy = false }
}

// false solo se il file non si legge: se manca la rete si riprova alla prossima visita
async function remake(t) {
  const {url} = await ask("source_url", {id: t.id})
  const res = await fetch(url)
  // File che non c'è: inutile riprovare. Magazzino occupato o irraggiungibile: alla prossima visita
  if (res.status === 404) return false
  if (!res.ok) throw new Error(`file: ${res.status}`)
  const [{readTags, audioShape}, file] = await Promise.all([import("./tags"), res.blob()])
  const tags = await readTags(file).catch(() => ({})), {shape} = await audioShape(file, {bpm: t.bpm, key: t.key || "-"})
  if (!shape) return false
  return (await ask("remake", {id: t.id, shape, thumb: tags.thumb, art: tags.art, tint: tags.tint}))?.ok !== false
}
