import { describe, expect, it } from 'vitest'
import { programCsv, workoutsCsv } from './export'
import { parseHevyCsv } from './hevy'
import { parseProgramCsv } from './program'
import { tokenizeCsv } from './tokenize'
import { appSessionId } from '../sessionId'
import type { Program, Session } from '../../types'

function program(overrides: Partial<Program> = {}): Program {
  return {
    unit: 'lb',
    order: ['A', 'B', 'C', 'D'],
    workouts: {
      A: [
        { id: 'A1', name: 'Test Squat (Barbell)', tier: 1, weight: 150, stage: 0, increment: 5, restSeconds: 180 },
        {
          id: 'A2',
          name: 'Test Bench Press (Barbell)',
          tier: 2,
          weight: 100,
          stage: 1,
          increment: 5,
          restSeconds: 150,
          base: 95,
        },
        { id: 'A3', name: 'Test Accessory (Machine)', tier: 3, weight: 40, stage: 0, increment: 5, restSeconds: 75 },
      ],
      B: [],
      C: [],
      D: [],
    },
    last: 'A',
    lastDate: '2026-11-20T18:00',
    updatedAt: 0,
    ...overrides,
  }
}

describe('programCsv', () => {
  it('writes the header, one row per exercise, then the trailing last_completed line', () => {
    const text = programCsv(program())
    const rows = tokenizeCsv(text)
    expect(rows[0]).toEqual([
      'workout', 'order', 'exercise', 'tier', 'next_weight_lbs', 'stage', 'add_lbs', 'rest_sec', 't2_reset_base_lbs',
    ])
    expect(rows[1]).toEqual(['A', '1', 'Test Squat (Barbell)', 'T1', '150', '5x3+', '5', '180', ''])
    expect(rows[2]).toEqual(['A', '2', 'Test Bench Press (Barbell)', 'T2', '100', '3x8', '5', '150', '95'])
    expect(rows[3]).toEqual(['A', '3', 'Test Accessory (Machine)', 'T3', '40', '3x15+', '5', '75', ''])
    expect(rows[rows.length - 1]).toEqual(['last_completed', 'A', '2026-11-20T18:00'])
  })

  it('omits the last_completed line entirely when nothing has been completed', () => {
    const text = programCsv(program({ last: null, lastDate: null }))
    expect(text).not.toContain('last_completed')
  })

  it('uses the kg-suffixed headers when the program is stored in kg', () => {
    const text = programCsv(program({ unit: 'kg' }))
    const rows = tokenizeCsv(text)
    expect(rows[0]).toEqual([
      'workout', 'order', 'exercise', 'tier', 'next_weight_kg', 'stage', 'add_kg', 'rest_sec', 't2_reset_base_kg',
    ])
  })

  it('exports a T2 base of exactly 0 as blank, same as undefined (the ||-zero trap, in reverse)', () => {
    const p = program()
    const a2 = p.workouts.A[1]
    if (a2 === undefined) throw new Error('fixture missing A2')
    a2.base = 0
    const rows = tokenizeCsv(programCsv(p))
    expect(rows[2]?.[8]).toBe('')
  })
})

const sessions: Session[] = [
  {
    id: appSessionId(1000 * 60_000),
    startedAt: 1000 * 60_000,
    date: '2026-11-20T08:00',
    letter: 'A',
    minutes: 50,
    source: 'app',
    unit: 'lb',
    exercises: [{ name: 'Test Squat (Barbell)', sets: [{ weight: 150, reps: 3 }, { weight: 150, reps: 3 }] }],
  },
  {
    id: 'hevy:x',
    startedAt: 2000 * 60_000,
    date: '2026-11-22T09:00',
    letter: '-',
    minutes: 40,
    source: 'hevy',
    unit: 'lb',
    exercises: [{ name: 'Other Lift', sets: [{ weight: 60, reps: 10 }] }],
  },
]

