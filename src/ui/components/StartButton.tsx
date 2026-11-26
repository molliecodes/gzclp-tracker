/**
 * A "Start Workout X" button with the reference's two-tap confirm for the case
 * where a workout is already running (`confirmReplace`, line 533).
 *
 * The armed token comes from the screen's `useArmedAction()` rather than local
 * state, which is what NOTES §6 ("shared armed state") asks for: arming the
 * Workouts screen's fourth card disarms the other three, and tapping anything
 * else on the screen disarms all of them (reference line 505).
 */

import type { WorkoutLetter } from '../../types'
import type { ArmedAction } from './useArmedAction'

/** Opaque per-letter token, namespaced so it can't collide with another arm. */
export function startToken(letter: WorkoutLetter): string {
  return `start:${letter}`
}

export function StartButton({
  letter,
  label,
  className,
  /** True when another workout is in progress, so starting needs confirming. */
  confirm,
  armed,
  onStart,
}: {
  letter: WorkoutLetter
  label: string
  className?: string
  confirm: boolean
  armed: ArmedAction
  onStart: (letter: WorkoutLetter) => void
}) {
  const token = startToken(letter)
  const isArmed = armed.isArmed(token)
  return (
    <button
      type="button"
      className={className}
      {...armed.armProps(token)}
      onClick={() => (confirm && !isArmed ? armed.arm(token) : onStart(letter))}
    >
      {isArmed ? 'Tap again — current workout will be lost' : label}
    </button>
  )
}
