/**
 * Unit metadata, rounding, and lb↔kg conversion. Reference: `r5` (line 176)
 * is the lb-only original; everything here generalizes it per NOTES §4.
 *
 * Rounding is scoped deliberately (NOTES §4, B6): `roundToIncrement` is for
 * the T1 85% reset, the T2 reset, and unit conversion — never for a plain
 * hit, which is already on-grid (`weight + increment`).
 */

import type { Unit } from '../types'

export interface UnitMeta {
  unit: Unit
  /** Weight of an empty barbell. */
  barWeight: number
  /** Plates available per side, descending. */
  plates: readonly number[]
  /** Increment a new program exercise is seeded with. */
  defaultIncrement: number
  /** Grid used by `roundToIncrement` for resets and conversion. */
  roundingGrid: number
  /**
   * Smallest loadable plate. Used as the floor for `increment` — NOTES §5
   * divergence 5 / B3: an `increment` of 0 (e.g. a program editor field
   * cleared to empty and coerced via `num()`) must never be allowed through,
   * since adding 0 forever silently freezes progression. The editor clamps
   * on blur; the engine falls back to this value defensively too, so a
   * corrupt stored program can't freeze a lifter either.
   */
  minPlate: number
  /** Unit label for display, e.g. "lb" or "kg" (no leading space). */
  label: string
}

const LB_PLATES = [45, 35, 25, 10, 5, 2.5] as const
const KG_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25] as const

export const UNITS: Record<Unit, UnitMeta> = {
  lb: {
    unit: 'lb',
    barWeight: 45,
    plates: LB_PLATES,
    defaultIncrement: 5,
    roundingGrid: 5,
    minPlate: Math.min(...LB_PLATES),
    label: 'lb',
  },
  kg: {
    unit: 'kg',
    barWeight: 20,
    plates: KG_PLATES,
    defaultIncrement: 2.5,
    roundingGrid: 2.5,
    minPlate: Math.min(...KG_PLATES),
    label: 'kg',
  },
}

export function unitMeta(unit: Unit): UnitMeta {
  return UNITS[unit]
}

/**
 * Round `value` to the nearest multiple of `increment`, rounding exact
 * midpoints up (matches `Math.round`'s behaviour, and the reference's
 * `r5=n=>Math.round(n/5)*5`). A final rounding to 6 decimal places cleans up
 * binary floating-point artifacts from the division/multiplication
 * (e.g. `41.25/2.5*2.5` landing a few ULPs off `42.5`).
 *
 * Scoped use only — see the module doc comment. Do not call this from the
 * hit path.
 */
export function roundToIncrement(value: number, increment: number): number {
  if (!(increment > 0)) return value
  const rounded = Math.round(value / increment) * increment
  return Math.round(rounded * 1e6) / 1e6
}

/** Exact conversion factor: 1 lb in kg. */
const LB_TO_KG = 0.45359237

export function lbToKg(lb: number): number {
  return lb * LB_TO_KG
}

export function kgToLb(kg: number): number {
  return kg / LB_TO_KG
}

export function convertWeight(value: number, from: Unit, to: Unit): number {
  if (from === to) return value
  return from === 'lb' ? lbToKg(value) : kgToLb(value)
}

/**
 * Plain numeric formatting shared by weight display: round to 2 decimal
 * places and drop trailing zeros via `toString()`.
 *
 * Reference: `fmt=n=>(Math.round(n*100)/100).toString()`.
 *
 * This lives here (rather than only in format.ts) because it's the numeric
 * half of "weight formatting" — units.ts owns the number, format.ts (which
 * imports this) composes it with the unit label into a display string like
 * "130 lb". Two modules in NOTES §8 both mention "weight formatting"; this
 * split is how that's resolved without duplicating the rounding logic.
 */
export function formatNumber(n: number): string {
  return (Math.round(n * 100) / 100).toString()
}
