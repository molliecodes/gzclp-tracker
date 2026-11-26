import { useRef, useState } from 'react'
import type { EvaluateResult, WorkoutLetter } from '../../types'
import { mmss } from '../../engine/format'
import { convertWeight, formatNumber } from '../../engine/units'
import { useStore } from '../../state/store'
import { useDisplay } from '../display'
import { Sheet } from './Sheet'
import './FinishSheet.css'

/**
 * The finish summary: what each exercise did to next session's prescription,
 * with every next weight editable before it is written.
 * Reference: `renderSheet` (468–473) and the `.res` CSS (131–133).
 *
 * `message` comes from the engine already formatted (`EvaluateResult.message`)
 * and is rendered verbatim — the one place a screen shows a weight it did not
 * put through `useDisplay()`, as contract.ts spells out.
 *
 * The inputs are uncontrolled for the same reason as the set rows: nothing
 * here should be able to bounce a half-typed number back into the field.
 */

export interface FinishSheetProps {
  letter: WorkoutLetter
  startedAt: number
  results: EvaluateResult[]
  onBack: () => void
  /** Keyed by exercise id, in the program's unit. */
  onSave: (weightOverrides: Record<string, number>) => void
}

function outcomeClass(outcome: EvaluateResult['outcome']): string {
  if (outcome === 'hit') return 'r hit'
  if (outcome === 'miss') return 'r miss'
  // `hold` and `untouched` are neither good news nor bad; they read as plain
  // muted text rather than claiming a verdict.
  return 'r'
}

export function FinishSheet({ letter, startedAt, results, onBack, onSave }: FinishSheetProps) {
  const d = useDisplay()
  const { program } = useStore()
  // Frozen at open, like the reference's one-shot `renderSheet`: a clock
  // ticking on a summary you are reading is just noise.
  const [elapsed] = useState(() => mmss(Date.now() - startedAt))
  const typed = useRef<Record<string, string>>({})

  const save = () => {
    const overrides: Record<string, number> = {}
    for (const r of results) {
      const raw = typed.current[r.exerciseId]
      const trimmed = raw === undefined ? '' : raw.trim()
      const parsed = trimmed === '' ? Number.NaN : Number(trimmed)
      // A cleared field must not write 0 into the program — that's the B5
      // class of bug (a weight of 0 next session) through a new door. Blank,
      // junk or negative falls back to what the engine decided.
      if (!Number.isFinite(parsed) || parsed < 0) {
        overrides[r.exerciseId] = r.nextWeight
        continue
      }
      // The one display -> storage conversion in the screens. `useDisplay()`
      // only converts *into* the display unit, and these numbers are going
      // back onto `ProgramExercise.weight`, which is in `Program.unit`. Unit
      // comes from state, not from an engine-threaded parameter, and this is
      // the single site that does it. A ratio-based inverse was rejected: it
      // breaks at a next weight of 0, which a freshly added exercise has.
      overrides[r.exerciseId] = convertWeight(parsed, d.unit, program.unit)
    }
    onSave(overrides)
  }

  return (
    <Sheet label="Workout summary" onClose={onBack}>
      <h2 className="fsh-title">
        Workout {letter} done · {elapsed}
      </h2>
      <p className="mut fsh-sub">
        Here&rsquo;s what changes next time. Adjust any weight before saving.
      </p>

      {results.map((r) => (
        <div className="res" key={r.exerciseId}>
          <span className={`tag t${r.tier}`}>T{r.tier}</span>
          <div>
            <b className="fsh-name">{r.name}</b>
            <div className={outcomeClass(r.outcome)}>{r.message}</div>
          </div>
          <div>
            <label htmlFor={`nw-${r.exerciseId}`}>Next {d.label}</label>
            <input
              id={`nw-${r.exerciseId}`}
              className="n"
              inputMode="decimal"
              aria-label={`Next weight for ${r.name}`}
              defaultValue={formatNumber(d.convert(r.nextWeight))}
              onChange={(e) => {
                typed.current[r.exerciseId] = e.target.value
              }}
            />
          </div>
        </div>
      ))}

      <div className="fsh-actions">
        <button type="button" onClick={onBack}>
          Back
        </button>
        <button type="button" className="pri" onClick={save}>
          Save workout
        </button>
      </div>
    </Sheet>
  )
}
