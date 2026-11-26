// fake-indexeddb must be installed before Dexie is imported: the vitest
// environment is `node`, so there is no `indexedDB` global otherwise.
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { hevySessionId, letterFromTitle, parseHevyCsv, parseHevyDate } from './hevy'
import { createDb } from '../db'
import { createStorage } from '../storage'

// All CSV below is synthetic: invented exercise names, round weights, dates in
// 2030. Nothing is copied from the owner's real export.

const HEADER =
  'title,start_time,end_time,description,exercise_title,superset_id,' +
  'exercise_notes,set_index,set_type,weight_lbs,reps,distance_miles,' +
  'duration_seconds,rpe,source'

interface RowOverrides {
  title?: string
  start?: string
  end?: string
  exercise?: string
  setIndex?: number
  setType?: string
  weight?: string
  reps?: string
}

/** Build one Hevy-shaped row, quoting the comma-bearing date cells. */
function row(o: RowOverrides): string {
  const cells = [
    o.title ?? 'Gzclp A',
    `"${o.start ?? '01 Jan 2030, 18:00'}"`,
    `"${o.end ?? '01 Jan 2030, 19:00'}"`,
    '',
    o.exercise ?? 'Test Squat (Barbell)',
    '',
    '',
    String(o.setIndex ?? 0),
    o.setType ?? 'normal',
    o.weight ?? '100',
    o.reps ?? '5',
    '',
    '',
    '',
    'hevy',
  ]
  return cells.join(',')
}

function file(rows: string[], header: string = HEADER): string {
  return `${header}\n${rows.join('\n')}\n`
}

describe('parseHevyDate', () => {
  it('reads the Hevy format as local time', () => {
    const parsed = parseHevyDate('16 Mar 2030, 17:36')
    expect(parsed?.iso).toBe('2030-03-16T17:36')
    expect(new Date(parsed?.epoch ?? 0).getHours()).toBe(17)
  })

  it('does not shift an evening workout to the next day', () => {
    // A UTC `toISOString()` would render 23:30 local as the following date in
    // any timezone west of UTC. This is the bug NOTES §1 calls out.
    expect(parseHevyDate('31 Dec 2030, 23:30')?.iso).toBe('2030-12-31T23:30')
  })

  it('accepts an ISO timestamp too', () => {
    expect(parseHevyDate('2030-03-16T17:36')?.iso).toBe('2030-03-16T17:36')
    expect(parseHevyDate('2030-03-16 17:36:00')?.iso).toBe('2030-03-16T17:36')
  })

  it('returns null for blanks and junk', () => {
    expect(parseHevyDate('')).toBeNull()
    expect(parseHevyDate('sometime last week')).toBeNull()
    expect(parseHevyDate('16 Xyz 2030, 17:36')).toBeNull()
  })
})

describe('letterFromTitle', () => {
  it('maps Gzclp A..D case-insensitively', () => {
    expect(letterFromTitle('Gzclp A')).toBe('A')
    expect(letterFromTitle('gzclp b')).toBe('B')
    expect(letterFromTitle('GZCLP c')).toBe('C')
    expect(letterFromTitle('  Gzclp D  ')).toBe('D')
  })

  it("maps anything else to '-'", () => {
    expect(letterFromTitle('Other workout')).toBe('-')
    expect(letterFromTitle('Gzclp E')).toBe('-')
    expect(letterFromTitle('Morning Cardio')).toBe('-')
    expect(letterFromTitle('')).toBe('-')
  })
})

