/**
 * CSV export — the inverse of `csv/hevy.ts` and `csv/program.ts`. Column
 * layout matches the reference's `workoutsCSV` (481–486) and `programCSV`
 * (487–492) exactly, so a round trip through the existing importers agrees
 * with what went in.
 *
 * Nothing here imports from `src/state/**` — this module only turns
 * `Session[]` / `Program` into text, same as the importer only turns text
 * into data.
 */

import type { Program, Session, Unit, WorkoutLetter } from '../../types'
import { csvRows, hevyTime } from '../../engine/format'
import { stageLabel } from '../../engine/schemes'
import { convertWeight, formatNumber } from '../../engine/units'

const LETTERS: readonly WorkoutLetter[] = ['A', 'B', 'C', 'D']

/** `"Gzclp A"` / `"Other workout"` — the exact inverse of `letterFromTitle`. */
function titleFor(letter: Session['letter']): string {
  return letter === '-' ? 'Other workout' : `Gzclp ${letter}`
}

/**
 * Exports every session as one row per logged set, oldest first (matching
 * the reference's `allSessions().slice().reverse()`, line 483).
 *
 * The format carries exactly one weight column — `weight_lbs` or `weight_kg`
 * — so a single unit has to be chosen for the whole file: kg if any session
 * is in kg, else lb. Every session's weights are then **converted into that
 * unit**, because a mixed-unit history (reachable by switching units without
 * re-gridding, or importing a kg file into an lb history) would otherwise
 * emit kg numbers under an lb header — a file that is simply wrong, and that
 * re-imports wrong.
 *
 * This is not the rewriting NOTES §4 forbids. That rule protects *stored*
 * history; an export is a rendering of it, exactly like the display layer
 * converting for the screen. Nothing on disk changes.
 */
export function workoutsCsv(sessions: readonly Session[]): string {
  const unit: Unit = sessions.some((s) => s.unit === 'kg') ? 'kg' : 'lb'
  const weightHeader = unit === 'kg' ? 'weight_kg' : 'weight_lbs'
  const header = [
    'title',
    'start_time',
    'end_time',
    'description',
    'exercise_title',
    'superset_id',
    'exercise_notes',
    'set_index',
    'set_type',
    weightHeader,
    'reps',
    'distance_miles',
    'duration_seconds',
    'rpe',
    'source',
  ]
  const rows: unknown[][] = [header]

  const ordered = [...sessions].sort((a, b) => a.startedAt - b.startedAt)
  for (const session of ordered) {
    const title = titleFor(session.letter)
    const start = hevyTime(session.startedAt)
    const end = hevyTime(session.startedAt + session.minutes * 60_000)
    for (const exercise of session.exercises) {
      exercise.sets.forEach((set, index) => {
        rows.push([
          title,
          start,
          end,
          '',
          exercise.name,
          '',
          '',
          index,
          'normal',
          // Into the file's single unit. A no-op for the common case where
          // the whole history is already in one unit.
          formatNumber(convertWeight(set.weight, session.unit, unit)),
          set.reps,
          '',
          '',
          '',
          session.source,
        ])
      })
    }
  }

  return csvRows(rows)
}

/**
 * Exports the program, one row per exercise in `program.order`, then (if
 * `program.last` is set) a blank line and `last_completed,<letter>,<date>`
 * (reference line 490).
 *
 * Weight-ish columns are suffixed `_lbs` or `_kg` for `program.unit` — not a
 * separate `unit` column — because `parseProgramCsv`'s `unitFrom` already
 * infers the unit from exactly that suffix (NOTES §7), and keeping the
 * reference's lb-suffixed header names exact for the lb case is what
 * "matching the reference's column layout" asks for.
 */
export function programCsv(program: Program): string {
  const suffix = program.unit === 'kg' ? '_kg' : '_lbs'
  const header = [
    'workout',
    'order',
    'exercise',
    'tier',
    `next_weight${suffix}`,
    'stage',
    `add${suffix}`,
    'rest_sec',
    `t2_reset_base${suffix}`,
  ]
  const rows: unknown[][] = [header]

  for (const letter of LETTERS) {
    const exercises = program.workouts[letter] ?? []
    exercises.forEach((exercise, index) => {
      // NOTES "the ||-zero trap": 0 and undefined both mean "no 3×10
      // history yet", so both export as the blank cell the importer reads
      // back as `undefined`, not a literal 0.
      const base =
        exercise.tier === 2 && exercise.base !== undefined && exercise.base !== 0
          ? exercise.base
          : ''
      rows.push([
        letter,
        index + 1,
        exercise.name,
        `T${exercise.tier}`,
        exercise.weight,
        stageLabel(exercise.tier, exercise.stage).replace('×', 'x'),
        exercise.increment,
        exercise.restSeconds,
        base,
      ])
    })
  }

  if (program.last !== null) {
    rows.push([])
    rows.push(['last_completed', program.last, program.lastDate ?? ''])
  }

  return csvRows(rows)
}
