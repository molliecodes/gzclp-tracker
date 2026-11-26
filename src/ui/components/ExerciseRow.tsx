/**
 * One editable exercise in the Program editor: name, tier, next weight,
 * stage, increment, rest — plus move up / move down / delete.
 *
 * Ported from the reference's `.pex` block (lines 438–442) and its CSS (149–
 * 152): an auto-fill grid of ~96px cells with the name and the move/delete
 * controls spanning the full width above them.
 *
 * Everything here is presentational. The row never reads the store and never
 * calls an engine function with a unit — it is handed the unit label, the
 * increment floor, and a ready-made plate hint by `Program.tsx`, which owns
 * the one `useDisplay()` call (contract.ts, "screens never pass a unit into
 * an engine call").
 */

import type { ProgramExercise, Stage, Tier } from '../../types'
import { stageLabel } from '../../engine/schemes'
import { NumberField } from './NumberField'

const TIERS: readonly Tier[] = [1, 2, 3]
const STAGES: readonly Stage[] = [0, 1, 2]

/** `Number()` yields a plain number; `Tier` is a union and `as`/`!` are out. */
function readTier(raw: string): Tier | null {
  const n = Number(raw)
  if (n === 1 || n === 2 || n === 3) return n
  return null
}

/** Same for `Stage`. Out-of-range values clamp per NOTES §5 divergence 6. */
function readStage(raw: string): Stage {
  const n = Number(raw)
  if (n >= 2) return 2
  if (n >= 1) return 1
  return 0
}

export interface ExerciseRowProps {
  exercise: ProgramExercise
  /** Position within the workout, for the "Exercise 2" label and the actions. */
  index: number
  count: number
  /** "lb" or "kg" — the unit the *program* stores, which is what's edited. */
  unitLabel: string
  /** Floor for the increment field, so it can never land on 0 (B5). */
  minIncrement: number
  /** Per-side plate hint for the next weight, or '' for a non-barbell lift. */
  plateHint: string
  /** True when this row's delete is one tap from firing. */
  armed: boolean
  /** Marks the delete button as an arming control (see `useArmedAction`). */
  armProps: { 'data-arm': string }
  onPatch(patch: Partial<ProgramExercise>): void
  onMove(direction: -1 | 1): void
  onDeleteTap(): void
}

export function ExerciseRow({
  exercise,
  index,
  count,
  unitLabel,
  minIncrement,
  plateHint,
  armed,
  armProps,
  onPatch,
  onMove,
  onDeleteTap,
}: ExerciseRowProps) {
  const position = `Exercise ${index + 1}`

  return (
    <div className="pex" role="group" aria-label={`${position}: ${exercise.name}`}>
      <div className="wide">
        <div className="pfield">
          <label htmlFor={`pname-${exercise.id}`}>{position}</label>
          <input
            id={`pname-${exercise.id}`}
            value={exercise.name}
            onChange={(event) => onPatch({ name: event.target.value })}
          />
        </div>
        <div className="ctl">
          <button
            type="button"
            aria-label={`Move ${exercise.name} up`}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={`Move ${exercise.name} down`}
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            ↓
          </button>
          <button
            type="button"
            className="danger"
            {...armProps}
            aria-label={armed ? `Confirm delete ${exercise.name}` : `Delete ${exercise.name}`}
            onClick={onDeleteTap}
          >
            {armed ? 'Sure?' : '✕'}
          </button>
        </div>
      </div>

      <div className="pfield">
        <label htmlFor={`ptier-${exercise.id}`}>Tier</label>
        <select
          id={`ptier-${exercise.id}`}
          value={exercise.tier}
          onChange={(event) => {
            const tier = readTier(event.target.value)
            // Stage resets with the tier (reference line 544): a T1 at 10×1+
            // becoming a T2 would otherwise sit on 3×6 with no history there.
            if (tier !== null) onPatch({ tier, stage: 0 })
          }}
        >
          {TIERS.map((tier) => (
            <option key={tier} value={tier}>
              T{tier}
            </option>
          ))}
        </select>
      </div>

      <NumberField
        label={`Next ${unitLabel}`}
        value={exercise.weight}
        min={0}
        fallback={0}
        hint={plateHint}
        onCommit={(weight) => onPatch({ weight })}
      />

      <div className="pfield">
        <label htmlFor={`pstage-${exercise.id}`}>Stage</label>
        {/* T3 has one rung on its ladder, so there is nothing to choose. */}
        <select
          id={`pstage-${exercise.id}`}
          value={exercise.tier === 3 ? 0 : exercise.stage}
          disabled={exercise.tier === 3}
          onChange={(event) => onPatch({ stage: readStage(event.target.value) })}
        >
          {(exercise.tier === 3 ? [0 as Stage] : STAGES).map((stage) => (
            <option key={stage} value={stage}>
              {stageLabel(exercise.tier, stage)}
            </option>
          ))}
        </select>
      </div>

      <NumberField
        label={`Add ${unitLabel}`}
        value={exercise.increment}
        min={minIncrement}
        fallback={minIncrement}
        onCommit={(increment) => onPatch({ increment })}
      />

      <NumberField
        label="Rest sec"
        value={exercise.restSeconds}
        min={0}
        max={3600}
        fallback={0}
        integer
        inputMode="numeric"
        onCommit={(restSeconds) => onPatch({ restSeconds })}
      />
    </div>
  )
}
