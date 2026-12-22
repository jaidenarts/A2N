// Lettura dei dati di un file audio nel browser, prima del caricamento (brand book, tavola 06):
// titolo, artista, genere, BPM, tonalità (convertita in Camelot) e copertina dai tag del file,
// tinta della copertina, struttura (battute, drop, onda a tre bande) e durata dall'audio stesso.
import {breather, shapeOf} from "./analysis.js"

const latin = a => { let s = ""; for (const c of a) s += String.fromCharCode(c); return s }

function id3txt(d) {
  const enc = d[0], r = d.subarray(1)
  const be = enc === 2 || (enc === 1 && r[0] === 0xfe && r[1] === 0xff)
  const s = enc === 0 ? latin(r) : new TextDecoder(be ? "utf-16be" : enc === 1 ? "utf-16le" : "utf-8").decode(r)
  return (s.split("\0").filter(Boolean)[0] || "").trim()
}

const CAM = {
  m: {"G#": 1, "D#": 2, "A#": 3, F: 4, C: 5, G: 6, D: 7, A: 8, E: 9, B: 10, "F#": 11, "C#": 12},
  M: {B: 1, "F#": 2, "C#": 3, "G#": 4, "D#": 5, "A#": 6, F: 7, C: 8, G: 9, D: 10, A: 11, E: 12},
}
const FLAT = {Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E"}

export function toCamelot(k) {
  k = (k || "").trim().replace("♯", "#").replace("♭", "b")
  if (/^(?:[1-9]|1[0-2])[ab]$/i.test(k)) return k.toUpperCase()
  const m = /^([A-G])([#b]?)\s*(m|min|minor|maj|major)?$/i.exec(k)
  if (!m) return ""
  let n = m[1].toUpperCase() + m[2]
  n = FLAT[n] || n
  const minor = m[3] !== "M" && /^m(in(or)?)?$/i.test(m[3] || "")
  const v = (minor ? CAM.m : CAM.M)[n]
  return v ? v + (minor ? "A" : "B") : ""
}

export function guessType(s) {
  s = " " + (s || "").toLowerCase() + " "
  if (/mash-?\s?up|\bvs\.?\s| × /.test(s)) return "mashup"
  if (/bootleg/.test(s)) return "bootleg"
  if (/acap+el+a|a cappella|instrumental|\btool\b|\bloop\b/.test(s)) return "tool"
  if (/\b(re-?edit|edit)\b/.test(s) && !/radio edit/.test(s)) return "edit"
  if (/\bremix\b|\brmx\b|\brework\b|\bflip\b/.test(s)) return "remix"
  return "original"
}

// Tre colori vivi dalla copertina, per l'aura in alto e il disco
export function paletteOf(bmp) {
  const c = document.createElement("canvas"); c.width = c.height = 24
  const x = c.getContext("2d"); x.drawImage(bmp, 0, 0, 24, 24)
  const d = x.getImageData(0, 0, 24, 24).data, px = []
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b)
    px.push({r, g, b, w: (mx - mn) / 255 * (mx / 255), h: Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b)})
  }
  px.sort((a, b) => b.w - a.w)
  const top = px.slice(0, 120).sort((a, b) => a.h - b.h), n = Math.ceil(top.length / 3)
  const hex = v => Math.round(v).toString(16).padStart(2, "0")
  const DUO = ["#244be8", "#6d5bd0", "#4e7ce5"]
  return [0, 1, 2].map(k => {
    const g = top.slice(k * n, (k + 1) * n)
    if (!g.length) return DUO[k]
    const a = g.reduce((s, p) => [s[0] + p.r, s[1] + p.g, s[2] + p.b], [0, 0, 0])
    return "#" + a.map(v => hex(v / g.length)).join("")
  })
}

