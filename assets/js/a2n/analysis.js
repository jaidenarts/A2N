// Struttura di un brano ricavata dal file: bande di frequenza, battito, battute e drop.
// Funzioni pure su Float32Array, senza DOM: girano uguali nel browser e nei test.
//
//   shapeOf(canali, sr, {bpm, pause}) → {bpm, first, beat1, sure, dur, drops, main, bars, m, wave, n, clear}
//   null se il file è troppo corto per avere una struttura
//
// Tutto si misura in tempo musicale: una colonna dell'onda è un sedicesimo, quattro fanno un battito,
// sedici una battuta. Il server controlla lo stesso formato in A2N.Library.Shape.
//
// Provata il 22/12/2026 su 42 brani sintetici con la verità nota: battiti entro 5 ms dall'inizio alla fine,
// drop principale entro una battuta in 39 casi su 39, nessun drop inventato nei 3 che non ne hanno.

const {log, max, min, floor, round, abs, hypot, sqrt} = Math

// Il lavoro si ferma ogni ~12 ms per lasciar passare tocchi e disegno: un brano di 5 minuti sono 13 milioni
// di campioni, e sul telefono in un colpo solo bloccherebbe la pagina per mezzo secondo.
// (MessageChannel e non setTimeout: con la pagina in secondo piano i timer scattano una volta al secondo.)
export function breather(ms = 12) {
  const {port1, port2} = new MessageChannel()
  let last = performance.now(), wake
  port1.onmessage = () => { last = performance.now(); wake() }
  return () => performance.now() - last < ms ? null : new Promise(resolve => { wake = resolve; port2.postMessage(0) })
}

// ---- Bande ----
// Butterworth del 4° ordine (due biquadratici): bassi sotto 160 Hz, acuti sopra 2600 Hz. I medi sono ciò che
// resta dell'energia. I bassi si calcolano a un ottavo della frequenza: bastano, e costano un ottavo.
const HOP = 256, DECIMATE = 8, Q = [0.54119610, 1.30656296]

function biquad(high, f, q, sr) {
  const w = 2 * Math.PI * f / sr, c = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 + a
  const b = high ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [(1 - c) / 2, 1 - c, (1 - c) / 2]
  return {b0: b[0] / n, b1: b[1] / n, b2: b[2] / n, a1: -2 * c / n, a2: (1 - a) / n}
}

async function bands([left, right = left], sr, pause) {
  const frames = floor(left.length / HOP)
  const all = new Float32Array(frames), high = new Float32Array(frames), low = new Float32Array(frames)
  const slow = new Float32Array(floor(left.length / DECIMATE))
  const [h1, h2] = Q.map(q => biquad(true, 2600, q, sr)), [l1, l2] = Q.map(q => biquad(false, 160, q, sr / DECIMATE))
  let u1 = 0, u2 = 0, v1 = 0, v2 = 0, r1 = 0, r2 = 0, s1 = 0, s2 = 0, count = 0, sum = 0, k = 0
  let p1 = 0, p2 = 0, q1 = 0, q2 = 0, t1 = 0, t2 = 0, w1 = 0, w2 = 0
  for (let f = 0; f < frames; f++) {
    if ((f & 255) === 0) await pause()
    let ea = 0, eh = 0, el = 0
    for (let i = f * HOP, e = i + HOP; i < e; i++) {
      const x = (left[i] + right[i]) * .5
      ea += x * x
      const y = h1.b0 * x + h1.b1 * u1 + h1.b2 * u2 - h1.a1 * v1 - h1.a2 * v2; u2 = u1; u1 = x; v2 = v1; v1 = y
      const z = h2.b0 * y + h2.b1 * r1 + h2.b2 * r2 - h2.a1 * s1 - h2.a2 * s2; r2 = r1; r1 = y; s2 = s1; s1 = z
      eh += z * z
      sum += x
      if (++count === DECIMATE) {
        const g = sum / DECIMATE; count = 0; sum = 0
        const a = l1.b0 * g + l1.b1 * p1 + l1.b2 * p2 - l1.a1 * q1 - l1.a2 * q2; p2 = p1; p1 = g; q2 = q1; q1 = a
        const b = l2.b0 * a + l2.b1 * t1 + l2.b2 * t2 - l2.a1 * w1 - l2.a2 * w2; t2 = t1; t1 = a; w2 = w1; w1 = b
        slow[k++] = b; el += b * b * DECIMATE
      }
    }
    all[f] = ea / HOP; high[f] = eh / HOP; low[f] = el / HOP
  }
  const mid = new Float32Array(frames)
  for (let i = 0; i < frames; i++) mid[i] = max(0, all[i] - high[i] - low[i])
  return {low, mid, high, slow, fps: sr / HOP, slowRate: sr / DECIMATE}
}

