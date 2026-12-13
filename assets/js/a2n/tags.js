// Lettura dei dati di un file audio nel browser, prima del caricamento (brand book, tavola 06):
// titolo, artista, genere, BPM, tonalità (convertita in Camelot) e copertina dai tag ID3v2.3/2.4,
// colori della copertina per la luce dell'interfaccia, forma d'onda e durata dall'audio stesso.

const latin = a => { let s = ""; for (const c of a) s += String.fromCharCode(c); return s }

function id3txt(d) {
  const enc = d[0], r = d.subarray(1)
  const s = enc === 0 ? latin(r) : new TextDecoder(enc === 1 ? "utf-16" : enc === 2 ? "utf-16be" : "utf-8").decode(r)
  return (s.split("\0").filter(Boolean)[0] || "").trim()
}

const CAM = {
  m: {"G#": 1, "D#": 2, "A#": 3, F: 4, C: 5, G: 6, D: 7, A: 8, E: 9, B: 10, "F#": 11, "C#": 12},
  M: {B: 1, "F#": 2, "C#": 3, "G#": 4, "D#": 5, "A#": 6, F: 7, C: 8, G: 9, D: 10, A: 11, E: 12},
}
const FLAT = {Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E"}

export function toCamelot(k) {
  k = (k || "").trim().replace("♯", "#").replace("♭", "b")
  if (/^\d{1,2}[ab]$/i.test(k)) return k.toUpperCase()
  const m = /^([A-Ga-g])([#b]?)\s*(m|min|minor|maj|major)?$/.exec(k)
  if (!m) return k.slice(0, 4)
  let n = m[1].toUpperCase() + m[2]
  n = FLAT[n] || n
  const minor = /^m(in(or)?)?$/.test(m[3] || "")
  const v = (minor ? CAM.m : CAM.M)[n]
  return v ? v + (minor ? "A" : "B") : k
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

// Copertina ridotta a 600×600 JPEG: leggera da inviare, nitida anche sul disco grande
async function coverDataUrl(bmp) {
  const size = Math.min(600, Math.max(bmp.width, bmp.height))
  const c = document.createElement("canvas"); c.width = c.height = size
  const x = c.getContext("2d")
  const s = Math.min(bmp.width, bmp.height), sx = (bmp.width - s) / 2, sy = (bmp.height - s) / 2
  x.drawImage(bmp, sx, sy, s, s, 0, 0, size, size)
  return c.toDataURL("image/jpeg", 0.86)
}

export async function readTags(file) {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer()), sig = latin(head.subarray(0, 4))
  const out = {
    ok: sig.startsWith("ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) || sig === "RIFF" ||
      sig === "fLaC" || sig === "FORM" || latin(head.subarray(4, 8)) === "ftyp",
  }
  if (!out.ok || !sig.startsWith("ID3") || head[3] < 3) return out
  const ver = head[3]
  const ss = (a, o) => (a[o] & 127) << 21 | (a[o + 1] & 127) << 14 | (a[o + 2] & 127) << 7 | (a[o + 3] & 127)
  const b = new Uint8Array(await file.slice(10, 10 + ss(head, 6)).arrayBuffer())
  let p = head[5] & 0x40 ? (ver === 4 ? ss(b, 0) : ((b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0) + 4) : 0
  let pic = null
  while (p + 10 <= b.length) {
    const id = latin(b.subarray(p, p + 4)); if (!/^[A-Z0-9]{4}$/.test(id)) break
    const sz = ver === 4 ? ss(b, p + 4) : (b[p + 4] << 24 | b[p + 5] << 16 | b[p + 6] << 8 | b[p + 7]) >>> 0
    const d = b.subarray(p + 10, p + 10 + sz); p += 10 + sz
    if (!sz) continue
    try {
      if (id === "TIT2") out.title = id3txt(d)
      else if (id === "TPE1") out.artist = id3txt(d)
      else if (id === "TCON") out.genre = id3txt(d).replace(/^\(\d+\)/, "")
      else if (id === "TBPM") out.bpm = Math.round(parseFloat(id3txt(d))) || null
      else if (id === "TKEY") out.key = toCamelot(id3txt(d))
      else if (id === "APIC") {
        const enc = d[0]; let i = 1
        while (i < d.length && d[i]) i++
        const mime = latin(d.subarray(1, i)) || "image/jpeg"; i++
        const kind = d[i++]
        if (enc === 1 || enc === 2) { while (i + 1 < d.length && (d[i] || d[i + 1])) i += 2; i += 2 } else { while (i < d.length && d[i]) i++; i++ }
        if (!pic || kind === 3) pic = {mime: /png/i.test(mime) ? "image/png" : "image/jpeg", data: d.slice(i)}
      }
    } catch (_) {}
  }
  if (pic) {
    try {
      const blob = new Blob([pic.data], {type: pic.mime}), bmp = await createImageBitmap(blob)
      out.pal = paletteOf(bmp)
      out.cover = await coverDataUrl(bmp)
      bmp.close && bmp.close()
    } catch (_) { out.coverBad = true }
  }
  return out
}

// Forma d'onda (400 valori 0–100) e durata. Per file molto grandi si salta: la crea il server.
export async function audioShape(file) {
  if (file.size > 60 * 1024 * 1024) return {}
  try {
    const buf = await decodeAudio(await file.arrayBuffer())
    const ch = buf.getChannelData(0)
    let bpm = null, key = null
    try { bpm = estimateBpm(ch, buf.sampleRate) } catch (_) {}
    try { key = estimateKey(ch, buf.sampleRate) } catch (_) {}
    return {duration: Math.round(buf.duration), peaks: peaksOf(buf), bpm, key}
  } catch (_) { return {} }
}

export async function decodeAudio(bytes) {
  const C = window.AudioContext || window.webkitAudioContext
  const ctx = new C()
  try { return await ctx.decodeAudioData(bytes) } finally { ctx.close && ctx.close() }
}

// Onda precisa: per ogni pezzo l'energia media (si vedono break, drop e riprese) mescolata al picco
// (si vedono i colpi), su entrambi i canali. Si normalizza sul 98° percentile, non sul massimo:
// un solo picco non schiaccia tutto il resto.
export function peaksOf(buf, n = 400) {
  const chans = Array.from({length: Math.min(2, buf.numberOfChannels)}, (_, i) => buf.getChannelData(i))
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

// BPM stimati dal file quando il tag manca. Pensato per musica da club (cassa regolare):
// 1) passa-basso sulla cassa, 2) inviluppo di energia ogni ~3 ms, 3) attacchi (salite di energia),
// 4) autocorrelazione: ogni BPM tra 78 e 185 somma i picchi a 1–4 battute (passo 0,05 BPM).
// Si analizzano al massimo 90 secondi presi dal centro del brano.
export function estimateBpm(ch, sr) {
  const hop = Math.max(64, Math.round(sr / 344)), fps = sr / hop
  const span = Math.min(ch.length, Math.round(sr * 90)), from = Math.max(0, Math.floor((ch.length - span) / 2))
  const a = 1 - Math.exp(-2 * Math.PI * 160 / sr)
  const frames = Math.floor(span / hop)
  if (frames < fps * 8) return null
  // Inviluppo levigato (~25 Hz): senza, l'energia oscilla col periodo della cassa stessa
  const c = 1 - Math.exp(-2 * Math.PI * 25 / sr)
  const env = new Float32Array(frames)
  let y = 0, z = 0
  for (let f = 0; f < frames; f++) {
    const o = from + f * hop
    for (let i = 0; i < hop; i++) { y += a * (ch[o + i] - y); z += c * (y * y - z) }
    env[f] = Math.log1p(z * 1000)
  }
  const on = new Float32Array(frames)
  let mean = 0
  for (let f = 1; f < frames; f++) { on[f] = Math.max(0, env[f] - env[f - 1]); mean += on[f] }
  mean /= frames
  for (let f = 0; f < frames; f++) on[f] = Math.max(0, on[f] - mean)
  // Autocorrelazione una volta sola, poi ogni BPM candidato (passo 0,05) somma i picchi a 1, 2, 3 e 4 battute
  const maxLag = Math.min(frames - 1, Math.ceil(fps * 60 / 78 * 4) + 2)
  const AC = new Float32Array(maxLag + 1)
  for (let l = 1; l <= maxLag; l++) { let s = 0; for (let f = l; f < frames; f++) s += on[f] * on[f - l]; AC[l] = s / (frames - l) }
  const at = x => { const i = Math.floor(x), t = x - i; return i + 1 > maxLag ? 0 : AC[i] * (1 - t) + AC[i + 1] * t }
  let best = -1, bpm = 0, sum = 0, n = 0
  for (let b = 78; b <= 185; b += 0.05) {
    const lag = fps * 60 / b
    const sc = at(lag) + 0.7 * at(2 * lag) + 0.5 * at(3 * lag) + 0.4 * at(4 * lag)
    sum += sc; n++
    if (sc > best) { best = sc; bpm = b }
  }
  // Senza un battito chiaro (ambient, rumore) meglio nessun numero che un numero sbagliato
  if (!bpm || best <= 0 || best < 2.2 * (sum / n)) return null
  while (bpm < 85) bpm *= 2
  while (bpm > 180) bpm /= 2
  return Math.round(bpm * 10) / 10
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

export function estimateKey(ch, sr) {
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