// La copertina quadrata, tagliata dal centro, alle misure che servono (A2N.Library.Track): 600 px, 256 per le
// righe (16 KB invece di 77) e fino a 1200 per il lettore, se il file ce l'ha
function square(src, size, side = Math.min(src.width, src.height)) {
  const c = document.createElement("canvas"); c.width = c.height = Math.min(size, side)
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"
  x.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, c.width, c.height)
  return c
}
// toBlob comprime fuori dal filo principale: con toDataURL la pagina restava ferma un decimo di secondo a brano
const jpeg = (canvas, quality) => new Promise((resolve, reject) => canvas.toBlob(blob => {
  const r = new FileReader()
  r.onload = () => resolve(r.result); r.onerror = reject
  r.readAsDataURL(blob)
}, "image/jpeg", quality))
async function covers(out, bmp) {
  const mid = square(bmp, 600), big = Math.min(bmp.width, bmp.height) > 660 && square(bmp, 1200)
  const [cover, thumb, art] = await Promise.all([jpeg(mid, .86), jpeg(square(mid, 256), .8), big && jpeg(big, .8)])
  Object.assign(out, {cover, thumb}, art && {art})
  out.tint = tintOf(square(mid, 32).getContext("2d").getImageData(0, 0, 32, 32).data)
}

// Una tinta sola, presa dove la foto è davvero colorata: [croma, angolo, chiarezza media] in OKLCH. La croma è 0
// se la copertina è in bianco e nero. La chiarezza dice quanto schiarire l'onda ritagliata nella foto (tint.js).
export function tintOf(px) {
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, turn = 2 * Math.PI, N = 36
  const all = [], hist = new Float64Array(N)
  let light = 0
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = lin(px[i]), g = lin(px[i + 1]), b = lin(px[i + 2])
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b)
    const x = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, y = .0259040371 * l + .7827717662 * m - .808675766 * s
    const p = {L: .2104542553 * l + .793617785 * m - .0040720468 * s, C: Math.hypot(x, y), H: (Math.atan2(y, x) + turn) % turn}
    light += p.L; all.push(p)
    if (p.C > .035 && p.L > .1) hist[Math.floor(p.H / turn * N) % N] += p.C
  }
  light = +(light / (all.length || 1)).toFixed(3)
  const smooth = Array.from(hist, (v, i) => v + .7 * (hist[(i + 1) % N] + hist[(i + N - 1) % N])), center = (smooth.indexOf(Math.max(...smooth)) + .5) / N * turn
  const near = all.filter(p => p.C > .035 && p.L > .1 && Math.abs(((p.H - center + 1.5 * turn) % turn) - turn / 2) < turn / 12)
  if (near.length < all.length * .03 || !near.length) return [0, 0, light]
  let x = 0, y = 0
  for (const p of near) { x += p.C * Math.cos(p.H); y += p.C * Math.sin(p.H) }
  const chroma = near.map(p => p.C).sort((a, b) => a - b)[Math.floor(near.length * .75)]
  return [+chroma.toFixed(3), +((Math.atan2(y, x) + turn) % turn).toFixed(3), light]
}

// RIFF/AIFF possono avere centinaia di MB di audio prima dei tag. Si leggono solo
// le intestazioni e i blocchi di metadati, con un tetto anche per i file danneggiati.
const MAX_TAGS = 16_000_000
const MAX_CHUNKS = 512
const slice = async (file, start, size) => new Uint8Array(await file.slice(start, start + size).arrayBuffer())
const text = (b, p = 0) => latin(b.subarray(p, p + 4))
const u32 = (b, p, le = false) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(p, le)
const ss = (b, p) => (b[p] & 127) << 21 | (b[p + 1] & 127) << 14 | (b[p + 2] & 127) << 7 | (b[p + 3] & 127)
const utf8 = new TextDecoder()