const quantile = (a, q) => { const s = Float32Array.from(a).sort(); return s[min(s.length - 1, floor(s.length * q))] || 0 }
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[floor(s.length / 2)] : 0 }

// ---- Attacchi ----
// Quanto cresce l'energia (in logaritmo) rispetto a 3 pezzi prima, meno la media locale.
function onsets(e, ref, step = 3) {
  const o = new Float32Array(e.length), k = 1 / max(1e-9, ref * 1e-3)
  for (let i = step; i < e.length; i++) o[i] = max(0, log(1 + k * e[i]) - log(1 + k * e[i - step]))
  return o
}
function aboveMean(o, r) {
  const n = o.length, u = new Float32Array(n); let s = 0
  for (let i = 0; i < min(n, r); i++) s += o[i]
  for (let i = 0; i < n; i++) {
    if (i + r < n) s += o[i + r]
    if (i - r - 1 >= 0) s -= o[i - r - 1]
    u[i] = max(0, o[i] - s / (min(n - 1, i + r) - max(0, i - r) + 1))
  }
  return u
}

// ---- Tempo ----
// Autocorrelazione su tutto il brano (non sui 90 secondi centrali: spesso cadono nel break, senza cassa), poi
// per ogni BPM si sommano i picchi a 1, 2, 4, 8 e 16 battiti: la battuta intera distingue il tempo giusto da 4/3 e 3/4.
async function tempo(on, fps, hint, pause) {
  const n = on.length, L = min(n - 1, floor(fps * 60 / 70 * 16) + 2), ac = new Float32Array(L + 1)
  for (let l = 1; l <= L; l++) {
    if ((l & 31) === 0) await pause()
    let s = 0
    for (let i = l; i < n; i += 2) s += on[i] * on[i - l]
    ac[l] = s / (n - l) * 2
  }
  const at = x => { const i = floor(x), t = x - i; return i + 1 > L ? 0 : ac[i] * (1 - t) + ac[i + 1] * t }
  const near = x => max(at(x - 1), at(x - .5), at(x), at(x + .5), at(x + 1))
  let best = {score: -1, bpm: 0}, sum = 0, count = 0
  const all = []
  for (let b = 70; b <= 180; b += .1) {
    const p = fps * 60 / b
    let s = at(p) + .8 * at(2 * p) + 1.2 * near(4 * p) + .8 * near(8 * p) + .6 * near(16 * p)
    // Preferenza larga per i tempi da pista (100-130): decide solo fra metà e doppio
    s *= Math.exp(-.5 * (Math.log2(b / 116) / .55) ** 2)
    all.push([b, s]); sum += s; count++
    if (s > best.score) best = {score: s, bpm: b}
  }
  const mean = sum / count || 1
  // Il BPM scritto nel file (o metà, o doppio: i 174 si scrivono anche 87) vince se l'audio lo regge almeno a metà
  if (hint) for (const g of [hint, hint * 2, hint / 2]) {
    const c = all.filter(x => abs(x[0] - g) < max(.6, g * .008)).reduce((a, x) => (x[1] > a[1] ? x : a), [0, 0])
    if (c[1] > .5 * best.score) return {clarity: c[1] / mean, tagged: true, candidates: [{bpm: c[0], score: 1}]}
  }
  const tops = all.filter((x, i) => x[1] > .55 * best.score && x[1] >= (all[i - 1]?.[1] ?? 0) && x[1] >= (all[i + 1]?.[1] ?? 0)).sort((a, b) => b[1] - a[1])
  const picked = []
  for (const x of tops) if (picked.length < 4 && !picked.some(y => abs(y[0] - x[0]) < 2)) picked.push(x)
  return {clarity: best.score / mean, tagged: false,
    candidates: picked.length ? picked.map(x => ({bpm: x[0], score: x[1] / best.score})) : [{bpm: best.bpm, score: 1}]}
}

