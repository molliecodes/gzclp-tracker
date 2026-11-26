import { describe, expect, it } from 'vitest'
import { allSessions, bestBefore, exNames, homeStats, moodNow, newBests, prevSets } from './stats'
import type { Program, Session } from '../types'

const DAY_MS = 24 * 60 * 60 * 1000

function session(overrides: Partial<Session> & { id: string; startedAt: number }): Session {
  return {
    date: new Date(overrides.startedAt).toISOString(),
    letter: 'A',
    minutes: 50,
    source: 'app',
    unit: 'lb',
    exercises: [],
    ...overrides,
  }
}

describe('allSessions', () => {
  it('sorts sessions newest-first without mutating the input array', () => {
    const input: Session[] = [
      session({ id: 's1', startedAt: 1000 }),
      session({ id: 's2', startedAt: 3000 }),
      session({ id: 's3', startedAt: 2000 }),
    ]
    const sorted = allSessions(input)
    expect(sorted.map((s) => s.id)).toEqual(['s2', 's3', 's1'])
    expect(input.map((s) => s.id)).toEqual(['s1', 's2', 's3']) // unchanged
  })

  // Deliberately does not dedupe by id: NOTES B1 puts idempotency at the
  // storage layer's upsert, not here. If the caller hands in a duplicate id,
  // both copies survive the sort.
  it('does not dedupe duplicate ids (that is the storage layer upsert, not this)', () => {
    const input: Session[] = [session({ id: 'dup', startedAt: 1000 }), session({ id: 'dup', startedAt: 1000 })]
    expect(allSessions(input)).toHaveLength(2)
  })
})

describe('prevSets', () => {
  it('finds the most recent sets for an exercise at a given letter', () => {
    const sessions: Session[] = [
      session({
        id: 's1',
        startedAt: 1000,
        letter: 'A',
        exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 100, reps: 3 }] }],
      }),
      session({
        id: 's2',
        startedAt: 2000,
        letter: 'A',
        exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 105, reps: 3 }] }],
      }),
    ]
    expect(prevSets(sessions, 'A', 'Squat (Barbell)')).toEqual([{ weight: 105, reps: 3 }])
  })

  it('skips sessions at a different letter and keeps scanning older ones', () => {
    const sessions: Session[] = [
      session({ id: 's1', startedAt: 3000, letter: 'B', exercises: [{ name: 'X', sets: [{ weight: 1, reps: 1 }] }] }),
      session({ id: 's2', startedAt: 2000, letter: 'A', exercises: [{ name: 'X', sets: [{ weight: 2, reps: 2 }] }] }),
    ]
    expect(prevSets(sessions, 'A', 'X')).toEqual([{ weight: 2, reps: 2 }])
  })

  it('is an exact-string match: does not fuzzy-match on case or substring', () => {
    const sessions: Session[] = [
      session({
        id: 's1',
        startedAt: 1000,
        letter: 'A',
        exercises: [{ name: 'squat (barbell)', sets: [{ weight: 1, reps: 1 }] }],
      }),
    ]
    expect(prevSets(sessions, 'A', 'Squat (Barbell)')).toBeNull()
  })

  it('returns null when the exercise has never been logged at that letter', () => {
    expect(prevSets([], 'A', 'Squat (Barbell)')).toBeNull()
  })
})

describe('bestBefore', () => {
  it('returns 0 with no history', () => {
    expect(bestBefore([], 'Squat (Barbell)', Date.now(), 'lb')).toBe(0)
  })

  it('finds the max weight across all sessions strictly before ts, any letter', () => {
    const sessions: Session[] = [
      session({
        id: 's1',
        startedAt: 1000,
        letter: 'A',
        exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 100, reps: 5 }] }],
      }),
      session({
        id: 's2',
        startedAt: 2000,
        letter: 'C',
        exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 120, reps: 3 }, { weight: 110, reps: 5 }] }],
      }),
    ]
    expect(bestBefore(sessions, 'Squat (Barbell)', 3000, 'lb')).toBe(120)
  })

  it('excludes sessions at or after ts', () => {
    const sessions: Session[] = [
      session({
        id: 's1',
        startedAt: 2000,
        exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 200, reps: 1 }] }],
      }),
    ]
    expect(bestBefore(sessions, 'Squat (Barbell)', 2000, 'lb')).toBe(0)
    expect(bestBefore(sessions, 'Squat (Barbell)', 2001, 'lb')).toBe(200)
  })
})

