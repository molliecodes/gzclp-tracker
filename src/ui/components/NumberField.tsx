/**
 * A labelled numeric field that clamps on commit, not per keystroke.
 *
 * The reference writes `num(t.value)` on every `input` event (line 538), so
 * clearing the "Add lb" box stores `increment: 0` and progression silently
 * stops forever — NOTES §5 divergence 5 / blocker B5. But refusing an empty
 * field outright is worse: you cannot retype a number without first deleting
 * the old one, and a value bounced back into the box mid-keystroke fights the
 * user (NOTES §6).
 *
 * So the field keeps a local draft string while it is being edited and:
 *
 * - **on change** commits only values that are already in range, so a
 *   transiently empty or out-of-range field commits nothing at all;
 * - **on blur** parses the draft, clamps it into range (falling back to
 *   `fallback` when the draft is empty or unreadable), commits that, and
 *   drops the draft so the field re-renders from the store.
 *
 * `draft === null` means "not being edited", and the displayed text comes
 * from `value`. That is what makes an external change — a move, a unit
 * switch, an undo — show up in a field the user isn't typing in, with no
 * syncing effect.
 */

import { useId, useState } from 'react'
import { formatNumber } from '../../engine/units'

export interface NumberFieldProps {
  label: string
  value: number
  /** Inclusive floor. Also the gate for committing while typing. */
  min: number
  /** Inclusive ceiling, if the field has one. */
  max?: number
  /** Committed on blur when the draft is empty or unparseable. */
  fallback: number
  /** Rounds the committed value to a whole number (rest seconds). */
  integer?: boolean
  onCommit(next: number): void
  inputMode?: 'decimal' | 'numeric'
  /** Extra hint under the field, e.g. a plate breakdown. */
  hint?: string
}

/** Parses a user-typed number, rejecting '' / '-' / 'abc' / Infinity. */
function readNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : null
}

export function NumberField({
  label,
  value,
  min,
  max,
  fallback,
  integer = false,
  onCommit,
  inputMode = 'decimal',
  hint,
}: NumberFieldProps) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)

  const clamp = (n: number): number => {
    const rounded = integer ? Math.round(n) : n
    if (rounded < min) return min
    if (max !== undefined && rounded > max) return max
    return rounded
  }

  const inRange = (n: number): boolean => n >= min && (max === undefined || n <= max)

  return (
    <div className="pfield">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="n"
        type="text"
        inputMode={inputMode}
        value={draft ?? formatNumber(value)}
        onChange={(event) => {
          const raw = event.target.value
          setDraft(raw)
          const parsed = readNumber(raw)
          // A blank box, a lone "-", or a 0 in a field whose floor is above
          // zero all commit nothing; blur decides what they meant.
          if (parsed !== null && inRange(integer ? Math.round(parsed) : parsed)) {
            onCommit(integer ? Math.round(parsed) : parsed)
          }
        }}
        onBlur={() => {
          if (draft === null) return
          const parsed = readNumber(draft)
          setDraft(null)
          onCommit(parsed === null ? clamp(fallback) : clamp(parsed))
        }}
      />
      {hint !== undefined && hint !== '' ? <div className="phint">{hint}</div> : null}
    </div>
  )
}
