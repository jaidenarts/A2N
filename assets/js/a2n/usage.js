// Lo spazio usato detto a parole: quanti brani ci stanno ancora, e una riga sola sotto. Sempre una: la finestra non cambia altezza.
const MB = 1048576, GB = 1073741824
const TRACK = 12e6 // un brano in MP3, a occhio

export const size = b => {
  const g = b / GB
  if (g >= 0.95) return `${(g >= 10 ? g.toFixed(0) : g.toFixed(1).replace(".0", "")).replace(".", ",")} GB`
  return `${b > 0 ? Math.max(1, Math.round(b / MB)) : 0} MB`
}

export function usageText({total, free, trash = 0, cost = 0}) {
  const left = free - total, room = Math.floor(left / TRACK), over = left < 0
  return {
    title: over ? "Spazio gratuito finito" : room < 1 ? "Spazio quasi finito" : room === 1 ? "Posto per un altro brano" : `Posto per altri ${room} brani`,
    figure: `${size(total)} di ${size(free)}`,
    note: over ? `Costa circa ${cost.toFixed(2).replace(".", ",")} $ al mese: togliete qualche brano.`
      : trash > 0 ? `${size(trash)} nel cestino: si liberano da soli in 7 giorni.`
      : `I primi ${size(free)} sono gratuiti.`,
    state: over ? "over" : total / free >= 0.8 ? "warn" : "",
  }
}