describe('parseHevyCsv', () => {
  it('round-trips a small export', () => {
    const csv = file([
      row({ exercise: 'Test Squat (Barbell)', setIndex: 0, weight: '100', reps: '3' }),
      row({ exercise: 'Test Squat (Barbell)', setIndex: 1, weight: '100', reps: '3' }),
      row({ exercise: 'Test Row (Machine)', setIndex: 0, weight: '50', reps: '10' }),
    ])
    const { sessions, unit } = parseHevyCsv(csv)

    expect(sessions).toHaveLength(1)
    const session = sessions[0]
    expect(unit).toBe('lb')
    expect(session?.letter).toBe('A')
    expect(session?.source).toBe('hevy')
    expect(session?.unit).toBe('lb')
    expect(session?.date).toBe('2030-01-01T18:00')
    expect(session?.minutes).toBe(60)
    expect(session?.exercises).toEqual([
      {
        name: 'Test Squat (Barbell)',
        sets: [
          { weight: 100, reps: 3 },
          { weight: 100, reps: 3 },
        ],
      },
      { name: 'Test Row (Machine)', sets: [{ weight: 50, reps: 10 }] },
    ])
  })

  it('maps titles to letters and keeps non-program workouts', () => {
    const csv = file([
      row({ title: 'Gzclp A', start: '01 Jan 2030, 08:00', end: '01 Jan 2030, 09:00' }),
      row({ title: 'gzclp d', start: '02 Jan 2030, 08:00', end: '02 Jan 2030, 09:00' }),
      row({ title: 'Other workout', start: '03 Jan 2030, 08:00', end: '03 Jan 2030, 08:45' }),
    ])
    const { sessions } = parseHevyCsv(csv)
    // Newest first.
    expect(sessions.map((s) => s.letter)).toEqual(['-', 'D', 'A'])
    expect(sessions[0]?.minutes).toBe(45)
  })

  it('skips warmup, dropset and failure sets', () => {
    const csv = file([
      row({ setType: 'warmup', setIndex: 0, weight: '45', reps: '10' }),
      row({ setType: 'Dropset', setIndex: 1, weight: '60', reps: '8' }),
      row({ setType: 'failure', setIndex: 2, weight: '70', reps: '6' }),
      row({ setType: 'normal', setIndex: 3, weight: '100', reps: '3' }),
      row({ setType: '', setIndex: 4, weight: '100', reps: '3' }),
    ])
    const { sessions, skippedSetType, rowsRead } = parseHevyCsv(csv)

    expect(rowsRead).toBe(5)
    expect(skippedSetType).toBe(3)
    // A warmup counted as a working set would inflate "previous" and the
    // chart's heaviest-set line.
    expect(sessions[0]?.exercises[0]?.sets).toEqual([
      { weight: 100, reps: 3 },
      { weight: 100, reps: 3 },
    ])
  })

  it('drops a session whose every row was a warmup', () => {
    const csv = file([row({ setType: 'warmup' }), row({ setType: 'warmup', setIndex: 1 })])
    expect(parseHevyCsv(csv).sessions).toHaveLength(0)
  })

  // Blank and unparseable weights coerce to 0 so bodyweight work imports with
  // its real rep count. A row with *neither* usable weight nor reps is dropped
  // instead of becoming a {0, 0} set — see the "duration-only rows" test
  // below for why.
  it('coerces an unparseable weight to 0 but keeps the reps', () => {
    const csv = file([
      row({ exercise: 'Test Pull-Up (Bodyweight)', weight: '', reps: '8' }),
      row({ exercise: 'Test Pull-Up (Bodyweight)', setIndex: 1, weight: 'BW', reps: '6' }),
    ])
    const sets = parseHevyCsv(csv).sessions[0]?.exercises[0]?.sets
    expect(sets).toEqual([
      { weight: 0, reps: 8 },
      { weight: 0, reps: 6 },
    ])
  })

  it('skips rows with no exercise_title', () => {
    const csv = file([row({ exercise: '' }), row({ exercise: 'Test Squat (Barbell)' })])
    const { sessions, skippedUnusable } = parseHevyCsv(csv)
    expect(skippedUnusable).toBe(1)
    expect(sessions[0]?.exercises).toHaveLength(1)
  })

  it('skips rows whose start_time cannot be read', () => {
    const csv = file([row({ start: 'who knows' }), row({ setIndex: 1 })])
    const { sessions, skippedUnusable } = parseHevyCsv(csv)
    expect(skippedUnusable).toBe(1)
    expect(sessions).toHaveLength(1)
  })

  it('groups interleaved exercises into one entry at first appearance', () => {
    const csv = file([
      row({ exercise: 'Test Squat (Barbell)', setIndex: 0, weight: '100', reps: '3' }),
      row({ exercise: 'Test Row (Machine)', setIndex: 0, weight: '50', reps: '10' }),
      row({ exercise: 'Test Squat (Barbell)', setIndex: 1, weight: '100', reps: '2' }),
      row({ exercise: 'Test Row (Machine)', setIndex: 1, weight: '50', reps: '9' }),
    ])
    const session = parseHevyCsv(csv).sessions[0]
    expect(session?.exercises.map((e) => e.name)).toEqual([
      'Test Squat (Barbell)',
      'Test Row (Machine)',
    ])
    expect(session?.exercises[0]?.sets.map((s) => s.reps)).toEqual([3, 2])
    expect(session?.exercises[1]?.sets.map((s) => s.reps)).toEqual([10, 9])
  })

  it('separates two workouts with the same title at different times', () => {
    const csv = file([
      row({ title: 'Gzclp A', start: '01 Jan 2030, 08:00', end: '01 Jan 2030, 09:00' }),
      row({ title: 'Gzclp A', start: '08 Jan 2030, 08:00', end: '08 Jan 2030, 09:00' }),
    ])
    const { sessions } = parseHevyCsv(csv)
    expect(sessions).toHaveLength(2)
    expect(new Set(sessions.map((s) => s.id)).size).toBe(2)
  })

  it('separates two differently titled workouts starting in the same minute', () => {
    const csv = file([
      row({ title: 'Gzclp A', start: '01 Jan 2030, 08:00' }),
      row({ title: 'Other workout', start: '01 Jan 2030, 08:00' }),
    ])
    const { sessions } = parseHevyCsv(csv)
    expect(sessions).toHaveLength(2)
    expect(new Set(sessions.map((s) => s.id)).size).toBe(2)
  })

  it('reads weight_kg and sets the unit from the header', () => {
    const kgHeader = HEADER.replace('weight_lbs', 'weight_kg')
    const { sessions, unit } = parseHevyCsv(file([row({ weight: '82.5' })], kgHeader))
    expect(unit).toBe('kg')
    expect(sessions[0]?.unit).toBe('kg')
    expect(sessions[0]?.exercises[0]?.sets[0]?.weight).toBe(82.5)
  })

  it('reads columns by name, not position', () => {
    // Reordered, with an unknown extra column Hevy might add later.
    const header = 'reps,exercise_title,mood,weight_lbs,end_time,start_time,title,set_type'
    const csv =
      `${header}\n` +
      `3,Test Squat (Barbell),great,100,"01 Jan 2030, 19:00","01 Jan 2030, 18:00",Gzclp B,normal\n`
    const session = parseHevyCsv(csv).sessions[0]
    expect(session?.letter).toBe('B')
    expect(session?.minutes).toBe(60)
    expect(session?.exercises[0]?.sets[0]).toEqual({ weight: 100, reps: 3 })
  })

  it('clamps minutes at 0 when end_time precedes start_time', () => {
    const csv = file([row({ start: '01 Jan 2030, 18:00', end: '01 Jan 2030, 17:00' })])
    expect(parseHevyCsv(csv).sessions[0]?.minutes).toBe(0)
  })

  it('uses 0 minutes when end_time is blank or unreadable', () => {
    expect(parseHevyCsv(file([row({ end: '' })])).sessions[0]?.minutes).toBe(0)
  })

  it('returns no sessions for empty or header-only input', () => {
    expect(parseHevyCsv('').sessions).toEqual([])
    expect(parseHevyCsv(`${HEADER}\n`).sessions).toEqual([])
  })

  it('throws when a required column is missing', () => {
    expect(() => parseHevyCsv('title,reps\nGzclp A,5\n')).toThrow(/missing column/i)
  })

  it('survives a file with no weight column at all', () => {
    const header = 'title,start_time,end_time,exercise_title,set_type,reps'
    const csv = `${header}\nGzclp A,"01 Jan 2030, 18:00","01 Jan 2030, 18:30",Test Plank,normal,30\n`
    const { sessions, unit } = parseHevyCsv(csv)
    expect(unit).toBe('lb')
    expect(sessions[0]?.exercises[0]?.sets[0]).toEqual({ weight: 0, reps: 30 })
  })
})