// Coefficiente di Fourier degli attacchi alla frequenza del battito: dice quanto quel BPM regge dall'inizio
// alla fine del brano, con precisione di centesimi.
function fourier(on, fps, bpm, harmonic) {
  const w = 2 * Math.PI * harmonic * bpm / 60 / fps, c = Math.cos(w), s = Math.sin(w)
  let re = 0, im = 0, a = 1, b = 0
  for (let i = 0; i < on.length; i++) {
    re += on[i] * a; im -= on[i] * b
    const t = a * c - b * s; b = a * s + b * c; a = t
    if ((i & 4095) === 0) { const k = 1 / hypot(a, b); a *= k; b *= k }
  }
  return hypot(re, im)
}
async function refine(on, fps, start, pause) {
  const force = async b => { await pause(); return fourier(on, fps, b, 1) + .7 * fourier(on, fps, b, 2) + .5 * fourier(on, fps, b, 4) }
  let best = start, top = -1
  for (const [width, step] of [[.012, .0008], [.0012, .0001]]) {
    const c = best; top = -1
    for (let r = -width; r <= width + 1e-9; r += step) { const b = c * (1 + r), f = await force(b); if (f > top) { top = f; best = b } }
  }
  // I brani prodotti al computer hanno quasi sempre un BPM intero (o mezzo): se regge uguale, è quello
  for (const whole of [round(best), round(best * 2) / 2]) if (abs(whole - best) < .06 && await force(whole) > .985 * top) return whole
  return round(best * 100) / 100
}

// Dove cade il battito: gli attacchi piegati sulla durata di un battito
function phase(lowOn, on, fps, bpm) {
  const p = fps * 60 / bpm, B = 64, h = new Float32Array(B)
  for (const [o, weight] of [[lowOn, 1], [on, .5]]) {
    let t = 0; const q = new Float32Array(B)
    for (let i = 0; i < o.length; i++) { q[floor((i % p) / p * B) % B] += o[i]; t += o[i] }
    for (let i = 0; i < B; i++) h[i] += weight * q[i] / (t || 1)
  }
  let best = 0, top = -1
  for (let i = 0; i < B; i++) { const v = h[(i + B - 1) % B] * .6 + h[i] + h[(i + 1) % B] * .6; if (v > top) { top = v; best = i } }
  return (best + .5) / B * p / fps
}

// Attacco preciso: dentro ±45 ms dal battito previsto, l'istante in cui l'energia dei bassi nei 12 ms dopo supera di
// più quella dei 12 ms prima (12 ms sono più di mezzo ciclo di una cassa: il rapporto non balla con l'onda).
const FILTER_DELAY = .0026 // ritardo del filtro dei bassi alle frequenze della cassa
function offsets(slow, rate, bpm, first) {
  const p = 60 / bpm, R = round(.045 * rate), W = round(.012 * rate), n = slow.length, ac = new Float64Array(n + 1), found = []
  for (let i = 0; i < n; i++) ac[i + 1] = ac[i] + slow[i] * slow[i]
  for (let t = first; t < n / rate - .1; t += p) {
    const c = round((t + FILTER_DELAY) * rate)
    if (c < R + W || c + R + W >= n) continue
    const energy = ac[c + R + W] - ac[c - R], eps = energy * .002 + 1e-12
    let top = 0, at = c
    for (let i = c - R; i <= c + R; i++) { const v = (ac[i + W] - ac[i] + eps) / (ac[i] - ac[i - W] + eps); if (v > top) { top = v; at = i } }
    found.push([t, at / rate - FILTER_DELAY - t, top, energy])
  }
  const strong = quantile(found.map(x => x[3]), .7) * .15
  return found.filter(x => x[3] > strong && x[2] > 3)
}

async function beatGrid({low, slow, fps, slowRate}, on, lowOn, dur, hint, pause) {
  const t = await tempo(on, fps, hint, pause)
  let bpm = 0, first = 0, off = [], top = -1
  for (const c of t.candidates) {
    const b = await refine(on, fps, c.bpm, pause), f = phase(lowOn, on, fps, b), o = offsets(slow, slowRate, b, f), mid = median(o.map(x => x[1]))
    const v = c.score * (.4 + (o.length > 8 ? o.filter(x => abs(x[1] - mid) < .012).length / o.length : 0))
    if (v > top) { top = v; bpm = b; first = f; off = o }
  }
  // Due giri: il primo toglie l'errore grosso della fase, il secondo rifinisce
  for (let g = 0; g < 2 && off.length > 8; g++) { first += median(off.map(x => x[1])); off = offsets(slow, slowRate, bpm, first) }
  const p = 60 / bpm
  first = ((first % p) + p) % p
  if (first - p > -.06) first -= p
  // Sicura: battito chiaro, attacchi sulla griglia, nessuna deriva fra inizio e fine
  const third = dur / 3, part = (a, z) => median(off.filter(x => x[0] >= a && x[0] < z).map(x => x[1]))
  const drift = off.length > 24 ? abs(part(2 * third, dur) - part(0, third)) : null
  const held = off.length ? off.filter(x => abs(x[1]) < .02).length / off.length : 0
  const sure = (t.tagged || t.clarity > 2.2) && off.length > floor((dur - first) / p) * .12 && held > .6 && (drift === null || drift < .02)
  return {bpm, first, sure, clear: t.tagged || t.clarity > 2.2, period: p}
}