function field(out, id, value) {
  const s = value.split("\0", 1)[0].trim()
  if (!s) return
  switch (id) {
    case "TIT2": case "TITLE": case "NAME": case "INAM": out.title = s.slice(0, 200); break
    case "TPE1": case "ARTIST": case "AUTH": case "IART": out.artist = s.slice(0, 200); break
    case "TCON": case "GENRE": case "IGNR": out.genre = s.replace(/^\(\d+\)/, "").slice(0, 80); break
    case "TKEY": case "INITIALKEY": case "INITIAL KEY": case "KEY": {
      const key = toCamelot(s)
      if (key) out.key = key
      break
    }
    case "TBPM": case "BPM": case "IBPM": case "TEMPO": {
      const bpm = Math.round(Number(s.replace(",", ".").replace(/\s*bpm$/i, "")))
      if (bpm > 0 && bpm <= 400) out.bpm = bpm
    }
  }
}

function picture(out, kind, data) {
  if (!data.length) { out.coverBad = true; return }
  if (!out.picture || kind === 3) out.picture = data
}

function apic(out, d) {
  const end = d.indexOf(0, 1)
  if (end < 0 || end > 128) { out.coverBad = true; return }
  let p = end + 2
  if (d[0] === 1 || d[0] === 2) {
    while (p + 1 < d.length && (d[p] || d[p + 1])) p += 2
    p += 2
  } else {
    while (p < d.length && d[p]) p++
    p++
  }
  picture(out, d[end + 1], d.subarray(p))
}

function unsync(b) {
  let n = 0
  for (let i = 0; i < b.length; i++) {
    b[n++] = b[i]
    if (b[i] === 255 && b[i + 1] === 0) i++
  }
  return b.subarray(0, n)
}

function id3(out, tag) {
  const ver = tag[3], flags = tag[5]
  if (tag.length < 10 || text(tag).slice(0, 3) !== "ID3" || (ver !== 3 && ver !== 4)) return
  let b = tag.subarray(10, ss(tag, 6) + 10)
  if (ver === 3 && (flags & 128)) b = unsync(b)
  if (b.length < 4) return
  let p = flags & 0x40 ? (ver === 4 ? ss(b, 0) : u32(b, 0) + 4) : 0
  for (let n = 0; p + 10 <= b.length && n < MAX_CHUNKS; n++) {
    const id = text(b, p), fmt = b[p + 9]
    if (!/^[A-Z0-9]{4}$/.test(id)) break
    const size = ver === 4 ? ss(b, p + 4) : u32(b, p + 4)
    p += 10
    if (p + size > b.length) { if (id === "APIC") out.coverBad = true; break }
    let d = b.subarray(p, p + size)
    p += size
    if (!size || (fmt & (ver === 4 ? 0x4c : 0xe0))) continue
    if (ver === 4 && ((flags & 128) || (fmt & 2))) d = unsync(d)
    if (ver === 4 && (fmt & 1)) d = d.subarray(4)
    if (id === "APIC") apic(out, d)
    else if (id[0] === "T" && d.length <= 4096) field(out, id, id3txt(d))
  }
}

function comments(out, b) {
  if (b.length < 8) return
  let p = 4 + u32(b, 0, true)
  if (p + 4 > b.length) return
  const count = Math.min(MAX_CHUNKS, u32(b, p, true))
  p += 4
  for (let i = 0; i < count && p + 4 <= b.length; i++) {
    const length = u32(b, p, true)
    p += 4
    if (p + length > b.length) break
    if (length <= 4096) {
      const entry = utf8.decode(b.subarray(p, p + length)), eq = entry.indexOf("=")
      if (eq > 0) field(out, entry.slice(0, eq).toUpperCase(), entry.slice(eq + 1))
    }
    p += length
  }
}

function flacPicture(out, b) {
  // Tipo, MIME, descrizione, larghezza/altezza/profondità/colori, dimensione e dati.
  if (b.length < 32) { out.coverBad = true; return }
  let p = 8 + u32(b, 4)
  if (p + 4 > b.length) { out.coverBad = true; return }
  p += 4 + u32(b, p) + 16
  if (p + 4 > b.length) { out.coverBad = true; return }
  const size = u32(b, p)
  if (p + 4 + size > b.length) { out.coverBad = true; return }
  picture(out, u32(b, 0), b.subarray(p + 4, p + 4 + size))
}

