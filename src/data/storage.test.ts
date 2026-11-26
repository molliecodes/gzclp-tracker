// Must come before anything that pulls in Dexie: the vitest environment is
// `node`, which has no `indexedDB` global.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDb, type GzclpDb } from './db'
import { createStorage, type DexieStorage } from './storage'
import type { ActiveWorkout, Program, Session, Settings } from '../types'

// fake-indexeddb state is process-global, so every test gets its own database
// name and deletes it afterwards.
let counter = 0
let db: GzclpDb
let storage: DexieStorage

beforeEach(() => {
  counter += 1
  db = createDb(`gzclp-test-${Date.now()}-${counter}`)
  storage = createStorage(db)
})

afterEach(async () => {
  await db.delete()
})

// Synthetic fixtures: invented names, round weights.

function program(overrides: Partial<Program> = {}): Program {
  const exercise = {
    id: 'ex-1',
    name: 'Test Squat (Barbell)',
    tier: 1 as const,
    weight: 100,
    stage: 0 as const,
    increment: 5,
    restSeconds: 120,
  }
  return {
    unit: 'lb',
    order: ['A', 'B', 'C', 'D'],
    workouts: { A: [exercise], B: [], C: [], D: [] },
    last: null,
    lastDate: null,
    updatedAt: 1,
    ...overrides,
  }
}

function settings(overrides: Partial<Settings> = {}): Settings {
  return {
    userName: 'Tester',
    unit: 'lb',
    soundEnabled: true,
    coach: { name: 'Coach', body: 'mint', band: 'teal' },
    pepTalkEnabled: false,
    ...overrides,
  }
}

function active(overrides: Partial<ActiveWorkout> = {}): ActiveWorkout {
  return {
    letter: 'A',
    startedAt: 1_000,
    updatedAt: 2_000,
    rest: null,
    exercises: [
      {
        id: 'ex-1',
        name: 'Test Squat (Barbell)',
        tier: 1,
        stage: 0,
        prescribedWeight: 100,
        restSeconds: 120,
        previous: null,
        sets: [
          {
            id: 'set-1',
            prescribedWeight: 100,
            targetReps: 3,
            weight: '100',
            reps: '3',
            isAmrap: false,
            isPrescribed: true,
            done: true,
          },
        ],
      },
    ],
    ...overrides,
  }
}

function session(id: string, startedAt: number, overrides: Partial<Session> = {}): Session {
  return {
    id,
    startedAt,
    date: '2030-01-01T18:00',
    letter: 'A',
    minutes: 60,
    source: 'app',
    unit: 'lb',
    exercises: [{ name: 'Test Squat (Barbell)', sets: [{ weight: 100, reps: 3 }] }],
    ...overrides,
  }
}

describe('hydrate', () => {
  it('returns nulls and an empty list on an empty database rather than throwing', async () => {
    await expect(storage.hydrate()).resolves.toEqual({
      program: null,
      settings: null,
      active: null,
      sessions: [],
    })
  })

  it('returns all four slices from one await', async () => {
    await storage.saveProgram(program({ last: 'B', lastDate: '2030-01-02T09:00' }))
    await storage.saveSettings(settings({ userName: 'Tester' }))
    await storage.saveActive(active())
    await storage.putSessions([session('s-1', 100), session('s-2', 200)])

    const state = await storage.hydrate()
    expect(state.program?.last).toBe('B')
    expect(state.settings?.userName).toBe('Tester')
    expect(state.active?.letter).toBe('A')
    // Newest first, same as listSessions.
    expect(state.sessions.map((s) => s.id)).toEqual(['s-2', 's-1'])
  })

  it('round-trips the nested active workout, not a flattened copy', async () => {
    await storage.saveActive(active())
    const { active: loaded } = await storage.hydrate()
    expect(loaded?.exercises[0]?.sets[0]?.id).toBe('set-1')
    expect(loaded?.exercises[0]?.sets[0]?.weight).toBe('100')
  })
})

describe('saveActive', () => {
  it('clears the in-progress workout when given null', async () => {
    await storage.saveActive(active())
    expect((await storage.hydrate()).active).not.toBeNull()

    await storage.saveActive(null)
    expect((await storage.hydrate()).active).toBeNull()
  })
})

describe('saveProgram / saveSettings', () => {
  it('replaces the singleton rather than accumulating rows', async () => {
    await storage.saveProgram(program({ updatedAt: 1 }))
    await storage.saveProgram(program({ updatedAt: 2 }))
    expect(await db.singletons.count()).toBe(1)
    expect((await storage.hydrate()).program?.updatedAt).toBe(2)
  })

  it('keeps settings and program independent', async () => {
    await storage.saveSettings(settings({ unit: 'kg' }))
    expect((await storage.hydrate()).program).toBeNull()
    await storage.saveProgram(program())
    expect((await storage.hydrate()).settings?.unit).toBe('kg')
  })
})

describe('putSession / putSessions', () => {
  it('upserts by id instead of appending (B1)', async () => {
    await storage.putSession(session('s-1', 100, { minutes: 60 }))
    await storage.putSession(session('s-1', 100, { minutes: 75 }))

    const all = await storage.listSessions()
    expect(all).toHaveLength(1)
    expect(all[0]?.minutes).toBe(75)
  })

  it('upserts a batch, replacing the rows that already exist', async () => {
    await storage.putSessions([session('s-1', 100), session('s-2', 200)])
    await storage.putSessions([
      session('s-2', 200, { minutes: 45 }),
      session('s-3', 300),
    ])

    const all = await storage.listSessions()
    expect(all.map((s) => s.id)).toEqual(['s-3', 's-2', 's-1'])
    expect(all.find((s) => s.id === 's-2')?.minutes).toBe(45)
  })

  it('accepts an empty batch', async () => {
    await expect(storage.putSessions([])).resolves.toBeUndefined()
    expect(await storage.listSessions()).toEqual([])
  })
})

describe('listSessions', () => {
  it('returns newest first by startedAt', async () => {
    await storage.putSessions([
      session('old', 1_000),
      session('newest', 3_000),
      session('middle', 2_000),
    ])
    expect((await storage.listSessions()).map((s) => s.id)).toEqual([
      'newest',
      'middle',
      'old',
    ])
  })

  it('honours the limit, keeping the newest', async () => {
    await storage.putSessions([
      session('a', 1_000),
      session('b', 2_000),
      session('c', 3_000),
    ])
    expect((await storage.listSessions(2)).map((s) => s.id)).toEqual(['c', 'b'])
    expect(await storage.listSessions(0)).toEqual([])
  })
})

describe('deleteSession', () => {
  it('removes one session and leaves the rest', async () => {
    await storage.putSessions([session('s-1', 100), session('s-2', 200)])
    await storage.deleteSession('s-1')
    expect((await storage.listSessions()).map((s) => s.id)).toEqual(['s-2'])
  })

  it('is a no-op for an unknown id', async () => {
    await storage.putSession(session('s-1', 100))
    await expect(storage.deleteSession('nope')).resolves.toBeUndefined()
    expect(await storage.listSessions()).toHaveLength(1)
  })
})

describe('clear', () => {
  it('wipes singletons and sessions', async () => {
    await storage.saveProgram(program())
    await storage.saveSettings(settings())
    await storage.saveActive(active())
    await storage.putSessions([session('s-1', 100), session('s-2', 200)])

    await storage.clear()

    await expect(storage.hydrate()).resolves.toEqual({
      program: null,
      settings: null,
      active: null,
      sessions: [],
    })
  })
})