// Energia media di ogni banda in ogni sedicesimo
function columns(band, fps, first, step, count) {
  const F = band.length, ac = new Float64Array(F + 1), v = new Float32Array(count)
  for (let i = 0; i < F; i++) ac[i + 1] = ac[i] + band[i]
  for (let c = 0; c < count; c++) {
    const a = min(F, max(0, round((first + c * step) * fps))), z = min(F, max(a + 1, round((first + (c + 1) * step) * fps)))
    v[c] = sqrt(max(0, ac[z] - ac[a]) / (z - a))
  }
  return v
}

// Quale battito è l'uno: i cambi grossi cadono lì. Conta soprattutto dove qualcosa entra: la musica entra
// sull'uno, mentre esce spesso un battito prima (il fill)
function downbeat(beats, N) {
  const up = new Float32Array(N), down = new Float32Array(N), votes = [0, 0, 0, 0]
  for (let i = 4; i < N - 4; i++) for (const v of beats) {
    let d = 0
    for (let j = 0; j < 4; j++) d += v[i + j] - v[i - 1 - j]
    if (d > 0) up[i] += d / 4; else down[i] -= d / 4
  }
  for (let i = 4; i < N - 8; i++) {
    if (up[i] >= up[i - 1] && up[i] > up[i + 1]) votes[i % 4] += up[i] ** 2
    if (down[i] >= down[i - 1] && down[i] > down[i + 1]) { votes[i % 4] += .25 * down[i] ** 2; votes[(i + 1) % 4] += .25 * down[i] ** 2 }
  }
  // I file per DJ partono sull'uno: il primo battito che si sente ha un voto in più
  let k = 0
  while (k < N - 1 && beats[0][k] + beats[1][k] + beats[2][k] < .15) k++
  votes[k % 4] += .3 * votes.reduce((a, z) => a + z, 0)
  return votes.indexOf(max(...votes))
}

const mean = (v, a, z) => { a = max(0, a); z = min(v.length, z); let s = 0; for (let i = a; i < z; i++) s += v[i]; return z > a ? s / (z - a) : 0 }

// Il drop è dove i bassi entrano (o tornano) pieni dopo essere stati fuori, e restano almeno 8 battute
function findDrops(col, beats, beat1, grid, lowOn, fps, N) {
  const M = floor((N - beat1) / 4), F = lowOn.length, {first, period} = grid
  const [low, mid, high] = beats.map(v => Float32Array.from({length: M}, (_, i) => (v[beat1 + i * 4] + v[beat1 + i * 4 + 1] + v[beat1 + i * 4 + 2] + v[beat1 + i * 4 + 3]) / 4))
  // Senza bassi veri non c'è drop: un'acapella sotto i 160 Hz ha solo rumore
  if (!(quantile(col.low, .9) > .4 * quantile(Float32Array.from(col.mid, (v, i) => hypot(v, col.high[i], col.low[i])), .9))) return []
  const active = [...low].filter(v => v > .35 * quantile(low, .9)), typical = mean(active, 0, active.length) || 1
  const loud = Float32Array.from(low, (v, i) => v + .6 * mid[i] + .5 * high[i]), full = quantile(loud, .8)
  // Quanto batte la cassa in ogni battuta: un tappeto di basso che entra da solo non è un drop
  const kicks = new Float32Array(M)
  for (let i = 0; i < M; i++) {
    let c = 0
    for (let j = 0; j < 8; j++) {
      const t = first + (beat1 + i * 4 + j / 2) * period, a = max(0, round((t - .05) * fps)), z = min(F, round((t + .07) * fps))
      let m = 0
      for (let k = a; k < z; k++) m = max(m, lowOn[k])
      c += m
    }
    kicks[i] = c / 8
  }
  const hits = [...kicks].filter(v => v > .35 * quantile(kicks, .9)), usual = hits.reduce((a, v) => a + v, 0) / (hits.length || 1)
  const drops = []
  for (let i = 2; i < M - 4; i++) {
    const after = mean(low, i, i + 8), before = mean(low, i - 4, i), volume = mean(loud, i, i + 8)
    if (after < .8 * typical || before > .45 * after || low[i] < .5 * after || low[i - 1] > .65 * after || volume < .78 * full || mean(kicks, i, i + 8) < .6 * usual) continue
    const score = (after - before) / typical + max(0, volume - mean(loud, i - 4, i)) / full, last = drops[drops.length - 1]
    if (last && i - last.bar < 6) { if (score > last.score) drops[drops.length - 1] = {bar: i, score} } else drops.push({bar: i, score})
  }
  // Accanto a un drop forte, quelli deboli meno della metà sono solo rientri
  const strongest = max(0, ...drops.map(d => d.score))
  return drops.filter(d => d.score >= .5 * strongest)
}

