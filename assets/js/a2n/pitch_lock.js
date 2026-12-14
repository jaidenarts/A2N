export async function lockPitch(ctx, input, rate, signal) {
  if (signal?.aborted) throw signal.reason
  if (rate === 1) return input
  const worker = new Worker(document.body.dataset.stretchWorker || "/assets/js/stretch_worker.js")
  let abort
  try {
    // Transfer copies: the original deck can still be auditioned during preparation.
    const channels = Array.from({length: input.numberOfChannels}, (_, i) => input.getChannelData(i).slice())
    const result = await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal?.addEventListener("abort", abort, {once: true})
      worker.onmessage = event => resolve(event.data)
      worker.onmessageerror = worker.onerror = () => reject(new Error("Sync non disponibile"))
      worker.postMessage({channels, sampleRate: input.sampleRate, rate}, channels.map(channel => channel.buffer))
    })
    const buffer = ctx.createBuffer(result.length, result[0].length, input.sampleRate)
    result.forEach((channel, i) => buffer.getChannelData(i).set(channel))
    return buffer
  } finally {
    signal?.removeEventListener("abort", abort)
    worker.terminate()
  }
}