function info(out, b) {
  if (text(b) !== "INFO") return
  for (let p = 4, n = 0; p + 8 <= b.length && n < MAX_CHUNKS; n++) {
    const id = text(b, p), size = u32(b, p + 4, true)
    p += 8
    if (p + size > b.length) break
    if (size <= 4096) field(out, id, decodeText(b.subarray(p, p + size)))
    p += size + (size & 1)
  }
}

function decodeText(b) {
  const s = utf8.decode(b)
  return s.includes("�") ? latin(b) : s
}

async function chunks(file, sig, out) {
  const flac = sig === "fLaC", wav = sig === "RIFF"
  const header = flac ? 4 : 8
  let p = flac ? 4 : 12, budget = MAX_TAGS, bytesPerSecond
  const secondary = {}
  for (let n = 0; p + header <= file.size && n < MAX_CHUNKS; n++) {
    const h = await slice(file, p, header)
    const type = flac ? h[0] & 127 : text(h).toUpperCase()
    const size = flac ? u32(h, 0) & 0xffffff : u32(h, 4, wav)
    p += header
    if (p + size > file.size) { if (type === 6) out.coverBad = true; break }
    if (type === "DATA" && bytesPerSecond) out.duration = Math.round(size / bytesPerSecond)
    if ([0, 4, 6, "ID3 ", "LIST", "NAME", "AUTH", "FMT ", "COMM"].includes(type) && size <= budget) {
      const b = await slice(file, p, size)
      budget -= size
      if (type === 4) comments(out, b)
      else if (type === 6) flacPicture(out, b)
      else if (type === 0 && size === 34) {
        const rate = u32(b, 10) >>> 12, samples = (b[13] & 15) * 2 ** 32 + u32(b, 14)
        if (rate && samples) out.duration = Math.round(samples / rate)
      } else if (type === "COMM" && sig === "FORM" && size >= 18) {
        // Nell'AIFF la frequenza è un numero in virgola mobile esteso a 80 bit.
        const exponent = (b[8] << 8) + b[9] - 16383
        const rate = (u32(b, 10) + u32(b, 14) / 2 ** 32) * 2 ** (exponent - 31)
        if (rate >= 1000 && rate <= 768000) out.duration = Math.round(u32(b, 2) / rate)
      } else if (type === "FMT " && wav && size >= 12) bytesPerSecond = u32(b, 8, true)
      else if (type === "ID3 ") id3(out, b)
      else if (type === "LIST" && wav) info(secondary, b)
      else if ((type === "NAME" || type === "AUTH") && size <= 4096) field(secondary, type, decodeText(b))
    } else if (type === 6) out.coverBad = true
    if (flac && (h[0] & 128)) break
    p += size + (flac ? 0 : size & 1)
  }
  // I tag ID3 del software DJ prevalgono sui campi nativi del contenitore.
  for (const [k, v] of Object.entries(secondary)) out[k] ||= v
}

// Le dimensioni MP4 includono l'intestazione. 1 indica la variante a 64 bit,
// 0 estende l'atomo fino alla fine del contenitore.
function atom(bytes, limit) {
  if (bytes.length < 8) return null
  let size = u32(bytes, 0) || limit, start = 8
  if (size === 1) {
    if (bytes.length < 16) return null
    size = u32(bytes, 8) * 2 ** 32 + u32(bytes, 12)
    start = 16
  }
  if (size < start || size > limit) return null
  return {type: text(bytes, 4), start, size}
}

function* items(bytes) {
  for (let n = 0; n < MAX_CHUNKS; n++) {
    const box = atom(bytes, bytes.length)
    if (!box) break
    yield [box.type, bytes.subarray(box.start, box.size)]
    bytes = bytes.subarray(box.size)
  }
}

