import { useEffect, useState } from 'react'
import { mmss } from '../../engine/format'

/**
 * The running workout duration in the sticky header.
 *
 * **This component exists to contain a re-render** (NOTES §6, B3). The
 * reference's `setInterval(tick, 250)` writes `#elapsed.textContent` and never
 * rebuilds the app; the only React equivalent that keeps that property is an
 * isolated leaf that owns its own interval and whose state nothing else reads.
 *
 * So: no store writes, no callbacks out, no children. Four re-renders a second
 * of one `<div>` of text. If the elapsed time lived in the store instead, every
 * tick would re-render the exercise list and typing in a set row would drop
 * keystrokes and lose focus on iOS.
 */

const TICK_MS = 250

export function ElapsedClock({
  startedAt,
  className,
}: {
  /** Full-precision epoch ms from `ActiveWorkout.startedAt`. */
  startedAt: number
  className?: string
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [])

  return (
    <div
      className={className === undefined ? 'elapsed' : `elapsed ${className}`}
      role="timer"
      aria-label="Elapsed time"
    >
      {mmss(now - startedAt)}
    </div>
  )
}