// ---- Formato ----
// Tre bande in fila (bassi, medi, acuti), mezzo byte a colonna. Ognuna è scalata sul proprio massimo (97°
// percentile), così si leggono tutte.
const top97 = a => { const s = [...a].sort((x, y) => x - y); return s[min(s.length - 1, floor(s.length * .97))] || 1e-9 }
const nibbles = v => { const u = new Uint8Array(Math.ceil(v.length / 2)); v.forEach((x, i) => { u[i >> 1] |= i & 1 ? x << 4 : x }); return u }
function base64(parts) {
  let s = ""
  for (const u of parts) for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192))
  return btoa(s)
}
const fine = v => { const r = top97(v); return Array.from(v, x => min(15, round(x / r * 15))) }
function perBar(v, lead) {
  const r = top97(v), out = [], level = (a, n) => { let s = 0; for (let j = 0; j < n; j++) s += v[a + j]; return min(15, round(s / n / r * 1.25 * 15)) }
  if (lead >= 8) out.push(level(0, lead))
  for (let i = 0; i < floor((v.length - lead) / 16); i++) out.push(level(lead + i * 16, 16))
  return out
}
const to = (x, digits) => +x.toFixed(digits)

export async function shapeOf(channels, sr, {bpm: hint = 0, pause = breather()} = {}) {
  const dur = channels[0].length / sr
  if (dur < 20) return null
  const b = await bands(channels, sr, pause), {low, mid, high, fps} = b, F = low.length, attacks = []
  for (const band of [low, mid, high]) { attacks.push(onsets(band, quantile(band, .95))); await pause() }
  const [oLow, oMid, oHigh] = attacks, sum = new Float32Array(F)
  for (let i = 0; i < F; i++) sum[i] = oLow[i] + .6 * oMid[i] + .4 * oHigh[i]
  const r = round(fps * .4), on = aboveMean(sum, r), lowOn = aboveMean(oLow, r)
  await pause()
  const grid = await beatGrid(b, on, lowOn, dur, hint, pause)

  const step = grid.period / 4, n = floor((dur - grid.first) / step)
  const col = {low: columns(low, fps, grid.first, step, n), mid: columns(mid, fps, grid.first, step, n), high: columns(high, fps, grid.first, step, n)}
  await pause()
  const three = [col.low, col.mid, col.high], N = floor(n / 4)
  const beats = three.map(v => { const ref = quantile(v, .9) || 1; return Float32Array.from({length: N}, (_, i) => min(1.2, (v[i * 4] + v[i * 4 + 1] + v[i * 4 + 2] + v[i * 4 + 3]) / 4 / ref)) })
  const beat1 = downbeat(beats, N), one = grid.first + beat1 * grid.period
  await pause()
  const drops = findDrops(col, beats, beat1, grid, lowOn, fps, N)
  await pause()
  const strongest = drops.reduce((a, d, i) => (a < 0 || d.score > drops[a].score ? i : a), -1)
  const bars = three.map(v => perBar(v, beat1 * 4))
  return {
    bpm: grid.bpm, first: to(grid.first, 4), beat1, sure: grid.sure, dur: to(dur, 2),
    drops: drops.map(d => [d.bar, to(one + d.bar * 4 * grid.period, 3)]), main: strongest < 0 ? null : strongest,
    bars: base64(bars.map(nibbles)), m: bars[0].length, wave: base64(three.map(v => nibbles(fine(v)))), n, clear: grid.clear,
  }
}
