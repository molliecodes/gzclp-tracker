/**
 * Hevy workout-export importer: CSV text → `Session[]`.
 *
 * Mapping is driven by header *names*, never by position, so the importer
 * accepts `weight_lbs` or `weight_kg`, extra columns Hevy adds later, and a
 * different column order.
 *
 * Nothing here imports from `src/engine/**` — a workout export carries no stage
 * labels or tiers, so no scheme parsing is needed on this path.
 */

import type { LoggedSet, Session, SessionExercise, SessionLetter, Unit } from '../../types'
import { cellByName, headerIndex, isEmptyRow, tokenizeCsv, toNumber } from './tokenize'
import { appSessionId } from '../sessionId'

export interface HevyImportResult {
  sessions: Session[]
  /** Taken from whichever weight column the file carries. */
  unit: Unit
  /** Set rows read, before skipping. */
  rowsRead: number
  /** Rows dropped because `set_type` was not a working set. */
  skippedSetType: number
  /** Rows dropped for a missing `exercise_title` or an unreadable `start_time`. */
  skippedUnusable: number
}

const REQUIRED = ['title', 'start_time', 'exercise_title'] as const

const MONTHS = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
]

/** `"16 Mar 2026, 17:36"` — the format the reference's `hevyTime` (478) emits. */
const HEVY_DATE = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/
/** `"2026-03-16T17:36"` / `"2026-03-16 17:36:00"` — some exports use this instead. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?/

interface LocalMinute {
  /** Local-ISO to the minute, e.g. `"2026-03-16T17:36"`. Never UTC. */
  iso: string
  /** Epoch ms for that local wall-clock time. */
  epoch: number
}

const pad = (n: number): string => String(n).padStart(2, '0')

/**
 * Parse a Hevy timestamp as **local** wall-clock time.
 *
 * `new Date("16 Mar 2026, 17:36")` happens to work in V8 but is not specified,
 * and the ISO form would be read as UTC — which shifts an evening workout onto
 * the next day (NOTES §1). So the components are pulled out by regex and fed to
 * the local-time `Date` constructor, and `iso` is formatted from the components
 * directly, matching the reference's `isoLocal` (182).
 */
export function parseHevyDate(raw: string): LocalMinute | null {
  const text = raw.trim()
  if (text === '') return null

  let year: number
  let month: number
  let day: number
  let hour: number
  let minute: number

  const hevy = HEVY_DATE.exec(text)
  const iso = hevy ? null : ISO_DATE.exec(text)
  if (hevy) {
    const monthIndex = MONTHS.indexOf((hevy[2] ?? '').slice(0, 3).toLowerCase())
    if (monthIndex < 0) return null
    day = Number(hevy[1])
    month = monthIndex
    year = Number(hevy[3])
    hour = Number(hevy[4])
    minute = Number(hevy[5])
  } else if (iso) {
    year = Number(iso[1])
    month = Number(iso[2]) - 1
    day = Number(iso[3])
    hour = Number(iso[4])
    minute = Number(iso[5])
  } else {
    return null
  }

  if (![year, month, day, hour, minute].every(Number.isFinite)) return null
  if (month < 0 || month > 11 || day < 1 || day > 31 || hour > 23 || minute > 59) return null

  const date = new Date(year, month, day, hour, minute, 0, 0)
  const epoch = date.getTime()
  if (!Number.isFinite(epoch)) return null

  return {
    iso: `${year}-${pad(month + 1)}-${pad(day)}T${pad(hour)}:${pad(minute)}`,
    epoch,
  }
}

/** `"Gzclp a"` → `'A'`; anything else (`"Other workout"`) → `'-'`. */
export function letterFromTitle(title: string): SessionLetter {
  const match = /^gzclp\s*([abcd])$/i.exec(title.trim())
  const letter = match?.[1]
  if (letter === undefined) return '-'
  switch (letter.toUpperCase()) {
    case 'A': return 'A'
    case 'B': return 'B'
    case 'C': return 'C'
    case 'D': return 'D'
    default: return '-'
  }
}

/** FNV-1a, 32-bit, as 8 lowercase hex chars. `Math.imul` keeps the low bits. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/**
 * Deterministic session id (B1).
 *
 * Scheme: `hevy:<local-ISO minute>:<fnv1a32(normalised title + NUL + ISO)>`
 *
 * - A pure function of `(title, start_time)` and nothing else — no clock, no
 *   row index, no insertion order — so the same row yields the same id on every
 *   run and every machine, and a second import of the same file upserts over
 *   the first instead of duplicating the user's history.
 * - The timestamp is *canonicalised* before hashing, so the same workout
 *   exported in the `"16 Mar 2026, 17:36"` and `"2026-03-16T17:36"` formats
 *   lands on one id rather than two.
 * - Title is lowercased and trimmed for the same reason; it is hashed rather
 *   than embedded so an exercise name with a colon can't break the id's shape.
 * - The ISO minute is kept in the clear to make ids readable while debugging,
 *   and because it makes a collision require two *differently titled* workouts
 *   starting in the same minute and hashing alike.
 */
export function hevySessionId(title: string, startIso: string): string {
  return `hevy:${startIso}:${fnv1a(`${title.trim().toLowerCase()}\u0000${startIso}`)}`
}

/**
 * Working sets only. A `warmup`, `dropset` or `failure` row counted as a
 * working set would inflate the "previous" column and lift the progress
 * chart's heaviest-set line (NOTES §7). A missing or blank `set_type` is
 * treated as normal, since not every exporter writes the column.
 */
function isWorkingSet(setType: string): boolean {
  const value = setType.trim().toLowerCase()
  return value === '' || value === 'normal'
}

