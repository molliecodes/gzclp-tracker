/**
 * The T1/T2/T3 scheme ladders and the pure helpers around them.
 *
 * Reference: `SCH`/`scheme`/`slabel` (gzclp-artifact-reference.html 169–178),
 * `nextLetter` (231).
 */

import type { Program, Scheme, SessionLetter, Stage, Tier, WorkoutLetter } from '../types'

/**
 * Ladders, keyed by tier. T3 only ever has one stage — `evaluate()` and the
 * editor must never advance it past 0.
 *
 * Reference: `SCH={1:[[5,3],[6,2],[10,1]],2:[[3,10],[3,8],[3,6]],3:[[3,15]]}`.
 */
const LADDERS: Record<Tier, readonly Scheme[]> = {
  1: [
    { sets: 5, reps: 3 },
    { sets: 6, reps: 2 },
    { sets: 10, reps: 1 },
  ],
  2: [
    { sets: 3, reps: 10 },
    { sets: 3, reps: 8 },
    { sets: 3, reps: 6 },
  ],
  3: [{ sets: 3, reps: 15 }],
}

/** Clamp a possibly-corrupt stage value to the valid 0–2 range (NOTES §5 #6, B6). */
export function clampStage(stage: number): Stage {
  // NaN has no natural clamp direction, so it falls back to 0. +-Infinity
  // DO have a direction and clamp the way you'd expect (Math.round(Infinity)
  // is Infinity, which is >= 2, so it clamps to 2; -Infinity clamps to 0).
  if (Number.isNaN(stage)) return 0
  const rounded = Math.round(stage)
  if (rounded <= 0) return 0
  if (rounded >= 2) return 2
  return 1
}

/**
 * The ladder entry for a tier/stage. T3 is pinned to its only stage
 * regardless of what `stage` is (reference: `t===3?0:Math.min(st||0,2)`).
 */
export function scheme(tier: Tier, stage: Stage): Scheme {
  const ladder = LADDERS[tier]
  const index = tier === 3 ? 0 : clampStage(stage)
  const entry = ladder[index]
  // `index` is always 0, 1, or 2, and every ladder has an entry at 0; T2/T1
  // ladders have entries at 1 and 2 too. This can't actually be undefined,
  // but noUncheckedIndexedAccess can't see that, so we guard explicitly
  // rather than asserting with `!`.
  if (entry === undefined) {
    throw new Error(`scheme: no ladder entry for tier ${tier} stage ${index}`)
  }
  return entry
}

/**
 * Display label, e.g. "5×3+", "3×8", "3×15+". T2 never gets the trailing
 * "+" (it has no AMRAP set); T1 and T3 always do.
 */
export function stageLabel(tier: Tier, stage: Stage): string {
  const s = scheme(tier, stage)
  return `${s.sets}×${s.reps}${tier === 2 ? '' : '+'}`
}

/**
 * Reverse of `stageLabel`, for CSV import. Accepts either the display form
 * ("5×3+") or the CSV form ("5x3+", reference line 489's `.replace("×","x")`),
 * with or without the trailing "+". Returns null if the label doesn't match
 * any stage of the given tier's ladder.
 */
export function parseStageLabel(tier: Tier, raw: string): Stage | null {
  const normalized = raw.trim().replace(/×/g, 'x').replace(/\+$/, '')
  const match = /^(\d+)x(\d+)$/.exec(normalized)
  if (!match) return null
  const setsStr = match[1]
  const repsStr = match[2]
  if (setsStr === undefined || repsStr === undefined) return null
  const sets = Number(setsStr)
  const reps = Number(repsStr)
  const ladder = LADDERS[tier]
  for (let i = 0; i < ladder.length; i++) {
    const entry = ladder[i]
    if (entry !== undefined && entry.sets === sets && entry.reps === reps) {
      return clampStage(i)
    }
  }
  return null
}

const DEFAULT_ORDER: readonly WorkoutLetter[] = ['A', 'B', 'C', 'D']

/**
 * The workout letter after `program.last` in `program.order`.
 *
 * Reference: `const nextLetter=()=>{const o=P.order||LETTERS;const
 * i=o.indexOf(P.last);return o[(i+1)%o.length]}`. `Array.indexOf` returns -1
 * for both `null` and `'-'` (an imported non-program session), which the
 * reference's modulo arithmetic happens to rotate to `o[0]` — `(-1+1)%len`
 * is `0`. That's correct by coincidence, not by guard, so we make the `null`
 * and `'-'` cases explicit here instead of relying on the arithmetic.
 */
export function nextLetter(program: Pick<Program, 'order' | 'last'>): WorkoutLetter {
  const order = program.order.length > 0 ? program.order : DEFAULT_ORDER
  const first = order[0]
  if (first === undefined) {
    throw new Error('nextLetter: order must not be empty')
  }
  const last: SessionLetter | null = program.last
  if (last === null || last === '-') return first
  const i = order.indexOf(last)
  if (i === -1) return first
  const next = order[(i + 1) % order.length]
  return next ?? first
}

/**
 * Parses a tier out of a program CSV's `tier` column, which the exporter
 * writes as `"T1"`/`"T2"`/`"T3"` (reference line 489: `"T"+e.tier`). Also
 * accepts a bare digit, and tolerates surrounding whitespace and lower case,
 * since the column may have been hand-edited in a spreadsheet.
 *
 * Returns null rather than guessing on anything else, so the importer can
 * decide what an unrecognised tier should fall back to.
 */
export function parseTier(raw: string): Tier | null {
  const match = /^t?([123])$/i.exec(raw.trim())
  if (match === null) return null
  const digit = match[1]
  if (digit === '1') return 1
  if (digit === '2') return 2
  if (digit === '3') return 3
  return null
}
