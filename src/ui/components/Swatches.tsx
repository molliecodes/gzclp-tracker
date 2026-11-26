/**
 * A row of round colour swatches — the coach's body and headband pickers.
 * Ported from the reference's `.sw` markup (lines 448–449) and CSS (53–55):
 * 40px circles, a card-coloured ring, and a thick ink ring on the selected
 * one. 40px is under the 44px tap floor in the reference; the ring and the
 * 8px gap here give each swatch a 44px hit area without changing the look.
 *
 * The palette duplicates the maps inside `Clawd.tsx` on purpose: that
 * component owns its own art and does not export them, and it is not this
 * agent's file to change. If they drift, Clawd is the source of truth.
 */

import type { CoachBand, CoachBody } from '../../types'

const BODY_SWATCH: Record<CoachBody, string> = {
  clay: '#ec7d5e',
  lilac: '#a68cf2',
  mint: '#4fc4a9',
  sunny: '#f5b43a',
  pink: '#f388ad',
}

const BAND_SWATCH: Record<CoachBand, string> = {
  teal: '#14b39b',
  violet: '#7457f5',
  coral: '#ff6f4f',
  sunny: '#ffc23d',
  pink: '#f06a9a',
}

export const COACH_BODIES = Object.keys(BODY_SWATCH) as CoachBody[]
export const COACH_BANDS = Object.keys(BAND_SWATCH) as CoachBand[]

interface SwatchesProps<T extends string> {
  /** Visible label above the row, e.g. "Body". */
  label: string
  /** Read into each swatch's accessible name: "lilac body". */
  kind: string
  options: readonly T[]
  value: T
  colors: Record<T, string>
  onPick(next: T): void
}

function Swatches<T extends string>({
  label,
  kind,
  options,
  value,
  colors,
  onPick,
}: SwatchesProps<T>) {
  return (
    <>
      <label>{label}</label>
      <div className="sw" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={option === value}
            aria-label={`${option} ${kind}`}
            className={option === value ? 'on' : ''}
            style={{ background: colors[option] }}
            onClick={() => onPick(option)}
          />
        ))}
      </div>
    </>
  )
}

export function BodySwatches({
  value,
  onPick,
}: {
  value: CoachBody
  onPick(next: CoachBody): void
}) {
  return (
    <Swatches
      label="Body"
      kind="body"
      options={COACH_BODIES}
      value={value}
      colors={BODY_SWATCH}
      onPick={onPick}
    />
  )
}

export function BandSwatches({
  value,
  onPick,
}: {
  value: CoachBand
  onPick(next: CoachBand): void
}) {
  return (
    <Swatches
      label="Headband"
      kind="headband"
      options={COACH_BANDS}
      value={value}
      colors={BAND_SWATCH}
      onPick={onPick}
    />
  )
}