describe('newBests', () => {
  it('flags an exercise whose top set beats its prior best', () => {
    const prior = session({
      id: 's1',
      startedAt: 1000,
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 100, reps: 3 }] }],
    })
    const latest = session({
      id: 's2',
      startedAt: 2000,
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 105, reps: 3 }] }],
    })
    expect(newBests([prior], latest)).toEqual([{ name: 'Squat (Barbell)', weight: 105 }])
  })

  it('does NOT flag a first-ever lift of a brand-new exercise (no prior to beat)', () => {
    const latest = session({
      id: 's1',
      startedAt: 1000,
      exercises: [{ name: 'Brand New Exercise', sets: [{ weight: 50, reps: 10 }] }],
    })
    expect(newBests([], latest)).toEqual([])
  })

  it('does not flag an exercise that did not beat its prior best', () => {
    const prior = session({
      id: 's1',
      startedAt: 1000,
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 110, reps: 3 }] }],
    })
    const latest = session({
      id: 's2',
      startedAt: 2000,
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 105, reps: 3 }] }],
    })
    expect(newBests([prior], latest)).toEqual([])
  })

  it('is safe whether or not `sessions` already includes the session being checked', () => {
    const prior = session({
      id: 's1',
      startedAt: 1000,
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 100, reps: 3 }] }],
    })
    const latest = session({
      id: 's2',
      startedAt: 2000,
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 105, reps: 3 }] }],
    })
    // same-ts self-inclusion must not make the session beat its own best
    expect(newBests([prior, latest], latest)).toEqual([{ name: 'Squat (Barbell)', weight: 105 }])
  })
})

describe('exNames', () => {
  it('sorts by descending frequency', () => {
    const sessions: Session[] = [
      session({ id: 's1', startedAt: 1000, exercises: [{ name: 'A', sets: [] }, { name: 'B', sets: [] }] }),
      session({ id: 's2', startedAt: 2000, exercises: [{ name: 'A', sets: [] }] }),
      session({ id: 's3', startedAt: 3000, exercises: [{ name: 'A', sets: [] }, { name: 'B', sets: [] }, { name: 'C', sets: [] }] }),
    ]
    expect(exNames(sessions)).toEqual(['A', 'B', 'C'])
  })

  it('returns an empty list with no history', () => {
    expect(exNames([])).toEqual([])
  })
})

describe('homeStats', () => {
  const now = 100 * DAY_MS

  it('counts sessions strictly within 7 days as "this week"', () => {
    const sessions: Session[] = [
      session({ id: 's1', startedAt: now - 1 * DAY_MS }),
      session({ id: 's2', startedAt: now - 6 * DAY_MS }),
      session({ id: 's3', startedAt: now - 8 * DAY_MS }),
    ]
    expect(homeStats(sessions, now).thisWeek).toBe(2)
  })

  it('excludes a session exactly 7 days old (strict >, boundary)', () => {
    const sessions: Session[] = [session({ id: 's1', startedAt: now - 7 * DAY_MS })]
    expect(homeStats(sessions, now).thisWeek).toBe(0)
  })

  it('counts sessions strictly within 30 days as "last30Days"', () => {
    const sessions: Session[] = [
      session({ id: 's1', startedAt: now - 10 * DAY_MS }),
      session({ id: 's2', startedAt: now - 29 * DAY_MS }),
      session({ id: 's3', startedAt: now - 31 * DAY_MS }),
    ]
    expect(homeStats(sessions, now).last30Days).toBe(2)
  })

  it('counts every session as allTime', () => {
    const sessions: Session[] = [
      session({ id: 's1', startedAt: now - 1000 * DAY_MS }),
      session({ id: 's2', startedAt: now - 1 * DAY_MS }),
    ]
    expect(homeStats(sessions, now).allTime).toBe(2)
  })
})

function program(overrides: Partial<Program> = {}): Program {
  return {
    unit: 'lb',
    order: ['A', 'B', 'C', 'D'],
    workouts: { A: [], B: [], C: [], D: [] },
    last: 'A',
    lastDate: null,
    updatedAt: 0,
    ...overrides,
  }
}

