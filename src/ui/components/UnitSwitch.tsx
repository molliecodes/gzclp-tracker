/**
 * The unit picker, and the one confirm it needs.
 *
 * The reference is lb-only (NOTES §2), so this is new work. Two facts shape it
 * (NOTES §4, blocker B2):
 *
 * 1. **A unit switch never rewrites history.** Every session stores the unit
 *    it was recorded in and is converted at display time. There is nothing
 *    destructive here and the confirm must not imply there is.
 * 2. **The program's next weights do move.** They have to sit on a grid you
 *    can actually load in the unit you're lifting in, so switching re-grids
 *    them and rounds to the nearest plate.
 *
 * This was originally a three-way choice, with a "just show kilos" option that
 * left the program in pounds and converted only for display. That is gone:
 * holding two units at once meant the set-row inputs showed pounds under a
 * kilos header, "previous" values converted from the wrong unit, and the plate
 * hint listed plates that weren't on the bar. So it's confirm or cancel, and
 * `program.unit === settings.unit` is an invariant. See `switchUnit` in
 * `src/state/contract.ts`.
 */

import { useState } from 'react'
import type { Unit } from '../../types'
import { unitMeta } from '../../engine/units'

const UNIT_NAME: Record<Unit, string> = { lb: 'pounds', kg: 'kilos' }
const UNITS: readonly Unit[] = ['lb', 'kg']

export interface UnitSwitchProps {
  /** The unit in use — both the display unit and the program's. */
  unit: Unit
  onSwitch(unit: Unit, regridProgram: boolean): void
}

export function UnitSwitch({ unit, onSwitch }: UnitSwitchProps) {
  const [pending, setPending] = useState<Unit | null>(null)

  const targetName = pending === null ? '' : UNIT_NAME[pending]
  const grid = pending === null ? 0 : unitMeta(pending).roundingGrid

  return (
    <div className="unitsw">
      <label>Units</label>
      <div className="seg seg2">
        {UNITS.map((option) => (
          <button
            key={option}
            type="button"
            className={option === unit ? 'on' : ''}
            aria-pressed={option === unit}
            onClick={() => setPending(option === unit ? null : option)}
          >
            {option}
          </button>
        ))}
      </div>

      {pending !== null ? (
        <div className="confirm" role="group" aria-label={`Switch to ${targetName}`}>
          <b>Switch to {targetName}?</b>
          <p className="mut" style={{ margin: '2px 0 10px' }}>
            Your logged workouts are never rewritten — they keep the units you recorded them
            in and are converted when shown. Your program's next weights and increments move
            onto the {targetName} plate grid, rounded to the nearest {grid} {pending}.
          </p>
          <button
            type="button"
            className="big pri"
            onClick={() => {
              const target = pending
              setPending(null)
              onSwitch(target, true)
            }}
          >
            Switch to {targetName}
          </button>
          <button type="button" className="ghost" onClick={() => setPending(null)}>
            Cancel
          </button>
        </div>
      ) : null}
    </div>
  )
}
