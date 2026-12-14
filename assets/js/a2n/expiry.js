const months = [
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"
]
const timestamp = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/
const pad = n => String(n).padStart(2, "0")

export function expiryLabel(iso, now = new Date()) {
  if (typeof iso !== "string" || !timestamp.test(iso)) return null
  const at = new Date(iso)
  const left = at - now
  // Date normalizza date impossibili come il 30 febbraio invece di rifiutarle.
  if (!Number.isFinite(left) || new Date(iso.slice(0, 10)).getUTCDate() !== Number(iso.slice(8, 10))) return null

  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`
  const day = at.getDate(), month = months[at.getMonth()], year = at.getFullYear()
  const when = `${day} ${month} ${year} alle ${time}`
  const yearSuffix = year === now.getFullYear() ? "" : ` ${year}`
  const date = `${day} ${month}${yearSuffix} · ${time}`
  if (left <= 0) {
    return {label: "Scaduto", expired: true, date, detail: `Scaduto il ${when}. Il brano potrebbe non essere ancora nel cestino.`, hot: true}
  }

  // I giorni di calendario locali non durano sempre 24 ore.
  const hot = left <= 86400000
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  let label
  if (left <= 3600000) label = `Tra ${Math.ceil(left / 60000)} min`
  else if (at.toDateString() === now.toDateString()) label = `Oggi ${time}`
  else if (at.toDateString() === tomorrow.toDateString()) label = hot ? `Domani ${time}` : "Domani"
  else label = `${day} ${month.slice(0, 3)}${yearSuffix}`

  return {label, date, detail: `Scade il ${when}`, hot}
}
