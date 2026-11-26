/**
 * The rest timer's sounds, playable on demand for the "Test sound" button.
 *
 * Ported from the reference's `arm`/`tone`/`blip`/`chime` (lines 272–275) and
 * the `testsound` handler (510): three ticks a second apart, then the chime.
 *
 * Two deliberate changes:
 *
 * - The whole sequence is scheduled in one call using the AudioContext's own
 *   clock (`at` offsets) instead of the reference's nested `setTimeout`s, so
 *   nothing is left pending if the screen unmounts mid-preview, and the
 *   spacing doesn't drift with the main thread.
 * - Every entry point is wrapped so a browser that blocks audio, or a jsdom
 *   test with no `AudioContext` at all, is a silent no-op rather than a
 *   thrown error.
 *
 * The AudioContext is a module singleton unlocked by the first user gesture
 * (NOTES §6, "wake lock and audio re-acquisition"). The rest timer in workout
 * mode needs exactly the same singleton; when that lands, this file is the
 * one to fold into it rather than keeping two contexts alive.
 */

let context: AudioContext | null = null

/** Returns a running AudioContext, or null if audio isn't available. */
function audio(): AudioContext | null {
  try {
    if (typeof AudioContext === 'undefined') return null
    if (context === null) context = new AudioContext()
    if (context.state === 'suspended') void context.resume()
    return context
  } catch {
    return null
  }
}

function tone(
  ctx: AudioContext,
  frequency: number,
  at: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine',
): void {
  const start = ctx.currentTime + at
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.value = frequency
  // Exponential ramps from a near-zero floor: a linear attack from exactly 0
  // clicks, and `exponentialRampToValueAtTime(0)` is invalid.
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.connect(gain).connect(ctx.destination)
  osc.start(start)
  osc.stop(start + duration + 0.05)
}

/** The 3-2-1 tick: one short, bright triangle blip. */
function blipAt(ctx: AudioContext, at: number): void {
  tone(ctx, 1046.5, at, 0.09, 0.22, 'triangle')
}

/** The end-of-rest chime: a rising three-note arpeggio, each note doubled. */
function chimeAt(ctx: AudioContext, at: number): void {
  for (const [frequency, offset] of [
    [1318.5, 0],
    [1760, 0.16],
    [2093, 0.32],
  ] as const) {
    tone(ctx, frequency, at + offset, 0.9, 0.5)
    tone(ctx, frequency * 2, at + offset, 0.4, 0.12, 'triangle')
  }
}

/**
 * Plays the full rest-timer sequence: ticks at 3, 2, 1 then the chime.
 * Safe to call anywhere — returns false if nothing could be played.
 */
export function playTestSound(): boolean {
  const ctx = audio()
  if (ctx === null) return false
  try {
    blipAt(ctx, 0)
    blipAt(ctx, 1)
    blipAt(ctx, 2)
    chimeAt(ctx, 3)
    return true
  } catch {
    return false
  }
}