function itunes(out, bytes) {
  const fields = {"©nam": "TITLE", "©ART": "ARTIST", "©gen": "GENRE", "©key": "KEY", "©bpm": "BPM", tmpo: "BPM"}
  for (const [type, box] of items(bytes)) {
    let name = fields[type], data
    for (const [id, value] of items(box)) {
      if (id === "name" && type === "----" && value.length <= 128) name = utf8.decode(value.subarray(4)).toUpperCase()
      if (id === "data" && !data) data = value
    }
    if (!data || data.length < 8) continue
    const format = u32(data, 0), value = data.subarray(8)
    if (type === "covr") picture(out, 3, value)
    else if (name === "BPM" && (format === 21 || format === 22) && value.length <= 4) {
      field(out, "BPM", String(value.reduce((n, byte) => n * 256 + byte, 0)))
    } else if (value.length <= 4096) {
      const s = format === 2 ? new TextDecoder("utf-16be").decode(value) : utf8.decode(value)
      if (type === "aART" && !out.artist) field(out, "ARTIST", s)
      else if (name) field(out, name, s)
    }
  }
}

async function mp4(file, out) {
  let budget = MAX_CHUNKS
  async function find(start, end, parent) {
    for (let p = start; p + 8 <= end && budget-- > 0;) {
      let head = await slice(file, p, 8)
      if (u32(head, 0) === 1 && end - p >= 16) head = await slice(file, p, 16)
      const box = atom(head, end - p)
      if (!box) break
      const body = p + box.start, next = p + box.size
      if (box.type === "ilst" && parent === "meta") {
        itunes(out, await slice(file, body, Math.min(next - body, MAX_TAGS)))
        return true
      }
      if ((box.type === "moov" && !parent) || (box.type === "udta" && parent === "moov") ||
          (box.type === "meta" && parent !== "meta")) {
        if (await find(body + (box.type === "meta" ? 4 : 0), next, box.type)) return true
      }
      p = next
    }
    return false
  }
  await find(0, file.size, "")
}

// Verifica le dimensioni prima di allocare la bitmap. Una copertina compressa
// di pochi KB può altrimenti richiedere centinaia di MB in fase di decodifica.
function imageType(b) {
  const fits = (w, h) => w > 0 && h > 0 && w * h <= 16_777_216
  if (b.length >= 24 && u32(b, 0) === 0x89504e47 && fits(u32(b, 16), u32(b, 20))) return "image/png"
  if (b[0] !== 255 || b[1] !== 216) return null
  const u16 = i => (b[i] << 8) + b[i + 1]
  for (let p = 2; p + 8 < b.length && b[p] === 255;) {
    if (b[p + 1] === 255) { p++; continue }
    const marker = b[p + 1], length = u16(p + 2)
    if (length < 2) break
    if (marker >= 0xc0 && marker <= 0xc3) return fits(u16(p + 5), u16(p + 7)) ? "image/jpeg" : null
    p += length + 2
  }
  return null
}