describe('deterministic ids (B1)', () => {
  it('derives the id from (title, start_time) only', () => {
    expect(hevySessionId('Gzclp A', '2030-01-01T18:00')).toBe(
      hevySessionId('  gzclp a  ', '2030-01-01T18:00'),
    )
    expect(hevySessionId('Gzclp A', '2030-01-01T18:00')).not.toBe(
      hevySessionId('Gzclp B', '2030-01-01T18:00'),
    )
    expect(hevySessionId('Gzclp A', '2030-01-01T18:00')).not.toBe(
      hevySessionId('Gzclp A', '2030-01-01T18:01'),
    )
  })

  it('is stable across the Hevy and ISO date formats', () => {
    const csv = file([row({ start: '01 Jan 2030, 18:00' })])
    const iso = file([row({ start: '2030-01-01T18:00' })])
    expect(parseHevyCsv(csv).sessions[0]?.id).toBe(parseHevyCsv(iso).sessions[0]?.id)
  })

  it('parsing the same file twice yields identical ids', () => {
    const csv = file([
      row({ title: 'Gzclp A', start: '01 Jan 2030, 08:00', end: '01 Jan 2030, 09:00' }),
      row({ title: 'Gzclp B', start: '03 Jan 2030, 08:00', end: '03 Jan 2030, 09:00' }),
    ])
    const first = parseHevyCsv(csv).sessions.map((s) => s.id)
    const second = parseHevyCsv(csv).sessions.map((s) => s.id)
    expect(second).toEqual(first)
  })

  it('re-importing the same export through putSessions does not duplicate', async () => {
    const db = createDb(`gzclp-test-reimport-${Date.now()}-${Math.random()}`)
    const storage = createStorage(db)
    try {
      const csv = file([
        row({ title: 'Gzclp A', start: '01 Jan 2030, 08:00', end: '01 Jan 2030, 09:00' }),
        row({ title: 'Gzclp A', start: '01 Jan 2030, 08:00', end: '01 Jan 2030, 09:00', setIndex: 1 }),
        row({ title: 'Gzclp B', start: '03 Jan 2030, 08:00', end: '03 Jan 2030, 09:00' }),
        row({ title: 'Other workout', start: '04 Jan 2030, 08:00', end: '04 Jan 2030, 08:30' }),
      ])

      await storage.putSessions(parseHevyCsv(csv).sessions)
      const afterFirst = await storage.listSessions()
      expect(afterFirst).toHaveLength(3)

      await storage.putSessions(parseHevyCsv(csv).sessions)
      const afterSecond = await storage.listSessions()
      expect(afterSecond).toHaveLength(3)
      expect(afterSecond.map((s) => s.id)).toEqual(afterFirst.map((s) => s.id))
    } finally {
      await db.delete()
    }
  })
})

