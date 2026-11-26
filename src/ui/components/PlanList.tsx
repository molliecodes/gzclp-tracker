/**
 * The dashed list of lifts inside a workout card: tier pill, name, next weight
 * and stage label. Reference: `planList` (292) and the `.plan` CSS (69–72).
 *
 * Weights render through `useDisplay()`, so a program stored in one unit shows
 * in whatever unit the user reads in (NOTES §4).
 */

import type { ProgramExercise } from '../../types'
import { stageLabel } from '../../engine/schemes'
import { useDisplay } from '../display'
import './PlanList.css'

export function PlanList({
  exercises,
  /**
   * Home's "Up next" card lists only the T1/T2 lifts and collapses the
   * accessories into a single "+ N accessories" line (reference 379); the
   * Workouts screen lists everything (reference 386).
   */
  mainOnly = false,
  /**
   * Coloured tier pills (reference `planList`) versus the plain translucent
   * pill Home's coral card uses (reference 379).
   */
  tierTags = true,
}: {
  exercises: readonly ProgramExercise[]
  mainOnly?: boolean
  tierTags?: boolean
}) {
  const display = useDisplay()
  const shown = mainOnly ? exercises.filter((e) => e.tier < 3) : exercises
  const accessories = exercises.length - shown.length

  return (
    <ul className="plan">
      {shown.map((e) => (
        <li key={e.id}>
          <span className={tierTags ? `tag t${e.tier}` : 'tag'}>T{e.tier}</span>
          <span>{e.name}</span>
          <span className="rx">
            {display.weight(e.weight)}
            <small>{stageLabel(e.tier, e.stage)}</small>
          </span>
        </li>
      ))}
      {accessories > 0 && (
        <li key="accessories">
          <span />
          <span className="mut">
            + {accessories} {accessories === 1 ? 'accessory' : 'accessories'}
          </span>
          <span />
        </li>
      )}
    </ul>
  )
}