export async function readTags(file) {
  const head = await slice(file, 0, 12), sig = text(head), format = text(head, 8)
  const out = {ok: sig.startsWith("ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) ||
    (sig === "RIFF" && format === "WAVE") || sig === "fLaC" ||
    (sig === "FORM" && ["AIFF", "AIFC"].includes(format)) || text(head, 4) === "ftyp"}
  if (!out.ok) return out
  if (sig.startsWith("ID3")) id3(out, await slice(file, 0, Math.min(MAX_TAGS, 10 + ss(head, 6))))
  else if (["fLaC", "RIFF", "FORM"].includes(sig)) await chunks(file, sig, out)
  else if (text(head, 4) === "ftyp") await mp4(file, out)
  if (!out.picture) return out
  const data = out.picture, type = imageType(data)
  delete out.picture
  if (!type) { out.coverBad = true; return out }
  let bmp
  try {
    bmp = await createImageBitmap(new Blob([data], {type}))
    await covers(out, bmp)
    out.pal = paletteOf(bmp)
    delete out.coverBad
  } catch (_) {
    out.coverBad = true
  } finally { bmp?.close?.() }
  return out
}

// Decodifica un solo brano alla volta anche se si selezionano più lotti.
let analysis = Promise.resolve()
export function audioShape(file, options = {}) {
  const next = analysis.then(() => analyze(file, options))
  analysis = next.catch(() => ({}))
  return analysis
}

async function analyze(file, {bpm, key, active}) {
  if (file.size > 60 * 1024 * 1024 || (active && !active())) return {}
  try {
    const buf = await decodeAudio(await file.arrayBuffer()), sr = buf.sampleRate, pause = breather()
    const channels = Array.from({length: Math.min(2, buf.numberOfChannels)}, (_, i) => buf.getChannelData(i))
    const out = {duration: Math.round(buf.duration), peaks: peaksOf(channels)}
    await pause()
    if (!key) out.key = await estimateKey(channels[0], sr, pause)
    await pause()
    const shape = await shapeOf(channels, sr, {bpm, pause})
    if (shape) out.shape = shape
    // Senza un battito chiaro (ambient, rumore) meglio nessun numero che un numero sbagliato
    if (!bpm && shape?.clear) out.bpm = shape.bpm
    return out
  } catch (_) { return {} }
}

async function decodeAudio(bytes) {
  const C = window.AudioContext || window.webkitAudioContext
  const ctx = new C()
  try { return await ctx.decodeAudioData(bytes) } finally { ctx.close && ctx.close() }
}

// Onda precisa: per ogni pezzo l'energia media (si vedono break, drop e riprese) mescolata al picco
// (si vedono i colpi), su entrambi i canali. Si normalizza sul 98° percentile, non sul massimo:
// un solo picco non schiaccia tutto il resto.
function peaksOf(chans, n = 400) {
  const len = chans[0].length, step = Math.max(1, Math.floor(len / n)), rms = [], pk = []
  for (let i = 0; i < n; i++) {
    let sum = 0, cnt = 0, m = 0
    for (let j = i * step, e = Math.min(len, (i + 1) * step); j < e; j += 4) {
      let v = 0; for (const c of chans) v += Math.abs(c[j]); v /= chans.length
      sum += v * v; cnt++; if (v > m) m = v
    }
    rms.push(Math.sqrt(sum / (cnt || 1))); pk.push(m)
  }
  const top = arr => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length * 0.98)] || 1 }
  const tr = top(rms), tp = top(pk)
  return rms.map((r, i) => Math.round(Math.min(1, 0.7 * r / tr + 0.3 * pk[i] / tp) * 100))
}

// Tonalità stimata dal file quando il tag manca, in notazione Camelot (es. "8A").
// Cromagramma: audio ricampionato a ~11 kHz, FFT da 4096 punti, energia di ogni nota (80 Hz–2 kHz)
// sommata per classe di altezza, poi confronto con i profili di Temperley di tutte le 24 tonalità.
// Analizza al massimo 90 secondi dal centro del brano; se il risultato è incerto non scrive niente.
const MAJ = [0.748, 0.060, 0.488, 0.082, 0.670, 0.460, 0.096, 0.715, 0.104, 0.366, 0.057, 0.400]
const MIN = [0.712, 0.084, 0.474, 0.618, 0.049, 0.460, 0.105, 0.747, 0.404, 0.067, 0.133, 0.330]

function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr
      }
    }
  }
}

function corr(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / 12, mb = b.reduce((s, v) => s + v, 0) / 12
  let n = 0, da = 0, db = 0
  for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2 }
  return da && db ? n / Math.sqrt(da * db) : 0
}

