/**
 * Resolves a first-run choice (template + entered weights, or an imported
 * program CSV) into a `Program`. Shared by `completeSetup` and
 * `importProgramCsv` in `appStore.ts` so the two paths agree on id minting,
 * increment clamping, and stage/tier resolution instead of drifting
 * (NOTES §7: "that's the seam, and it's one line each").
 */

import type { Program, ProgramExercise, Unit, WorkoutLetter } from '../types'
import type { SetupLiftWeight } from './contract'
import type { RawProgramImport } from '../data/csv/program'
import { clampStage, parseStageLabel, parseTier } from '../engine/schemes'
import { unitMeta } from '../engine/units'
import { DEFAULT_TEMPLATE, templateExerciseId } from './template'

export const LETTERS: readonly WorkoutLetter[] = ['A', 'B', 'C', 'D']

export function emptyWorkouts(): Record<WorkoutLetter, ProgramExercise[]> {
  return { A: [], B: [], C: [], D: [] }
}

export function emptyProgram(unit: Unit = 'lb', updatedAt = 0): Program {
  return {
    unit,
    order: [...LETTERS],
    workouts: emptyWorkouts(),
    last: null,
    lastDate: null,
    updatedAt,
  }
}

/**
 * Builds a `Program` from `DEFAULT_TEMPLATE` plus the starting weights
 * entered on the setup screen. Weights are matched by `(letter,
 * exerciseId)`, where `exerciseId` must be `templateExerciseId(letter,
 * index)` — a row with no matching entry starts at weight 0 rather than
 * being dropped, so a user who skips a field still gets a complete program
 * they can edit later.
 */
export function buildProgramFromTemplate(
  unit: Unit,
  weights: readonly SetupLiftWeight[],
  updatedAt = 0,
): Program {
  const meta = unitMeta(unit)
  const weightByKey = new Map<string, number>()
  for (const w of weights) weightByKey.set(`${w.letter}:${w.exerciseId}`, w.weight)

  const workouts = emptyWorkouts()
  for (const letter of LETTERS) {
    workouts[letter] = DEFAULT_TEMPLATE[letter].map((tpl, index) => {
      const id = templateExerciseId(letter, index)
      const enteredWeight = weightByKey.get(`${letter}:${id}`)
      const exercise: ProgramExercise = {
        id,
        name: tpl.name,
        tier: tpl.tier,
        weight: Math.max(0, enteredWeight ?? 0),
        stage: tpl.stage,
        increment: meta.defaultIncrement,
        restSeconds: Math.max(0, tpl.restSeconds),
      }
      return exercise
    })
  }

  return {
    unit,
    order: [...LETTERS],
    workouts,
    last: null,
    lastDate: null,
    updatedAt,
  }
}

export interface ResolvedImport {
  program: Program
  /** Exercise rows dropped because the `tier` column didn't parse (NOTES §7). */
  skipped: number
}

/**
 * Resolves a parsed program CSV (`parseProgramCsv`'s `RawProgramImport`)
 * into a `Program`. `tier`/`stage` text is interpreted by the engine's own
 * parsers (`parseTier`/`parseStageLabel`) rather than a second copy of the
 * ladder lookup — that's the seam NOTES §7 calls for.
 *
 * A row whose `tier` cell doesn't parse is dropped and counted in
 * `skipped`, since there is no safe tier to default it to. A row whose
 * `stage` cell doesn't parse falls back to stage 0 (the start of that
 * tier's ladder) rather than being dropped — losing an exercise entirely
 * over a bad stage label is worse than restarting its progression.
 * `increment`/`stage` are clamped exactly as NOTES §5 B5/#6 require.
 */
export function resolveImportedProgram(raw: RawProgramImport, updatedAt = 0): ResolvedImport {
  const meta = unitMeta(raw.unit)
  const workouts = emptyWorkouts()
  const byLetter = new Map<WorkoutLetter, typeof raw.rows>()
  for (const row of raw.rows) {
    const list = byLetter.get(row.workout) ?? []
    list.push(row)
    byLetter.set(row.workout, list)
  }

  let skipped = 0
  for (const letter of LETTERS) {
    const rows = (byLetter.get(letter) ?? []).slice().sort((a, b) => a.order - b.order)
    const resolved: ProgramExercise[] = []
    rows.forEach((row, index) => {
      const tier = parseTier(row.tier)
      if (tier === null) {
        skipped += 1
        return
      }
      const stage = clampStage(parseStageLabel(tier, row.stage) ?? 0)
      const increment = row.increment > 0 ? row.increment : meta.minPlate
      const exercise: ProgramExercise = {
        id: `${letter}${index + 1}`,
        name: row.name,
        tier,
        weight: Math.max(0, row.weight),
        stage,
        increment,
        restSeconds: Math.max(0, row.restSeconds),
      }
      // NOTES "the ||-zero trap": 0 and undefined mean the same thing
      // ("no 3×10 history yet"), so a 0 or blank base cell is dropped
      // rather than stored as a literal 0.
      if (tier === 2 && row.base !== undefined && row.base !== 0) {
        exercise.base = row.base
      }
      resolved.push(exercise)
    })
    workouts[letter] = resolved
  }

  return {
    program: {
      unit: raw.unit,
      order: [...LETTERS],
      workouts,
      last: raw.last,
      lastDate: raw.lastDate,
      updatedAt,
    },
    skipped,
  }
}
