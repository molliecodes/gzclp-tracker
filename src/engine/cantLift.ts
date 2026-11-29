/**
 * "Couldn't lift it": the options for switching *today's* prescription on the
 * spot when the lifter can't move the weight, plus the shared helpers the
 * finish-time evaluation uses too (so the panel and `evaluate()` can never
 * disagree about an increment or a rounded reset).
 *
 * The switch itself only rewrites the active workout. Progression still runs
 * through `evaluate()` at finish, from the switched weight and stage.
 */

import type { ActiveExercise, LiftOption, ProgramExercise, Stage, Unit } from '../types'
import { clampStage, stageLabel } from './schemes'
import { formatWeight } from './format'
import { roundToIncrement, unitMeta } from './units'

/** Multiplier for a reset. Reference: `r5(x.tw*.85)` (line 249). */
export const RESET_FACTOR = 0.85

/**
 * The increment to progress by. NOTES §5 divergence 5 / B5: never 0 — a
 * corrupt or missing value falls back to the unit's default (missing entry)
 * or its smallest plate (non-positive), so nothing can freeze progression.
 */
export function effectiveIncrement(programExercise: ProgramExercise | undefined, unit: Unit): number {
  const meta = unitMeta(unit)
  const raw =
    programExercise !== undefined && Number.isFinite(programExercise.increment)
      ? programExercise.increment
      : meta.defaultIncrement
  return raw > 0 ? raw : meta.minPlate
}

/** 85% of `weight`, on the unit's loadable grid (5 lb / 2.5 kg). */
export function resetWeight(weight: number, unit: Unit): number {
  return roundToIncrement(weight * RESET_FACTOR, unitMeta(unit).roundingGrid)
}

/**
 * The T2 reset weight for a lifter who couldn't do `current`.
 *
 * Normally the stored 3×10 base + 2 increments. That rule has nothing to work
 * from when there is no base (a template or CSV-imported program — 0 and
 * undefined alike, avoiding the reference's `||` trap), and is no help when
 * it lands at or above the weight just failed. Both fall back to 85%, the
 * same as a T1 reset.
 */
export function t2ResetWeight(
  current: number,
  programExercise: ProgramExercise | undefined,
  unit: Unit,
): number {
  const base = programExercise?.base
  if (base !== undefined && base !== 0) {
    const fromBase = base + 2 * effectiveIncrement(programExercise, unit)
    if (fromBase < current) return fromBase
  }
  return resetWeight(current, unit)
}

/**
 * Which switches to offer, in display order (Next stage, then Reset).
 *
 * - T1: Next stage unless already at 10×1+; Reset (85%, 5×3+) always.
 * - T2: Next stage unless already at 3×6; Reset (3×10) only at 3×6.
 * - T3, or an exercise already switched (one switch at a time; Undo first):
 *   nothing.
 */
export function liftOptions(
  exercise: ActiveExercise,
  programExercise: ProgramExercise | undefined,
  unit: Unit,
): LiftOption[] {
  if (exercise.tier === 3 || exercise.switched !== undefined) return []
  const stage = clampStage(exercise.stage)
  const weight = exercise.prescribedWeight
  const options: LiftOption[] = []

  if (stage < 2) {
    const next: Stage = stage === 0 ? 1 : 2
    options.push({ kind: 'stage', stage: next, weight })
  }
  if (exercise.tier === 1) {
    options.push({ kind: 'reset', stage: 0, weight: resetWeight(weight, unit) })
  } else if (stage === 2) {
    options.push({ kind: 'reset', stage: 0, weight: t2ResetWeight(weight, programExercise, unit) })
  }
  return options
}

/**
 * "Reset to 5×3+ at 160 lb" / "Moved to 6×2+ at 190 lb" — the switch as it
 * prefixes the exercise's finish-summary and session-log result line. Empty
 * for an exercise that wasn't switched.
 */
export function switchSummary(exercise: ActiveExercise, unit: Unit): string {
  if (exercise.switched === undefined) return ''
  const verb = exercise.switched.kind === 'reset' ? 'Reset to' : 'Moved to'
  return `${verb} ${stageLabel(exercise.tier, clampStage(exercise.stage))} at ${formatWeight(exercise.prescribedWeight, unit)}`
}
