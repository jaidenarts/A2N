// Offline WSOLA. Keep this function self-contained so a worker can run it on transferred PCM.
export function stretchChannels(channels, sampleRate, rate) {
  const length = channels[0]?.length
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(sampleRate) || sampleRate <= 0 ||
      length == null || channels.some(ch => ch.length !== length)) throw new RangeError("Invalid audio format")
  const size = Math.round(length / rate)
  if (size === length) return channels.map(ch => new Float32Array(ch))
  const result = channels.map(() => new Float32Array(size))
  if (!size) return result
  const left = channels[0], right = channels[1] || left
  const hop = Math.max(8, Math.round(sampleRate * .032))
  const search = Math.max(1, Math.round(sampleRate * .014))
  const coarse = Math.max(1, Math.round(sampleRate / 9000))
  const stride = Math.max(1, Math.round(sampleRate / 5500))
  let residual = 0

  // Sum per-channel similarities instead of mixing down first. Opposite-polarity
  // channels can cancel completely in mono, and independent offsets damage stereo.
  function align(at, width, reference, wanted, low, high) {
    wanted = Math.min(high, Math.max(low, wanted))
    low = Math.max(low, wanted - search)
    high = Math.min(high, wanted + search)
    let best = Math.min(high, Math.max(low, wanted))
    for (let pass = 0; pass < 2; pass++) {
      const step = pass ? 1 : coarse
      const by = pass ? Math.max(1, stride >> 2) : stride
      const first = pass ? Math.max(low, best - coarse) : low
      const last = pass ? Math.min(high, best + coarse) : high
      let energy = 0
      for (let j = at + reference; j < at + width + reference; j += by) {
        energy += left[j] * left[j] + right[j] * right[j]
      }
      if (energy < 1e-12) return best
      let score = -Infinity
      for (let d = first; d <= last; d += step) {
        let dot = 0, power = 0
        for (let j = at; j < at + width; j += by) {
          const l = left[j + d], r = right[j + d]
          dot += left[j + reference] * l + right[j + reference] * r
          power += l * l + r * r
        }
        const distance = (d - wanted) / search
        const match = dot / Math.sqrt(energy * power + 1e-20) - .32 * distance * distance
        if (match > score) { score = match; best = d }
      }
    }
    // Carry sub-sample error into the next choice instead of rounding every cycle
    // in the same direction. Integer PCM reads keep the original high frequencies.
    if (best <= low || best >= high) { residual = 0; return best }
    let before = 0, center = 0, after = 0
    for (let j = at; j < at + width; j++) {
      const l = left[j + reference], r = right[j + reference]
      before += (l - left[j + best - 1]) ** 2 + (r - right[j + best - 1]) ** 2
      center += (l - left[j + best]) ** 2 + (r - right[j + best]) ** 2
      after += (l - left[j + best + 1]) ** 2 + (r - right[j + best + 1]) ** 2
    }
    const curvature = before - 2 * center + after
    if (curvature > 0 && Math.abs(before - after) < 2 * curvature) {
      residual += .5 * (before - after) / curvature
      const sample = Math.round(residual)
      residual -= sample
      best += sample
    }
    return best
  }

  // Consecutive anchors tie each attack to the source clock. Crossfade between
  // them, keeping the attack itself at unity and out of neighboring search windows.
  let x = 0, y = 0
  function span(end, until) {
    const input = end - x, output = until - y
    if (output <= 0) return
    if (input < 8 || output < 8) {
      for (let c = 0; c < channels.length; c++) {
        for (let j = 0; j < output; j++) result[c][y + j] = channels[c][x + Math.floor(j * input / output)]
      }
      x = end; y = until
      return
    }
    residual = 0
    const grains = Math.max(1, Math.round(output / hop), Math.ceil(1.6 * output / (input - 1)))
    const step = output / grains
    const half = Math.max(1, Math.floor(Math.min(step / 4, sampleRate * .012, (input - step * .5) * .8)))
    const width = 2 * half
    const guard = Math.max(0, Math.min(Math.floor(sampleRate * .004), Math.floor((input - step - width - 1) / 3)))
    let cursor = y, prior = x - y
    for (let i = 1; i <= grains; i++) {
      const start = y + Math.round((i - .5) * step) - half
      const nextEnd = y + Math.round((i + .5) * step) + half
      const target = x - y + Math.round((input - output) * i / grains)
      const offset = i === grains ? end - until :
        align(start, width, prior, target, x + guard - start, end - guard - nextEnd)
      for (let c = 0; c < channels.length; c++) {
        result[c].set(channels[c].subarray(cursor + prior, start + prior), cursor)
      }
      for (let j = start; j < start + width; j++) {
        const blend = .5 - .5 * Math.cos(Math.PI * (j - start) / width)
        for (let c = 0; c < channels.length; c++) {
          const ch = channels[c]
          result[c][j] = ch[j + prior] * (1 - blend) + ch[j + offset] * blend
        }
      }
      cursor = start + width
      prior = offset
    }
    for (let c = 0; c < channels.length; c++) {
      result[c].set(channels[c].subarray(cursor + prior, end), cursor)
    }
    x = end; y = until
  }

  // Track short-term energy and its high-frequency component separately so a
  // snare over a sustained bass note can still lock the timeline to the beat.
  const block = Math.max(1, Math.round(sampleRate * .002))
  const gap = Math.round(sampleRate * .05)
  let avg = 0, treble = 0, lastAttack = -gap
  for (let i = 0; i + block <= length; i += block) {
    let energy = 0, flux = 0, peak = 0, attack = i
    for (let j = i; j < i + block; j++) {
      const v = left[j] * left[j] + right[j] * right[j]
      const dl = left[j] - left[j ? j - 1 : 0], dr = right[j] - right[j ? j - 1 : 0]
      energy += v
      flux += dl * dl + dr * dr
      if (v > peak) { peak = v; attack = j }
    }
    if (!i) { avg = energy; treble = flux }
    const onset = i ? energy > 5 * avg || flux > 8 * treble : peak * block > 6 * energy
    if (attack - lastAttack >= gap && peak > 1e-8 && onset) {
      lastAttack = attack
      const at = Math.round(attack / rate)
      if (at > y && at < size) span(attack, at)
    }
    avg += .1 * (energy - avg)
    treble += .1 * (flux - treble)
  }
  span(length, size)
  return result
}
