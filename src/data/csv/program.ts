/**
 * Program-export importer.
 *
 * Deliberately stops short of a `Program`: stage labels (`"5x3+"` → a `Stage`
 * index, which depends on the tier) and tier parsing are owned by
 * `src/engine/schemes.ts`, and two implementations of the same ladder lookup
 * would drift (NOTES §8). So this module returns `RawProgramImport`, keeping
 * `stage` and `tier` as the raw cell text for the engine to interpret, plus the
 * `last` / `lastDate` pair parsed off the trailing `last_completed` line.
 *
 * Nothing here imports from `src/engine/**`.
 */

import type { SessionLetter, Unit, WorkoutLetter } from '../../types'
import {
  cellByName,
  firstPresent,
  headerIndex,
  isEmptyRow,
  tokenizeCsv,
  toNumber,
} from './tokenize'

/**
 * One exercise row, numbers parsed, scheme text untouched. Feed `tier` and
 * `stage` through the engine's parsers to build a `ProgramExercise`.
 */
export interface RawProgramRow {
  workout: WorkoutLetter
  /** 1-based position within its workout, as exported. */
  order: number
  name: string
  /** Raw tier cell, e.g. `"T1"`. */
  tier: string
  /** Next working weight, in `RawProgramImport.unit`. */
  weight: number
  /** Raw stage label, e.g. `"5x3+"` / `"3x8"`. Meaning depends on the tier. */
  stage: string
  increment: number
  restSeconds: number
  /** T2 reset base. `undefined` when the column is absent or the cell blank. */
  base: number | undefined
}

export interface RawProgramImport {
  /** From a `unit` column if present, else inferred from the header suffixes. */
  unit: Unit
  /** Exercise rows in file order, grouped only by their `workout` field. */
  rows: RawProgramRow[]
  /** From the trailing `last_completed` line; null when absent/unreadable. */
  last: SessionLetter | null
  /** Local ISO to the minute, e.g. `"2026-11-26T10:22"`. */
  lastDate: string | null
}

/** Current header, then the legacy lb-suffixed one, then the kg equivalent. */
const WEIGHT_COLUMNS = ['next_weight', 'next_weight_lbs', 'next_weight_kg'] as const
const INCREMENT_COLUMNS = ['add', 'add_lbs', 'add_kg', 'increment'] as const
const BASE_COLUMNS = ['t2_reset_base', 't2_reset_base_lbs', 't2_reset_base_kg'] as const
const REST_COLUMNS = ['rest_sec', 'rest_seconds', 'rest'] as const
const NAME_COLUMNS = ['exercise', 'exercise_title', 'name'] as const

const LAST_COMPLETED = 'last_completed'

function toLetter(raw: string): WorkoutLetter | null {
  switch (raw.trim().toUpperCase()) {
    case 'A': return 'A'
    case 'B': return 'B'
    case 'C': return 'C'
    case 'D': return 'D'
    default: return null
  }
}

function toSessionLetter(raw: string): SessionLetter | null {
  const letter = toLetter(raw)
  if (letter !== null) return letter
  return raw.trim() === '-' ? '-' : null
}

function unitFrom(columns: Map<string, number>, rows: string[][]): Unit {
  // An explicit `unit` column wins. It is a per-file constant, so the first row
  // that carries a readable value decides.
  const unitIndex = columns.get('unit')
  if (unitIndex !== undefined) {
    for (const row of rows) {
      const cell = row[unitIndex]
      const value = cell === undefined ? '' : cell.trim().toLowerCase()
      if (value === 'kg' || value === 'kgs') return 'kg'
      if (value === 'lb' || value === 'lbs') return 'lb'
    }
  }
  // Otherwise the header suffix: the reference exports `next_weight_lbs`.
  const suffixed = firstPresent(columns, [...WEIGHT_COLUMNS, ...INCREMENT_COLUMNS, ...BASE_COLUMNS])
  if (suffixed !== undefined && suffixed.endsWith('_kg')) return 'kg'
  return 'lb'
}

/**
 * Parse a program export.
 *
 * Header-name-driven, so column order and the lb/kg header variants are all
 * accepted. Two shapes in the real file need care:
 *
 * 1. It ends with a blank line and then `last_completed,C,2026-11-26T10:22`.
 *    A naive row loop turns that into a junk exercise named `C`. It is read as
 *    `last` / `lastDate` instead, and any row whose `workout` cell is not A–D
 *    is skipped rather than guessed at.
 * 2. `t2_reset_base_lbs` is blank for every T1/T3 row and may be missing from
 *    the file entirely, so `base` is `undefined` rather than 0 — 0 and
 *    undefined mean the same thing to the reset path, and `ProgramExercise`
 *    declares it optional.
 *
 * Empty input returns an empty import rather than throwing. A file with none of
 * the exercise-identifying columns throws, since it isn't a program export.
 */
export function parseProgramCsv(csvText: string): RawProgramImport {
  const all = tokenizeCsv(csvText).filter((row) => !isEmptyRow(row))

  // The `last_completed` line is pulled out first so it can never be mistaken
  // for an exercise, wherever it sits.
  let last: SessionLetter | null = null
  let lastDate: string | null = null
  const body: string[][] = []
  for (const row of all) {
    const firstCell = row[0]
    if (firstCell !== undefined && firstCell.trim().toLowerCase() === LAST_COMPLETED) {
      last = toSessionLetter(row[1] ?? '')
      const date = (row[2] ?? '').trim()
      lastDate = date === '' ? null : date
      continue
    }
    body.push(row)
  }

  const header = body[0]
  if (header === undefined) return { unit: 'lb', rows: [], last, lastDate }

  const columns = headerIndex(header)
  const dataRows = body.slice(1)
  const nameKey = firstPresent(columns, NAME_COLUMNS)
  if (!columns.has('workout') || nameKey === undefined) {
    throw new Error(
      'Not a program export — expected a "workout" column and an "exercise" column',
    )
  }

  const weightKey = firstPresent(columns, WEIGHT_COLUMNS)
  const incrementKey = firstPresent(columns, INCREMENT_COLUMNS)
  const baseKey = firstPresent(columns, BASE_COLUMNS)
  const restKey = firstPresent(columns, REST_COLUMNS)
  const unit = unitFrom(columns, dataRows)

  const rows: RawProgramRow[] = []
  const seenPerWorkout = new Map<WorkoutLetter, number>()

  for (const row of dataRows) {
    const workout = toLetter(cellByName(row, columns, 'workout'))
    // Covers the trailing junk line, a repeated header, and any stray row.
    if (workout === null) continue

    const name = cellByName(row, columns, nameKey)
    if (name === '') continue

    const position = (seenPerWorkout.get(workout) ?? 0) + 1
    seenPerWorkout.set(workout, position)

    const orderRaw = cellByName(row, columns, 'order')
    const order = orderRaw === '' ? position : Math.trunc(toNumber(orderRaw)) || position

    const baseRaw = baseKey === undefined ? '' : cellByName(row, columns, baseKey)

    rows.push({
      workout,
      order,
      name,
      tier: cellByName(row, columns, 'tier'),
      weight: weightKey === undefined ? 0 : toNumber(cellByName(row, columns, weightKey)),
      stage: cellByName(row, columns, 'stage'),
      increment:
        incrementKey === undefined ? 0 : toNumber(cellByName(row, columns, incrementKey)),
      restSeconds: restKey === undefined ? 0 : toNumber(cellByName(row, columns, restKey)),
      base: baseRaw === '' ? undefined : toNumber(baseRaw),
    })
  }

  return { unit, rows, last, lastDate }
}
