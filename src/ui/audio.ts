/**
 * Timer sounds and haptics for workout mode.
 *
 * Ported from the reference's `arm` / `tone` / `blip` / `chime` / `beep`
 * (lines 272–276). Three things here are load-bearing and easy to lose in a
 * port:
 *
 * 1. **The AudioContext is a module-level singleton**, not per-component. A
 *    component-owned context would be built on every mount, and Safari caps
 *    how many a page may create.
 * 2. **It only ever plays if it was unlocked during a user gesture.** iOS
 *    starts a context `suspended`; `armAudio()` resumes it and plays one
 *    silent sample inside the tap handler. Without that, the rest timer is
 *    silent for the whole session and there is no second chance.
 * 3. **Returning to visible resumes it** (`resumeAudio()`, reference line 278).
 *    iOS suspends the context when the app is backgrounded, so after an app
 *    switch mid-workout the chime would never fire again.
 *
 * Everything is wrapped in try/catch and feature-guarded: this runs in jsdom
 * under test (no AudioContext at all) and on iOS (no `navigator.vibrate`), and
 * a throw from a sound effect must never break checking off a set.
 */

type AudioContextCtor = new () => AudioContext

/** `webkitAudioContext` is still the only constructor on older iOS Safari. */
function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    AudioContext?: AudioContextCtor
    webkitAudioContext?: AudioContextCtor
  }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

let ctx: AudioContext | null = null

function resume(c: AudioContext): void {
  if (c.state === 'running') return
  try {
    void c.resume().catch(() => undefined)
  } catch {
    /* a suspended context that refuses to resume is not worth a crash */
  }
}

/**
 * Unlock audio. **Must be called synchronously from a user gesture** — the
 * reference calls it from the set-check handler (line 516). Safe to call
 * repeatedly; the context is created once.
 */
export function armAudio(): void {
  try {
    if (ctx === null) {
      const Ctor = audioContextCtor()
      if (Ctor === null) return
      ctx = new Ctor()
    }
    resume(ctx)
    // One silent sample. Playing *something* inside the gesture is what
    // actually flips iOS out of its "no audio yet" state.
    const buffer = ctx.createBuffer(1, 1, 22050)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start(0)
  } catch {
    ctx = null
  }
}

/** Call on every return to visible (reference line 278). */
export function resumeAudio(): void {
  if (ctx !== null) resume(ctx)
}

/** True once audio has been unlocked by a gesture. Exposed for tests. */
export function isAudioArmed(): boolean {
  return ctx !== null
}

function tone(
  c: AudioContext,
  freq: number,
  at: number,
  dur: number,
  vol: number,
  type: OscillatorType = 'sine',
): void {
  const t = c.currentTime + at
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = type
  osc.frequency.value = freq
  // Exponential ramps from a near-zero floor: a linear ramp from 0 clicks.
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(gain).connect(c.destination)
  osc.start(t)
  osc.stop(t + dur + 0.05)
}

/** The 3-2-1 countdown tick. Deduping is the caller's job (see RestTimer). */
export function blip(soundEnabled: boolean): void {
  if (!soundEnabled || ctx === null) return
  try {
    resume(ctx)
    tone(ctx, 1046.5, 0, 0.09, 0.22, 'triangle')
  } catch {
    /* ignore */
  }
}

/** The rest-is-over arpeggio. */
export function chime(): void {
  if (ctx === null) return
  const c = ctx
  try {
    resume(c)
    const notes: Array<[number, number]> = [
      [1318.5, 0],
      [1760, 0.16],
      [2093, 0.32],
    ]
    for (const [freq, at] of notes) {
      tone(c, freq, at, 0.9, 0.5)
      // A quiet octave above adds sparkle without raising peak loudness.
      tone(c, freq * 2, at, 0.4, 0.12, 'triangle')
    }
  } catch {
    /* ignore */
  }
}

/**
 * Vibrate, where supported. Absent on iOS Safari entirely, and some Android
 * builds throw instead of returning false — hence the guard *and* the catch.
 */
export function vibrate(pattern: number[]): void {
  try {
    const nav = navigator as unknown as { vibrate?: (p: number[]) => boolean }
    if (typeof nav.vibrate === 'function') nav.vibrate(pattern)
  } catch {
    /* ignore */
  }
}

/**
 * End-of-rest alert: the chime when sound is on, plus haptics either way —
 * the phone is face-down in a gym bag and the buzz is the point (reference
 * `beep`, line 276).
 */
export function restOverAlert(soundEnabled: boolean): void {
  if (soundEnabled) chime()
  vibrate([300, 150, 300])
}

/** Test seam: drop the singleton so each test starts unarmed. */
export function resetAudioForTests(): void {
  ctx = null
}

/**
 * The "Test sound" preview: the 3-2-1 ticks and then the chime, so Settings
 * can demonstrate what the rest timer will do mid-workout.
 *
 * Scheduled in one call on the AudioContext's own clock rather than with
 * nested `setTimeout`s (the reference's `testsound`, line 510), so nothing is
 * left pending if the screen unmounts mid-preview and the spacing can't drift
 * with the main thread.
 *
 * Arms audio first and shares the one module singleton. That sharing is the
 * point: on iOS this tap is often the first gesture of the session, so it has
 * to be what unlocks the context the rest timer uses later. Two separate
 * contexts meant arming here left the workout timer silent, and vice versa.
 */
export function playTestSound(soundEnabled = true): void {
  armAudio()
  if (ctx === null) return
  const c = ctx
  try {
    resume(c)
    if (soundEnabled) {
      for (const at of [0, 1, 2]) tone(c, 1046.5, at, 0.09, 0.22, 'triangle')
    }
    const notes: Array<[number, number]> = [
      [1318.5, 3],
      [1760, 3.16],
      [2093, 3.32],
    ]
    for (const [freq, at] of notes) {
      tone(c, freq, at, 0.9, 0.5)
      tone(c, freq * 2, at, 0.4, 0.12, 'triangle')
    }
  } catch {
    /* ignore */
  }
}