// Classe di altezza (0 = Do) → Camelot. Maggiore: Do = 8B, Sol = 9B… Minore: La = 8A, Mi = 9A…
export const camelotOf = (pc, minor) => minor ? `${((pc + 3) * 7 + 7) % 12 + 1}A` : `${(pc * 7 + 7) % 12 + 1}B`

async function estimateKey(ch, sr, pause) {
  const d = Math.max(1, Math.round(sr / 11025)), sr2 = sr / d
  const span = Math.min(ch.length, Math.round(sr * 90)), from = Math.max(0, Math.floor((ch.length - span) / 2))
  const len = Math.floor(span / d)
  if (len < sr2 * 8) return null
  const x = new Float32Array(len)
  for (let i = 0; i < len; i++) { let s = 0; const o = from + i * d; for (let j = 0; j < d; j++) s += ch[o + j] || 0; x[i] = s / d }
  const N = 4096, hop = 2048, win = new Float32Array(N)
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))
  // Bin → classe di altezza, una volta sola
  const kb = Math.ceil(40 * N / sr2), kb1 = Math.floor(250 * N / sr2)
  const k0 = Math.ceil(80 * N / sr2), k1 = Math.min(N / 2 - 1, Math.floor(2000 * N / sr2)), pcOf = new Int8Array(k1 + 1)
  for (let k = kb; k <= k1; k++) pcOf[k] = ((Math.round(69 + 12 * Math.log2(k * sr2 / N / 440)) % 12) + 12) % 12
  const chroma = new Float64Array(12), bass = new Float64Array(12), re = new Float64Array(N), im = new Float64Array(N), fr = new Float64Array(12)
  let used = 0
  for (let o = 0; o + N <= len; o += hop) {
    await pause()
    let e = 0
    for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; e += x[o + i] * x[o + i] }
    if (e / N < 1e-6) continue // silenzio
    fft(re, im)
    fr.fill(0)
    for (let k = k0; k <= k1; k++) fr[pcOf[k]] += Math.sqrt(Math.hypot(re[k], im[k]))
    // Basso a parte: la nota che il basso suona di più di solito è la tonica
    let bm = 0; const bf = new Float64Array(12)
    for (let k = kb; k <= kb1; k++) { const m = Math.hypot(re[k], im[k]); bf[pcOf[k]] += m; if (bf[pcOf[k]] > bm) bm = bf[pcOf[k]] }
    if (bm) for (let p = 0; p < 12; p++) bass[p] += bf[p] / bm
    const mx = Math.max(...fr); if (!mx) continue
    for (let p = 0; p < 12; p++) chroma[p] += fr[p] / mx
    used++
  }
  if (used < 20) return null
  const c = [...chroma], scores = []
  for (let pc = 0; pc < 12; pc++) {
    const rot = prof => prof.map((_, i) => prof[(i - pc + 12) % 12])
    scores.push({pc, minor: false, r: corr(c, rot(MAJ))}, {pc, minor: true, r: corr(c, rot(MIN))})
  }
  scores.sort((a, b) => b.r - a.r)
  let [best, second] = scores
  // Incerto: correlazione bassa, oppure seconda tonalità quasi pari e non compatibile
  if (best.r < 0.45) return null
  const k1s = camelotOf(best.pc, best.minor), k2s = camelotOf(second.pc, second.minor)
  if (best.r - second.r < 0.015 && k1s.slice(0, -1) !== k2s.slice(0, -1)) return null
  // Maggiore o relativa minore hanno le stesse note: decide il basso. A pari merito vince la minore,
  // che nella musica da club è la più comune. (Stesso numero Camelot: si mixano comunque.)
  if (!best.minor) { const m = (best.pc + 9) % 12; if (bass[m] >= 0.85 * bass[best.pc]) best = {pc: m, minor: true} }
  else { const M = (best.pc + 3) % 12; if (bass[M] > 1.25 * bass[best.pc]) best = {pc: M, minor: false} }
  return camelotOf(best.pc, best.minor)
}