interface Draft {
  id: string
  startedAt: number
  date: string
  letter: SessionLetter
  source: 'app' | 'hevy'
  endEpoch: number | null
  /** Insertion-ordered: exercise title → its completed sets. */
  exercises: Map<string, LoggedSet[]>
}

/**
 * Parse a Hevy workout export.
 *
 * Throws only when the file is missing a column the importer cannot work
 * without (`title`, `start_time`, `exercise_title`) — i.e. when it is not a
 * workout export at all. Empty input and a header-only file return zero
 * sessions. Everything else is tolerated: unknown columns, reordered columns,
 * ragged rows, blank weights, unparseable numbers.
 */
export function parseHevyCsv(csvText: string): HevyImportResult {
  const rows = tokenizeCsv(csvText).filter((row) => !isEmptyRow(row))
  const header = rows[0]
  if (header === undefined) {
    return { sessions: [], unit: 'lb', rowsRead: 0, skippedSetType: 0, skippedUnusable: 0 }
  }

  const columns = headerIndex(header)
  const missing = REQUIRED.filter((name) => !columns.has(name))
  if (missing.length > 0) {
    throw new Error(`Not a Hevy workout export — missing column(s): ${missing.join(', ')}`)
  }

  // Unit comes from the weight column's own name. A file with neither column
  // still imports, with every weight 0.
  const weightKey = columns.has('weight_lbs')
    ? 'weight_lbs'
    : columns.has('weight_kg')
      ? 'weight_kg'
      : columns.has('weight')
        ? 'weight'
        : null
  const unit: Unit = weightKey === 'weight_kg' ? 'kg' : 'lb'

  const drafts = new Map<string, Draft>()
  let rowsRead = 0
  let skippedSetType = 0
  let skippedUnusable = 0

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i]
    if (row === undefined) continue
    rowsRead += 1

    if (!isWorkingSet(cellByName(row, columns, 'set_type'))) {
      skippedSetType += 1
      continue
    }

    const name = cellByName(row, columns, 'exercise_title')
    if (name === '') {
      skippedUnusable += 1
      continue
    }

    const title = cellByName(row, columns, 'title')
    const startRaw = cellByName(row, columns, 'start_time')
    const start = parseHevyDate(startRaw)
    if (start === null) {
      skippedUnusable += 1
      continue
    }

    // Grouping key is the raw pair (title, start_time) in canonical form — two
    // workouts can share a title, and two can share a start minute, but not
    // both.
    const key = `${title.trim().toLowerCase()}\u0000${start.iso}`
    let draft = drafts.get(key)
    if (draft === undefined) {
      const end = parseHevyDate(cellByName(row, columns, 'end_time'))
      // Honour the exporter's `source` column (reference line 484 writes
      // "app" or "hevy"). Without this, re-importing *this app's own* export
      // — which a user does when moving to a new phone — would re-add every
      // app-logged session under a fresh `hevy:` id alongside the original
      // `app:<startedAt>` one, duplicating history through a door the
      // deterministic-id fix doesn't cover. Rebuilding the same `app:` id the
      // app itself would mint makes that path upsert too.
      const source = cellByName(row, columns, 'source').trim().toLowerCase() === 'app' ? 'app' : 'hevy'
      draft = {
        // `appSessionId` floors to the minute, which is a no-op on `start.epoch`
        // (parsed from a minute-granular timestamp) but keeps the two id paths
        // provably identical rather than coincidentally so.
        id: source === 'app' ? appSessionId(start.epoch) : hevySessionId(title, start.iso),
        startedAt: start.epoch,
        date: start.iso,
        letter: letterFromTitle(title),
        source,
        endEpoch: end === null ? null : end.epoch,
        exercises: new Map<string, LoggedSet[]>(),
      }
      drafts.set(key, draft)
    }

    let sets = draft.exercises.get(name)
    if (sets === undefined) {
      sets = []
      draft.exercises.set(name, sets)
    }
    const weight = weightKey === null ? 0 : toNumber(cellByName(row, columns, weightKey))
    const reps = toNumber(cellByName(row, columns, 'reps'))
    // A row with neither weight nor reps carries no strength information —
    // typically a duration-only entry (plank, treadmill) whose real payload is
    // in `duration_seconds` or `distance_miles`. Importing it as {0, 0} would
    // plant a zero-weight point on the progress chart and show "0 × 0" as the
    // previous set. Bodyweight work with a real rep count still imports, at
    // weight 0, which is correct.
    if (weight <= 0 && reps <= 0) {
      skippedUnusable += 1
      continue
    }
    sets.push({ weight, reps })
  }

  const sessions: Session[] = []
  for (const draft of drafts.values()) {
    const exercises: SessionExercise[] = []
    for (const [name, sets] of draft.exercises) {
      if (sets.length > 0) exercises.push({ name, sets })
    }
    // A workout whose every row was a warmup leaves nothing to log.
    if (exercises.length === 0) continue

    sessions.push({
      id: draft.id,
      startedAt: draft.startedAt,
      date: draft.date,
      letter: draft.letter,
      // Rounded, because the exporter writes `start + minutes * 60000` and
      // renders both ends to the minute. Clamped so an export with end before
      // start can't produce negative minutes.
      minutes:
        draft.endEpoch === null
          ? 0
          : Math.max(0, Math.round((draft.endEpoch - draft.startedAt) / 60000)),
      source: draft.source,
      unit,
      exercises,
    })
  }

  sessions.sort((a, b) => b.startedAt - a.startedAt)
  return { sessions, unit, rowsRead, skippedSetType, skippedUnusable }
}