describe('round-tripping this app\'s own export', () => {
  const header =
    'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps,distance_miles,duration_seconds,rpe,source'

  it('rebuilds the app\'s own session id so a re-import upserts instead of duplicating', () => {
    const csv = [
      header,
      'Gzclp A,"01 Mar 2030, 10:00","01 Mar 2030, 11:00",,Back Squat,,,0,normal,200,5,,,,app',
    ].join('\n')
    const { sessions } = parseHevyCsv(csv)
    const first = sessions[0]
    expect(first).toBeDefined()
    expect(first?.source).toBe('app')
    // Must match what the app mints at finish time: `app:<startedAt>`.
    expect(first?.id).toBe(`app:${first?.startedAt}`)
  })

  it('still treats rows without an app source as imported', () => {
    const csv = [
      header,
      'Gzclp A,"01 Mar 2030, 10:00","01 Mar 2030, 11:00",,Back Squat,,,0,normal,200,5,,,,hevy',
    ].join('\n')
    const { sessions } = parseHevyCsv(csv)
    expect(sessions[0]?.source).toBe('hevy')
    expect(sessions[0]?.id.startsWith('hevy:')).toBe(true)
  })

  it('drops duration-only rows rather than logging them as zero-weight sets', () => {
    const csv = [
      header,
      // A real working set, a bodyweight set with reps, and a plank with
      // neither weight nor reps.
      'Gzclp A,"01 Mar 2030, 10:00","01 Mar 2030, 11:00",,Back Squat,,,0,normal,200,5,,,,hevy',
      'Gzclp A,"01 Mar 2030, 10:00","01 Mar 2030, 11:00",,Pull Up,,,0,normal,,8,,,,hevy',
      'Gzclp A,"01 Mar 2030, 10:00","01 Mar 2030, 11:00",,Plank,,,0,normal,,,,60,,hevy',
    ].join('\n')
    const { sessions, skippedUnusable } = parseHevyCsv(csv)
    const names = sessions[0]?.exercises.map((e) => e.name)
    expect(names).toEqual(['Back Squat', 'Pull Up'])
    // Bodyweight pull-ups keep their reps at weight 0 — that is real data.
    expect(sessions[0]?.exercises[1]?.sets).toEqual([{ weight: 0, reps: 8 }])
    expect(skippedUnusable).toBe(1)
  })
})