describe('workoutsCsv', () => {
  it('writes one row per set, oldest session first, with the right titles and source', () => {
    const rows = tokenizeCsv(workoutsCsv(sessions))
    expect(rows[0]).toEqual([
      'title', 'start_time', 'end_time', 'description', 'exercise_title', 'superset_id',
      'exercise_notes', 'set_index', 'set_type', 'weight_lbs', 'reps', 'distance_miles',
      'duration_seconds', 'rpe', 'source',
    ])
    // Oldest (Gzclp A) first, even though `sessions` above is newest-first-ish by index.
    expect(rows[1]?.[0]).toBe('Gzclp A')
    expect(rows[1]?.[14]).toBe('app')
    expect(rows[3]?.[0]).toBe('Other workout')
    expect(rows[3]?.[14]).toBe('hevy')
  })

  it('labels the weight column weight_kg when any session is in kg', () => {
    const rows = tokenizeCsv(
      workoutsCsv([{ ...sessions[0]!, unit: 'kg' }]),
    )
    expect(rows[0]?.[9]).toBe('weight_kg')
  })
})

describe('round trip: program', () => {
  it('re-imports through parseProgramCsv with every field intact', () => {
    const p = program()
    const text = programCsv(p)
    const raw = parseProgramCsv(text)
    expect(raw.unit).toBe('lb')
    expect(raw.last).toBe('A')
    expect(raw.lastDate).toBe('2026-11-20T18:00')
    expect(raw.rows).toHaveLength(3)
    const squat = raw.rows[0]
    expect(squat?.name).toBe('Test Squat (Barbell)')
    expect(squat?.tier).toBe('T1')
    expect(squat?.weight).toBe(150)
    expect(squat?.stage).toBe('5x3+')
    expect(squat?.increment).toBe(5)
    expect(squat?.restSeconds).toBe(180)
    const bench = raw.rows[1]
    expect(bench?.base).toBe(95)
    const accessory = raw.rows[2]
    expect(accessory?.base).toBeUndefined()
  })
})

describe('round trip: workouts', () => {
  it('re-imports through parseHevyCsv with sets, letter, source and minutes intact', () => {
    const text = workoutsCsv(sessions)
    const result = parseHevyCsv(text)
    expect(result.sessions).toHaveLength(2)
    const byLetter = new Map(result.sessions.map((s) => [s.letter, s]))
    const a = byLetter.get('A')
    expect(a?.source).toBe('app')
    expect(a?.id).toBe(appSessionId(1000 * 60_000))
    expect(a?.minutes).toBe(50)
    expect(a?.exercises[0]?.sets).toEqual([{ weight: 150, reps: 3 }, { weight: 150, reps: 3 }])
    const other = byLetter.get('-')
    expect(other?.source).toBe('hevy')
    expect(other?.exercises[0]?.sets).toEqual([{ weight: 60, reps: 10 }])
  })
})

describe('mixed-unit history export', () => {
  function sess(id: string, unit: 'lb' | 'kg', weight: number): Session {
    return {
      id,
      startedAt: new Date(2030, 2, 1, 10, 0).getTime(),
      date: '2030-03-01T10:00',
      letter: 'A',
      minutes: 60,
      source: 'app',
      unit,
      exercises: [{ name: 'Test Lift', sets: [{ weight, reps: 5 }] }],
    }
  }

  // A file carries one weight column, so one unit has to be chosen. Emitting
  // the other sessions' raw numbers under that label would produce a file
  // that is wrong and re-imports wrong.
  it('converts every session into the single header unit', () => {
    const csv = workoutsCsv([sess('a', 'kg', 100), sess('b', 'lb', 220.46)])
    // Tokenised, not split on commas: the date columns are quoted and contain
    // commas, which is the trap NOTES §7 calls out.
    const rows = tokenizeCsv(csv).filter((r) => r.length > 1)
    const header = rows[0]
    expect(header).toBeDefined()
    expect(header).toContain('weight_kg')
    expect(header).not.toContain('weight_lbs')
    const weightCol = header?.indexOf('weight_kg') ?? -1
    expect(weightCol).toBeGreaterThan(-1)
    // Both rows should now read ~100 kg, not one 100 and one 220.46.
    const weights = rows.slice(1).map((r) => Number(r[weightCol]))
    expect(weights).toHaveLength(2)
    for (const w of weights) expect(w).toBeCloseTo(100, 1)
  })

  it('is a no-op for a single-unit history', () => {
    const csv = workoutsCsv([sess('a', 'lb', 185), sess('b', 'lb', 190)])
    expect(csv).toContain('weight_lbs')
    expect(csv).toContain('185')
    expect(csv).toContain('190')
  })
})
