import type { ActiveSet, LoggedSet } from '../../types'
import { formatNumber } from '../../engine/units'
import { useDisplay } from '../display'
import './SetRow.css'

/**
 * One set: number, what you did last time, weight, reps, check.
 * Reference: the `.srow` markup inside `vWorkout` (line 396).
 *
 * **The two inputs are uncontrolled** (NOTES §6). A controlled input re-reads
 * its value from the store on every parent render; at four renders a second
 * that drops keystrokes and steals focus on iOS. `defaultValue` plus a key
 * derived from the set means React only ever seeds the field, and the user's
 * text stays in the DOM where they typed it. Each change is still flushed to
 * the store through `editSet`, so a reload mid-workout loses nothing.
 *
 * The key includes `done` because `toggleSet` fills a blank weight/reps from
 * the prescription (reference line 516) — that store-side write has to become
 * visible, and re-keying on check is how. It is a button tap, never a tick, so
 * focus is never in the field at the time.
 */

export interface SetRowProps {
  set: ActiveSet
  /** Zero-based position within the exercise. */
  index: number
  /** Same-position set from the last time this workout letter was done. */
  previous: LoggedSet | undefined
  onToggle: () => void
  onEdit: (field: 'weight' | 'reps', value: string) => void
}

export function SetRow({ set, index, previous, onToggle, onEdit }: SetRowProps) {
  const d = useDisplay()
  const number = index + 1
  const fieldKey = `${set.id}:${set.done ? 'done' : 'open'}`

  return (
    <div className={set.done ? 'srow done' : 'srow'}>
      {/* Added sets show a bullet, not a number — they are not part of the
          prescription and don't count toward hit/miss. */}
      <span className={set.isAmrap ? 'sn am' : 'sn'}>{set.isPrescribed ? number : '•'}</span>
      <span className="prev">
        {previous === undefined
          ? '—'
          : `${formatNumber(d.convert(previous.weight))}×${previous.reps}`}
      </span>
      <input
        key={`w:${fieldKey}`}
        className="n"
        inputMode="decimal"
        aria-label={`Weight set ${number}`}
        defaultValue={set.weight}
        onChange={(e) => onEdit('weight', e.target.value)}
      />
      <input
        key={`r:${fieldKey}`}
        className="n"
        inputMode="numeric"
        aria-label={`Reps set ${number}`}
        defaultValue={set.reps}
        placeholder={`${set.targetReps}${set.isAmrap ? '+' : ''}`}
        onChange={(e) => onEdit('reps', e.target.value)}
      />
      <button
        type="button"
        className="chk"
        aria-label={`Complete set ${number}`}
        aria-pressed={set.done}
        onClick={onToggle}
      >
        ✓
      </button>
    </div>
  )
}
