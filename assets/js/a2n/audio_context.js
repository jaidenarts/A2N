// Il motore audio della prova del passaggio, condiviso fra un'apertura e l'altra.
// Su iPhone va creato e avviato dentro il tocco: se nasce qualche secondo dopo (modulo ancora in arrivo
// su rete lenta) Safari lo lascia sospeso e la prova resta muta. Per questo sta nel pacchetto principale.
export function audioContext() {
  // Web Audio su iOS è "ambient" e il tasto silenzioso lo zittisce, l'<audio> del lettore no:
  // "playback" fa suonare la prova come il lettore (Safari 17 e successivi; altrove non c'è).
  try { if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback" } catch (_) {}
  const C = window.AudioContext || window.webkitAudioContext
  if (!window.__a2nCtx || window.__a2nCtx.state === "closed") window.__a2nCtx = new C()
  if (window.__a2nCtx.state !== "running") window.__a2nCtx.resume?.().catch(() => {})
  return window.__a2nCtx
}
