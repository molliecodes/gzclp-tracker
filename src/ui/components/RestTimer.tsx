import { useEffect, useRef, useState } from 'react'
import type { RestTimer as RestTimerState } from '../../types'
import { mmss } from '../../engine/format'
import { blip, restOverAlert } from '../audio'
import './RestTimer.css'

/**
 * The rest countdown, pinned to the bottom of the screen above the nav.
 * Reference: the `#rest` markup (line 162), the `tick` branches (286–287) and
 * the `rest-` / `rest+` / `restx` handlers (519–521).
 *
 * Like `ElapsedClock` this is a **deliberately isolated leaf** (NOTES §6, B3):
 * it owns a private 250ms interval and re-renders only itself. It never writes
 * to the store on a tick — if it did, the exercise list would rebuild four
 * times a second and typing in a set row would fall apart.
 *
 * Two consequences of that rule, both intentional:
 *
 * - `RestTimer.chimed` and `.lastTickSecond` in the stored state are **not**
 *   written from here; the contract has no action for them, and writing them
 *   per tick is exactly the re-render we are avoiding. They live in refs. A
 *   remount (navigating away and back mid-rest) can therefore re-chime, which
 *   is the same thing the reference does after a reload.
 * - The 20-second auto-dismiss (reference line 287 clears `A.rest`) is a pure
 *   function of `endsAt` and the clock here, not a store write. The stored
 *   `rest` lingers until the next `toggleSet`/`skipRest`, and because the
 *   dismissal is derived, a remount hides it again immediately.
 *
 * All timing is read from the absolute `endsAt` timestamp, never from a
 * decrementing counter, so the countdown is still right after the phone sleeps
 * through half of it.
 */

const TICK_MS = 250

/** How long "Go! Next set" stays up after zero (reference: `rem < -20000`). */
const DISMISS_AFTER_MS = 20_000

export interface RestTimerProps {
  rest: RestTimerState
  soundEnabled: boolean
  /** −15 / +15. Calls `adjustRest`. */
  onAdjust: (deltaSeconds: number) => void
  onSkip: () => void
  onToggleSound: () => void
}

export function RestTimer({
  rest,
  soundEnabled,
  onAdjust,
  onSkip,
  onToggleSound,
}: RestTimerProps) {
  const { endsAt, totalMs } = rest
  const [now, setNow] = useState(() => Date.now())

  const chimed = useRef(false)
  const lastTickSecond = useRef<number | null>(null)
  const previous = useRef<{ endsAt: number; totalMs: number } | null>(null)

  // `+15` clears the chimed/tick flags, `−15` does not (reference 519–520).
  // Both only change `endsAt`/`totalMs`, so the distinction is recovered here:
  // a longer total or a later deadline is a fresh stretch of rest and may
  // chime again; pulling the deadline *earlier* must not re-arm a chime that
  // already sounded.
  useEffect(() => {
    const prev = previous.current
    // Deliberately `>` and not `!==` on the total: if `adjustRest(-15)` is
    // ever made symmetric and shrinks `totalMs` too, a shorter total must
    // still not re-arm a chime that already sounded.
    if (prev === null || totalMs > prev.totalMs || endsAt > prev.endsAt) {
      chimed.current = false
      lastTickSecond.current = null
    }
    previous.current = { endsAt, totalMs }
  }, [endsAt, totalMs])

  useEffect(() => {
    const run = () => {
      const t = Date.now()
      setNow(t)
      const remaining = endsAt - t
      if (remaining > 0) {
        const second = Math.ceil(remaining / 1000)
        // Deduped per second, and silent while the tab is hidden — otherwise a
        // backgrounded tab blips three times in a row on return (ref. 286).
        if (second <= 3 && lastTickSecond.current !== second && !document.hidden) {
          lastTickSecond.current = second
          blip(soundEnabled)
        }
      } else if (!chimed.current) {
        chimed.current = true
        restOverAlert(soundEnabled)
      }
    }
    // Run once immediately so an adjustment shows up on the same frame as the
    // tap, matching the reference's `tick()` call inside each handler.
    run()
    const id = setInterval(run, TICK_MS)
    return () => clearInterval(id)
  }, [endsAt, soundEnabled])

  const remaining = endsAt - now
  if (remaining < -DISMISS_AFTER_MS) return null

  const over = remaining <= 0
  const pct = totalMs > 0 ? Math.max(0, Math.min(100, (remaining / totalMs) * 100)) : 0

  return (
    <div className={over ? 'rest on over' : 'rest on'}>
      <div className="in">
        <div className="clock" role="timer" aria-label="Rest remaining">
          {over ? '0:00' : mmss(remaining)}
        </div>
        <div>
          <div className="restlbl">{over ? 'Go! Next set' : 'Rest'}</div>
          <div className="bar">
            <i style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="restbtns">
          <button type="button" aria-label="Rest 15 seconds less" onClick={() => onAdjust(-15)}>
            −15
          </button>
          <button type="button" aria-label="Rest 15 seconds more" onClick={() => onAdjust(15)}>
            +15
          </button>
          <button
            type="button"
            aria-label="Toggle timer sound"
            aria-pressed={soundEnabled}
            className={soundEnabled ? '' : 'muted'}
            onClick={onToggleSound}
          >
            ♪
          </button>
          <button type="button" onClick={onSkip}>
            Skip
          </button>
        </div>
      </div>
    </div>
  )
}
