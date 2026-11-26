/**
 * Workouts. Port of `vWorkouts` (reference 381–388): what's next in full, then
 * the other three as smaller cards you can jump straight into.
 *
 * `program.last` drives which card is "next" (via `nextLetter`), which is why
 * the Program screen's "last workout completed" control changes this screen
 * too.
 */

import type { WorkoutLetter } from '../../types'
import { useStore } from '../../state/store'
import { useDisplay } from '../display'
import { nextLetter } from '../../engine/schemes'
import { dLabel } from '../../engine/format'
import { InProgressBanner } from '../components/Banner'
import { PlanList } from '../components/PlanList'
import { ScreenHeader } from '../components/ScreenHeader'
import { StartButton } from '../components/StartButton'
import { useArmedAction } from '../components/useArmedAction'
import './Workouts.css'

const DEFAULT_ORDER: WorkoutLetter[] = ['A', 'B', 'C', 'D']

export interface WorkoutsProps {
  /** Shell navigation — the store has no concept of the current view. */
  onResume?: () => void
  onStarted?: (letter: WorkoutLetter) => void
}

export function Workouts({ onResume, onStarted }: WorkoutsProps) {
  const { program, active, actions } = useStore()
  const display = useDisplay()
  // One armed token for the whole screen (NOTES §6): arming any card's Start
  // disarms the other three, and tapping anything else disarms them all.
  const armed = useArmedAction()

  const upcoming = nextLetter(program)
  const order = program.order.length > 0 ? program.order : DEFAULT_ORDER
  const others = order.filter((letter) => letter !== upcoming)

  const start = (letter: WorkoutLetter) => {
    armed.clear()
    actions.startWorkout(letter)
    onStarted?.(letter)
  }

  const lastLine =
    program.last === null || program.lastDate === null
      ? 'No workouts yet'
      : `Last: Workout ${program.last} · ${dLabel(program.lastDate)}`

  return (
    <div {...armed.rootProps}>
      <ScreenHeader eyebrow={lastLine} title={`Next up: Workout ${upcoming}`} />

      {active !== null && (
        <InProgressBanner letter={active.letter} onResume={onResume} />
      )}

      <section className="card next">
        <div className="mut">
          Weights in {display.label} · stage shown beside each
        </div>
        <PlanList exercises={program.workouts[upcoming] ?? []} />
        <StartButton
          className="pri big"
          letter={upcoming}
          label={
            active === null
              ? `Start Workout ${upcoming}`
              : `Start Workout ${upcoming} (replaces current)`
          }
          confirm={active !== null}
          armed={armed}
          onStart={start}
        />
      </section>

      <h2>Other workouts</h2>
      <div className="grid2">
        {others.map((letter) => (
          <section className="card mini" key={letter}>
            <div className="mini-head">
              <h3>Workout {letter}</h3>
              <StartButton
                letter={letter}
                label="Start"
                confirm={active !== null}
                armed={armed}
                onStart={start}
              />
            </div>
            <PlanList exercises={program.workouts[letter] ?? []} />
          </section>
        ))}
      </div>
    </div>
  )
}
