/**
 * Display formatting: set grouping, short names, weight/date strings, CSV
 * cell quoting, and the Hevy export date format.
 *
 * Reference: `setStr` (420), `shortName` (320), `mmss`/`isoLocal`/`dLabel`/
 * `pad` (181–184), `cell`/`csv` (479–480), `MON`/`hevyTime` (477–478).
 */

import type { LoggedSet, Unit } from '../types'
import type { PlateBreakdown } from './plates'
import { formatNumber, unitMeta } from './units'

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** Strips a trailing parenthetical, e.g. "Squat (Barbell)" → "Squat". */
export function shortName(name: string): string {
  return name.replace(/ \(.*\)/, '')
}

/** "130 lb" / "63.75 kg". */
export function formatWeight(weight: number, unit: Unit): string {
  return `${formatNumber(weight)} ${unitMeta(unit).label}`
}

/**
 * Groups a session's logged sets by *adjacent* equal weight, e.g.
 * `100×3,3  80×10` — a run of 100s, then a run of 80s. Weights that repeat
 * non-adjacently (100, 80, 100) are NOT merged across the gap; this mirrors
 * the reference exactly (`setStr`, line 420), which only ever compares
 * against the immediately preceding group.
 */
export function setStr(sets: readonly LoggedSet[]): string {
  const groups: { weight: number; reps: number[] }[] = []
  let current: { weight: number; reps: number[] } | undefined
  for (const s of sets) {
    if (current !== undefined && current.weight === s.weight) {
      current.reps.push(s.reps)
    } else {
      current = { weight: s.weight, reps: [s.reps] }
      groups.push(current)
    }
  }
  return groups.map((g) => `${formatNumber(g.weight)}×${g.reps.join(',')}`).join('  ')
}

/**
 * `ceil`-rounds remaining milliseconds up to the next second, clamped to
 * non-negative, and renders as `m:ss`. Reference: `mmss` (184).
 */
export function mmss(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${pad(seconds)}`
}

/**
 * Local ISO-to-the-minute string, e.g. "2026-11-24T19:34". Deliberately NOT
 * `Date.prototype.toISOString()`, which is UTC and would shift an evening
 * workout onto the next calendar day. Reference: `isoLocal` (182).
 */
export function isoLocal(epochMs: number): string {
  const d = new Date(epochMs)
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  )
}

/**
 * Human date label for a stored date string, e.g. "Tue, Nov 24". Falls back
 * to the raw string if it doesn't parse. Reference: `dLabel` (183), which
 * calls `toLocaleDateString(undefined, ...)` — undefined locale (the
 * runtime's default) is preserved here as the default too; pass an explicit
 * `locale` (tests use `'en-US'`) for deterministic output.
 *
 * Expects a full local-ISO-to-the-minute string (`Session.date` /
 * `Program.lastDate`'s format, e.g. "2026-11-24T19:34"), not a bare
 * "YYYY-MM-DD" date. Per the `Date` constructor's parsing rules, a
 * date-only string is read as UTC midnight while a date-time string with no
 * zone is read as local time — passing a date-only string here would render
 * one calendar day earlier in any timezone behind UTC, the same hazard
 * NOTES §1 calls out for `isoLocal` on the write side.
 */
export function dLabel(dateStr: string, locale?: string): string {
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' })
}

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const

function monthAbbrev(monthIndex: number): string {
  const m = MONTHS[monthIndex]
  if (m === undefined) throw new Error(`monthAbbrev: invalid month index ${monthIndex}`)
  return m
}

/**
 * Hevy CSV export's date format, e.g. "24 Nov 2026, 19:34". Reference:
 * `MON`/`hevyTime` (477–478).
 */
export function hevyTime(epochMs: number): string {
  const d = new Date(epochMs)
  return `${d.getDate()} ${monthAbbrev(d.getMonth())} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * Quotes a CSV cell when it contains a comma, quote, or newline, doubling
 * embedded quotes. `null`/`undefined` become empty string. Reference:
 * `cell` (479).
 */
export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Joins quoted cells into CSV rows, trailing newline included. Reference: `csv` (480). */
export function csvRows(rows: readonly (readonly unknown[])[]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n'
}

/**
 * Renders a plate breakdown (see plates.ts) as a short hint string, e.g.
 * "45 + 10 / side" or "45 + 10 / side (+1)" when there's an unmakeable
 * remainder. The underlying `PlateBreakdown` always reports a non-zero
 * leftover rather than dropping it (NOTES "plates.ts" bullet); this is just
 * the string rendering, kept separate per NOTES §8 so plates.ts can stay
 * structured data only.
 *
 * Minor, deliberate difference from the reference's `plates()` string: when
 * no plates fit at all but there IS a leftover (weight just above the bar,
 * below the smallest plate), the reference's `out.join(" + ")` on an empty
 * array produces a leading-space artifact (" / side (+1)"). We render "0 /
 * side (+1)" instead — same information, no stray leading space.
 */
export function plateHint(breakdown: PlateBreakdown): string {
  if (breakdown.status === 'not-barbell' || breakdown.status === 'below-bar') return ''
  if (breakdown.status === 'empty-bar') return 'empty bar'
  const joined = breakdown.plates.map(formatNumber).join(' + ')
  const base = joined.length > 0 ? `${joined} / side` : '0 / side'
  const extra = breakdown.leftoverPerSide > 0.01 ? ` (+${formatNumber(breakdown.leftoverPerSide * 2)})` : ''
  return base + extra
}