describe('moodNow', () => {
  const now = 100 * DAY_MS

  it('is "party" within 12h of the last session, naming a new best if there is one', () => {
    const prior = session({
      id: 's0',
      startedAt: now - 20 * DAY_MS,
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 100, reps: 3 }] }],
    })
    const last = session({
      id: 's1',
      startedAt: now - 1 * 60 * 60 * 1000, // 1h ago
      letter: 'B',
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 105, reps: 3 }] }],
    })
    const mood = moodNow([prior, last], program(), 'lb', now)
    expect(mood.mood).toBe('party')
    expect(mood.text).toContain('Squat')
    expect(mood.text).toContain('105')
  })

  // NOTES §4 B2: a unit switch doesn't rewrite stored history, so a
  // session's weights stay in whatever unit *that session* was recorded
  // in, even if the program/display unit has since changed.
  it('labels the "party" new-best weight with the SESSION\'s unit, not the display unit (NOTES §4 B2)', () => {
    const prior = session({
      id: 's0',
      startedAt: now - 20 * DAY_MS,
      unit: 'kg',
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 45, reps: 3 }] }],
    })
    const last = session({
      id: 's1',
      startedAt: now - 1 * 60 * 60 * 1000,
      letter: 'B',
      unit: 'kg', // this session was recorded in kg...
      exercises: [{ name: 'Squat (Barbell)', sets: [{ weight: 50, reps: 3 }] }],
    })
    // ...even though the program/display unit (passed to moodNow) is lb.
    const mood = moodNow([prior, last], program({ unit: 'lb' }), 'lb', now)
    expect(mood.mood).toBe('party')
    expect(mood.text).toBe('New best: Squat 50 kg!')
  })

  it('is "party" with a generic message when the last session set no new best', () => {
    const last = session({
      id: 's1',
      startedAt: now - 1 * 60 * 60 * 1000,
      letter: 'B',
      exercises: [{ name: 'Goblet Squat', sets: [{ weight: 20, reps: 15 }] }],
    })
    const mood = moodNow([last], program(), 'lb', now)
    expect(mood.mood).toBe('party')
    expect(mood.text).toBe('Workout B logged — party time!')
  })

  it('is "sleepy" when the last session was more than 4 days ago', () => {
    const last = session({ id: 's1', startedAt: now - 5 * DAY_MS })
    const mood = moodNow([last], program(), 'lb', now)
    expect(mood.mood).toBe('sleepy')
    expect(mood.text).toBe('5 days since your last lift… zzz')
  })

  it('is NOT "sleepy" at exactly 4 days (strict >, boundary)', () => {
    const last = session({ id: 's1', startedAt: now - 4 * DAY_MS })
    const mood = moodNow([last], program(), 'lb', now)
    expect(mood.mood).not.toBe('sleepy')
  })

  it('is "fired" when the next workout\'s T1 lift is prescribed above its all-time best', () => {
    const last = session({ id: 's1', startedAt: now - 2 * DAY_MS, letter: 'A' })
    const priorBest = session({
      id: 's0',
      startedAt: now - 10 * DAY_MS,
      letter: 'B',
      exercises: [{ name: 'Overhead Press (Barbell)', sets: [{ weight: 50, reps: 3 }] }],
    })
    const p = program({
      last: 'A',
      workouts: {
        A: [],
        B: [{ id: 'b1', name: 'Overhead Press (Barbell)', tier: 1, weight: 55, stage: 0, increment: 5, restSeconds: 180 }],
        C: [],
        D: [],
      },
    })
    const mood = moodNow([last, priorBest], p, 'lb', now)
    expect(mood.mood).toBe('fired')
    expect(mood.text).toContain('Overhead Press')
    expect(mood.text).toContain('55')
  })

  it('is "happy" with no history and no PR on deck', () => {
    const mood = moodNow([], program(), 'lb', now)
    expect(mood).toEqual({ mood: 'happy', text: 'Ready when you are' })
  })

  it('is NOT "fired" when the next T1 weight does not exceed the all-time best', () => {
    const last = session({ id: 's1', startedAt: now - 2 * DAY_MS, letter: 'A' })
    const priorBest = session({
      id: 's0',
      startedAt: now - 10 * DAY_MS,
      letter: 'B',
      exercises: [{ name: 'Overhead Press (Barbell)', sets: [{ weight: 60, reps: 3 }] }],
    })
    const p = program({
      last: 'A',
      workouts: {
        A: [],
        B: [{ id: 'b1', name: 'Overhead Press (Barbell)', tier: 1, weight: 55, stage: 0, increment: 5, restSeconds: 180 }],
        C: [],
        D: [],
      },
    })
    const mood = moodNow([last, priorBest], p, 'lb', now)
    expect(mood.mood).toBe('happy')
  })
})

describe('bestBefore across mixed-unit history', () => {
  // Reachable two ways: importing a kg Hevy export, or switching units —
  // history is never rewritten (NOTES §4 B2), so both units can coexist.
  // Without normalisation, a 100 kg session would rank below a 150 lb one.
  const sessions: Session[] = [
    session({
      id: 'lb',
      startedAt: 1000,
      unit: 'lb',
      exercises: [{ name: 'Press', sets: [{ weight: 150, reps: 3 }] }],
    }),
    session({
      id: 'kg',
      startedAt: 2000,
      unit: 'kg',
      exercises: [{ name: 'Press', sets: [{ weight: 100, reps: 3 }] }],
    }),
  ]

  it('converts each session into the requested unit before comparing', () => {
    // 100 kg ≈ 220.5 lb, so the kg session is the real best.
    expect(bestBefore(sessions, 'Press', 3000, 'lb')).toBeCloseTo(220.46, 1)
    expect(bestBefore(sessions, 'Press', 3000, 'kg')).toBe(100)
  })

  it('reports a new best in the new session\'s own unit', () => {
    const latest = session({
      id: 'next',
      startedAt: 3000,
      unit: 'kg',
      exercises: [{ name: 'Press', sets: [{ weight: 105, reps: 3 }] }],
    })
    expect(newBests(sessions, latest)).toEqual([{ name: 'Press', weight: 105 }])
  })

  it('does not report a new best that only looks bigger because of units', () => {
    // 160 lb < 100 kg, so this is not a best despite the larger number.
    const latest = session({
      id: 'next',
      startedAt: 3000,
      unit: 'lb',
      exercises: [{ name: 'Press', sets: [{ weight: 160, reps: 3 }] }],
    })
    expect(newBests(sessions, latest)).toEqual([])
  })
})
