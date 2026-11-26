/**
 * The violet "workout in progress — Resume" strip. Shown on Home and Workouts
 * whenever `active` is non-null (reference lines 377 and 385).
 *
 * Navigation is the shell's job, so resuming is a callback rather than a store
 * action — `contract.ts` has no concept of the current view.
 */

import type { WorkoutLetter } from '../../types'
import './Banner.css'

export function InProgressBanner({
  letter,
  onResume,
}: {
  letter: WorkoutLetter
  onResume?: () => void
}) {
  return (
    <div className="banner">
      <span>
        <b>Workout {letter}</b> in progress
      </span>
      <button type="button" onClick={onResume}>
        Resume
      </button>
    </div>
  )
}
