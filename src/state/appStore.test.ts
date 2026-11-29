// Must come before anything that pulls in Dexie: the vitest environment is
// `node`, which has no `indexedDB` global (storage.test.ts shows the pattern).
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDb, type GzclpDb } from '../data/db'
import { createStorage, type DexieStorage } from '../data/storage'
import { createAppStore, type AppStoreEngine } from './appStore'
import { templateExerciseId } from './template'
import { nextLetter } from '../engine/schemes'
import { roundToIncrement, convertWeight, unitMeta } from '../engine/units'
import { parseProgramCsv } from '../data/csv/program'
import { parseHevyCsv } from '../data/csv/hevy'
import { resolveImportedProgram } from './programBuilders'
import type { Program, ProgramExercise, Tier } from '../types'

let counter = 0
let db: GzclpDb
let storage: DexieStorage

beforeEach(() => {
  counter += 1
  db = createDb(`gzclp-appstore-test-${Date.now()}-${counter}`)
  storage = createStorage(db)
})

afterEach(async () => {
  await db.delete()
})

// ---------------------------------------------------------------------------
// Fixtures — invented names and round numbers only (never _reference/ data).
// ---------------------------------------------------------------------------

function exercise(overrides: Partial<ProgramExercise> & { id: string; tier: Tier }): ProgramExercise {
  return {
    name: 'Test Exercise',
    weight: 100,
    stage: 0,
    increment: 5,
    restSeconds: 90,
    ...overrides,
  }
}

function program(overrides: Partial<Program> = {}): Program {
  return {
    unit: 'lb',
    order: ['A', 'B', 'C', 'D'],
    workouts: { A: [], B: [], C: [], D: [] },
    last: null,
    lastDate: null,
    updatedAt: 0,
    ...overrides,
  }
}

/** A fresh engine, already hydrated from a program pre-seeded into storage. */
async function readyEngine(
  seed: Program,
  opts: Partial<Parameters<typeof createAppStore>[0]> = {},
): Promise<AppStoreEngine> {
  await storage.saveProgram(seed)
  const engine = createAppStore({ storage, ...opts })
  await engine.hydrate()
  return engine
}

/** Checks every set of exercise `exIndex` in the active workout, as a hit. */
function checkAllSets(engine: AppStoreEngine, exIndex: number): void {
  const count = engine.getState().active?.exercises[exIndex]?.sets.length ?? 0
  for (let i = 0; i < count; i += 1) engine.actions.toggleSet(exIndex, i)
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

describe('boot', () => {
  it('is "setup" when there is no stored program', async () => {
    const engine = createAppStore({ storage })
    expect(engine.getState().status).toBe('loading')
    await engine.hydrate()
    expect(engine.getState().status).toBe('setup')
  })

  it('is "ready" when a program exists, with sessions and settings loaded too', async () => {
    await storage.saveProgram(program({ last: 'B' }))
    await storage.saveSettings({
      userName: 'Robin',
      unit: 'kg',
      soundEnabled: false,
      coach: { name: 'Coach', body: 'mint', band: 'violet' },
      pepTalkEnabled: false,
    })
    const engine = createAppStore({ storage })
    await engine.hydrate()
    const s = engine.getState()
    expect(s.status).toBe('ready')
    expect(s.program.last).toBe('B')
    expect(s.settings.userName).toBe('Robin')
  })

  it('reload mid-workout: an active workout survives a fresh hydrate, status "ready"', async () => {
    const seed = program({
      last: null,
      workouts: {
        A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })],
        B: [],
        C: [],
        D: [],
      },
    })
    const engine1 = await readyEngine(seed)
    engine1.actions.startWorkout('A')
    engine1.actions.toggleSet(0, 0)
    engine1.flushPending() // force the debounced active-save to commit now

    const engine2 = createAppStore({ storage })
    await engine2.hydrate()
    const s = engine2.getState()
    expect(s.status).toBe('ready')
    expect(s.active).not.toBeNull()
    expect(s.active?.letter).toBe('A')
    expect(s.active?.exercises[0]?.sets[0]?.done).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Progression write-back — the highest-risk code in the app.
// ---------------------------------------------------------------------------

describe('saveWorkout write-back: T1', () => {
  it('hit at every stage adds one increment and holds the stage', async () => {
    for (const stage of [0, 1, 2] as const) {
      const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage })], B: [], C: [], D: [] } })
      const engine = await readyEngine(seed)
      engine.actions.startWorkout('A')
      checkAllSets(engine, 0)
      await engine.actions.saveWorkout({})

      const reread = await storage.hydrate()
      const ex = reread.program?.workouts.A[0]
      expect(ex?.weight).toBe(155)
      expect(ex?.stage).toBe(stage)
    }
  })

  it('miss at stage 0 advances to stage 1 at the same weight', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < setCount - 1; i += 1) engine.actions.toggleSet(0, i) // leave one unchecked => miss
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(150)
    expect(ex?.stage).toBe(1)
  })

  it('miss at stage 1 advances to stage 2 at the same weight', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 1 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < setCount - 1; i += 1) engine.actions.toggleSet(0, i)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(150)
    expect(ex?.stage).toBe(2)
  })

  it('miss at the final stage resets to 85% on the rounding grid, including a half-increment case', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 2 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < setCount - 1; i += 1) engine.actions.toggleSet(0, i)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    // 150 * 0.85 = 127.5 -> rounds to 130 on the 5lb grid (NOTES §5 example).
    expect(ex?.weight).toBe(130)
    expect(ex?.stage).toBe(0)
  })

  it('miss at the final stage resets on the kg grid too', async () => {
    const seed = program({
      unit: 'kg',
      workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 100, stage: 2, increment: 2.5 })], B: [], C: [], D: [] },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < setCount - 1; i += 1) engine.actions.toggleSet(0, i)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(roundToIncrement(100 * 0.85, 2.5))
    expect(ex?.stage).toBe(0)
  })
})

describe('saveWorkout write-back: T2', () => {
  it('a 3×10 hit records base as the weight just performed', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 2, weight: 100, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(105)
    expect(ex?.stage).toBe(0)
    expect(ex?.base).toBe(100)
  })

  it('a 3×10 miss also records base — base means "most recent attempt", not "last success"', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 2, weight: 100, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < setCount - 1; i += 1) engine.actions.toggleSet(0, i)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(100)
    expect(ex?.stage).toBe(1)
    expect(ex?.base).toBe(100)
  })

  it('stage 1 leaves base alone on hit or miss', async () => {
    for (const miss of [false, true]) {
      const seed = program({
        workouts: { A: [exercise({ id: 'A1', tier: 2, weight: 100, stage: 1, base: 90 })], B: [], C: [], D: [] },
      })
      const engine = await readyEngine(seed)
      engine.actions.startWorkout('A')
      const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
      const limit = miss ? setCount - 1 : setCount
      for (let i = 0; i < limit; i += 1) engine.actions.toggleSet(0, i)
      await engine.actions.saveWorkout({})

      const reread = await storage.hydrate()
      expect(reread.program?.workouts.A[0]?.base).toBe(90)
    }
  })

  it('a 3×6 miss with a known base resets to base + 2×increment, which can exceed the missed weight', async () => {
    const seed = program({
      workouts: { A: [exercise({ id: 'A1', tier: 2, weight: 145, stage: 2, increment: 5, base: 140 })], B: [], C: [], D: [] },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < setCount - 1; i += 1) engine.actions.toggleSet(0, i)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    // base(140) + 2*5 = 150, which is *above* the 145 just missed — textbook
    // GZCLP, not a bug (NOTES §5 divergence 4, corrected decision).
    expect(ex?.weight).toBe(150)
    expect(ex?.stage).toBe(0)
    expect(ex?.base).toBe(150)
  })

  it('a 3×6 miss with no base history restarts at the missed weight, not base+2×increment', async () => {
    const seed = program({
      workouts: { A: [exercise({ id: 'A1', tier: 2, weight: 145, stage: 2, increment: 5 })], B: [], C: [], D: [] },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const setCount = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < setCount - 1; i += 1) engine.actions.toggleSet(0, i)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(145)
    expect(ex?.stage).toBe(0)
    expect(ex?.base).toBe(145)
  })
})

describe('saveWorkout write-back: T3', () => {
  it('last set at 25+ reps and at/above prescribed weight adds one increment', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 3, weight: 40, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0) // 3 sets, all prescribed
    const lastIndex = (engine.getState().active?.exercises[0]?.sets.length ?? 1) - 1
    engine.actions.editSet(0, lastIndex, 'reps', '25')
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.weight).toBe(45)
  })

  it('25 reps at underweight does not progress (NOTES §5 divergence 1)', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 3, weight: 40, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0)
    const lastIndex = (engine.getState().active?.exercises[0]?.sets.length ?? 1) - 1
    engine.actions.editSet(0, lastIndex, 'reps', '25')
    engine.actions.editSet(0, lastIndex, 'weight', '35')
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.weight).toBe(40)
  })

  it('24 reps on the last set holds, no change', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 3, weight: 40, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0)
    const lastIndex = (engine.getState().active?.exercises[0]?.sets.length ?? 1) - 1
    engine.actions.editSet(0, lastIndex, 'reps', '24')
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.weight).toBe(40)
  })

  it('last prescribed set left undone holds, even with 25+ reps logged elsewhere', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 3, weight: 40, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    // Check the first two sets only; leave the (prescribed, AMRAP) last set undone.
    engine.actions.toggleSet(0, 0)
    engine.actions.toggleSet(0, 1)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.weight).toBe(40)
  })

  it('25 reps on an added set with no prescribed set completed is untouched, not a hit (NOTES §5 divergence 2)', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 3, weight: 40, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    engine.actions.addSet(0)
    const addedIndex = (engine.getState().active?.exercises[0]?.sets.length ?? 1) - 1
    engine.actions.toggleSet(0, addedIndex)
    engine.actions.editSet(0, addedIndex, 'reps', '25')
    engine.actions.editSet(0, addedIndex, 'weight', '40')
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.weight).toBe(40)
    expect(reread.program?.workouts.A[0]?.stage).toBe(0)
  })
})

describe('saveWorkout write-back: overrides and untouched exercises', () => {
  it('a user-edited next weight on the summary overrides the engine weight; stage still comes from the engine', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0) // a hit: engine would say 155, stage 0
    await engine.actions.saveWorkout({ A1: 170 })

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(170)
    expect(ex?.stage).toBe(0)
  })

  it('an override of exactly 0 is honoured, not treated as "no override"', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 3, weight: 40, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0)
    const lastIndex = (engine.getState().active?.exercises[0]?.sets.length ?? 1) - 1
    engine.actions.editSet(0, lastIndex, 'reps', '25') // engine would say hit -> 45
    await engine.actions.saveWorkout({ A1: 0 })

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.weight).toBe(0)
  })

  it('an untouched exercise in an otherwise-completed workout changes nothing, base included', async () => {
    const seed = program({
      workouts: {
        A: [
          exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 }),
          exercise({ id: 'A2', tier: 2, weight: 100, stage: 1, base: 95, restSeconds: 111 }),
        ],
        B: [],
        C: [],
        D: [],
      },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0) // only exercise 0; exercise 1 is never touched
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const untouched = reread.program?.workouts.A[1]
    expect(untouched).toEqual(exercise({ id: 'A2', tier: 2, weight: 100, stage: 1, base: 95, restSeconds: 111 }))
  })

  it('an exercise added to the program mid-workout (no snapshot in the active workout) passes through unchanged', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    engine.actions.addExercise('A') // added after the snapshot; active.exercises doesn't know about it
    checkAllSets(engine, 0)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A).toHaveLength(2)
    expect(reread.program?.workouts.A[1]?.name).toBe('New exercise')
    expect(reread.program?.workouts.A[1]?.weight).toBe(0)
  })
})

describe('saveWorkout: session, program.last, and previous-sets handoff', () => {
  it('advances program.last so nextLetter returns the following letter', async () => {
    const seed = program({
      order: ['A', 'B', 'C', 'D'],
      last: null,
      workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0)
    await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    expect(reread.program?.last).toBe('A')
    expect(nextLetter({ order: reread.program!.order, last: reread.program!.last })).toBe('B')
  })

  it('a second workout\'s "previous" values come from the first', async () => {
    const seed = program({
      workouts: { A: [exercise({ id: 'A1', tier: 1, name: 'Test Squat (Barbell)', weight: 150, stage: 0 })], B: [], C: [], D: [] },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0)
    await engine.actions.saveWorkout({})

    engine.actions.startWorkout('A')
    const previous = engine.getState().active?.exercises[0]?.previous
    expect(previous).not.toBeNull()
    expect(previous?.length).toBeGreaterThan(0)
    expect(previous?.[0]).toEqual({ weight: 150, reps: 3 })
  })

  it('only completed sets, in order, land in the session', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    engine.actions.toggleSet(0, 0)
    engine.actions.toggleSet(0, 2)
    const { session } = await engine.actions.saveWorkout({})
    expect(session.exercises).toHaveLength(1)
    expect(session.exercises[0]?.sets).toHaveLength(2)
  })

  // The reference saves an empty workout happily (`finishSave`, 256–267, has
  // no guard), which writes a zero-set session AND advances the rotation — so
  // an accidentally-started workout silently costs you your place in the
  // cycle. Deliberately diverged: Finish is refused and Discard is the action
  // for that case. The Workout screen disables the button; this is the
  // backstop.
  it('a workout with nothing completed is refused, and stays in progress', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    await expect(engine.actions.saveWorkout({})).rejects.toThrow(/nothing was logged/)
    // A refused save must not discard the workout out from under the user.
    expect(engine.getState().active).not.toBeNull()
  })
})

describe('saveWorkout: debounce ordering (NOTES §2/§10 — the clobber bug)', () => {
  it('a program edit mid-workout does not resurrect itself and clobber the progressed save afterwards', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 100, stage: 0 })], B: [], C: [], D: [] } })
    // A long debounce so the timer absolutely has not fired naturally yet.
    const engine = await readyEngine(seed, { programDebounceMs: 10_000 })
    engine.actions.startWorkout('A')
    checkAllSets(engine, 0) // will hit -> 105

    // An unrelated program edit made during the workout, still pending.
    engine.actions.updateExercise('A', 0, { restSeconds: 200 })

    await engine.actions.saveWorkout({})
    // Simulate the stale 10s timer firing anyway — must be a no-op since
    // saveWorkout cancelled it.
    engine.flushPending()

    const reread = await storage.hydrate()
    const ex = reread.program?.workouts.A[0]
    expect(ex?.weight).toBe(105)
    expect(ex?.restSeconds).toBe(200)
  })

  it('discardWorkout clears the active workout immediately, surviving a later flush', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 100, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed, { activeDebounceMs: 10_000 })
    engine.actions.startWorkout('A')
    engine.actions.toggleSet(0, 0)
    engine.actions.discardWorkout()
    engine.flushPending()

    const reread = await storage.hydrate()
    expect(reread.active).toBeNull()
    expect(engine.getState().active).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Rest timer
// ---------------------------------------------------------------------------

describe('rest timer', () => {
  it('toggling a set on fills blank weight/reps from the prescription and starts the rest timer', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0, restSeconds: 180 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed, { now: () => 1_000_000 })
    engine.actions.startWorkout('A')
    engine.actions.toggleSet(0, 0)

    const s = engine.getState()
    expect(s.active?.exercises[0]?.sets[0]?.weight).toBe('150')
    expect(s.active?.exercises[0]?.sets[0]?.reps).toBe('3')
    expect(s.active?.rest?.endsAt).toBe(1_000_000 + 180_000)
  })

  it('unchecking a set does not touch its logged values or the rest timer', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    engine.actions.toggleSet(0, 0)
    engine.actions.editSet(0, 0, 'weight', '155')
    const restBefore = engine.getState().active?.rest
    engine.actions.toggleSet(0, 0)
    expect(engine.getState().active?.exercises[0]?.sets[0]?.weight).toBe('155')
    expect(engine.getState().active?.rest).toEqual(restBefore)
  })

  it('-15 only shifts endsAt; +15 also extends totalMs (so the UI leaf can tell them apart)', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0, restSeconds: 90 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed, { now: () => 1_000_000 })
    engine.actions.startWorkout('A')
    engine.actions.toggleSet(0, 0)
    const started = engine.getState().active?.rest
    expect(started?.chimed).toBe(false)
    expect(started?.lastTickSecond).toBeNull()

    engine.actions.adjustRest(-15)
    const afterMinus = engine.getState().active?.rest
    expect(afterMinus?.endsAt).toBe((started?.endsAt ?? 0) - 15_000)
    expect(afterMinus?.totalMs).toBe(started?.totalMs) // -15 does not touch totalMs

    engine.actions.adjustRest(15)
    const afterPlus = engine.getState().active?.rest
    expect(afterPlus?.endsAt).toBe((afterMinus?.endsAt ?? 0) + 15_000)
    expect(afterPlus?.totalMs).toBe((afterMinus?.totalMs ?? 0) + 15_000) // +15 extends totalMs too
    expect(afterPlus?.chimed).toBe(false)
    expect(afterPlus?.lastTickSecond).toBeNull()
  })

  it('adjustRest is a no-op with no active rest timer', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    expect(engine.getState().active?.rest).toBeNull()
    engine.actions.adjustRest(15) // should not throw
    expect(engine.getState().active?.rest).toBeNull()
  })

  it('skipRest clears the timer entirely', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    engine.actions.toggleSet(0, 0)
    expect(engine.getState().active?.rest).not.toBeNull()
    engine.actions.skipRest()
    expect(engine.getState().active?.rest).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// addSet / removeSet
// ---------------------------------------------------------------------------

describe('addSet / removeSet', () => {
  it('addSet appends a non-prescribed set that does not count toward hit/miss', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const before = engine.getState().active?.exercises[0]?.sets.length ?? 0
    engine.actions.addSet(0)
    const sets = engine.getState().active?.exercises[0]?.sets
    expect(sets).toHaveLength(before + 1)
    expect(sets?.[sets.length - 1]?.isPrescribed).toBe(false)
  })

  it('removeSet pops the last set, including a prescribed one (NOTES §5 divergence 7)', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const before = engine.getState().active?.exercises[0]?.sets.length ?? 0
    engine.actions.removeSet(0)
    expect(engine.getState().active?.exercises[0]?.sets).toHaveLength(before - 1)
  })

  it('removeSet on an empty set list is a no-op', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    const count = engine.getState().active?.exercises[0]?.sets.length ?? 0
    for (let i = 0; i < count; i += 1) engine.actions.removeSet(0)
    expect(engine.getState().active?.exercises[0]?.sets).toHaveLength(0)
    engine.actions.removeSet(0) // one more than there are sets
    expect(engine.getState().active?.exercises[0]?.sets).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Program editing + autosave
// ---------------------------------------------------------------------------

describe('updateExercise clamping', () => {
  it('clamps increment to the unit minimum plate rather than letting it reach 0', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 3, weight: 50, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.updateExercise('A', 0, { increment: 0 })
    expect(engine.getState().program.workouts.A[0]?.increment).toBe(unitMeta('lb').minPlate)
  })

  it('clamps a corrupt stage into 0-2', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.updateExercise('A', 0, { stage: 3 as never })
    expect(engine.getState().program.workouts.A[0]?.stage).toBe(2)
  })

  it('clamps weight to non-negative', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    engine.actions.updateExercise('A', 0, { weight: -20 })
    expect(engine.getState().program.workouts.A[0]?.weight).toBe(0)
  })

  it('autosaves after the debounce window, and flushPending forces it early', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed, { programDebounceMs: 50_000 })
    engine.actions.updateExercise('A', 0, { weight: 160 })

    // Not yet persisted — still debounced.
    expect((await storage.hydrate()).program?.workouts.A[0]?.weight).toBe(150)

    engine.flushPending()
    expect((await storage.hydrate()).program?.workouts.A[0]?.weight).toBe(160)
  })
})

describe('addExercise / removeExercise / moveExercise', () => {
  it('addExercise appends a blank T3 entry', async () => {
    const seed = program()
    const engine = await readyEngine(seed)
    engine.actions.addExercise('A')
    expect(engine.getState().program.workouts.A).toHaveLength(1)
    expect(engine.getState().program.workouts.A[0]?.tier).toBe(3)
  })

  it('removeExercise drops the given index', async () => {
    const seed = program({
      workouts: {
        A: [exercise({ id: 'A1', tier: 1, weight: 100, stage: 0 }), exercise({ id: 'A2', tier: 3, weight: 20, stage: 0 })],
        B: [], C: [], D: [],
      },
    })
    const engine = await readyEngine(seed)
    engine.actions.removeExercise('A', 0)
    expect(engine.getState().program.workouts.A).toHaveLength(1)
    expect(engine.getState().program.workouts.A[0]?.id).toBe('A2')
  })

  it('moveExercise swaps with its neighbour and no-ops at the ends', async () => {
    const seed = program({
      workouts: {
        A: [exercise({ id: 'A1', tier: 1, weight: 100, stage: 0 }), exercise({ id: 'A2', tier: 3, weight: 20, stage: 0 })],
        B: [], C: [], D: [],
      },
    })
    const engine = await readyEngine(seed)
    engine.actions.moveExercise('A', 0, -1) // no-op, already first
    expect(engine.getState().program.workouts.A[0]?.id).toBe('A1')
    engine.actions.moveExercise('A', 0, 1)
    expect(engine.getState().program.workouts.A.map((e) => e.id)).toEqual(['A2', 'A1'])
    engine.actions.moveExercise('A', 1, 1) // already last, no-op
    expect(engine.getState().program.workouts.A.map((e) => e.id)).toEqual(['A2', 'A1'])
  })
})

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

describe('switchUnit', () => {
  // Declining the re-grid cancels the switch outright rather than moving the
  // display unit and leaving the program behind. Holding two units at once
  // meant the set-row inputs showed pounds under a kilos header, "previous"
  // values converted from the wrong unit, and the plate hint listed plates
  // that weren't on the bar. `program.unit === settings.unit` is an invariant.
  it('regridProgram=false cancels the switch entirely — nothing moves', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0, increment: 5 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    await engine.actions.switchUnit('kg', false)
    expect(engine.getState().settings.unit).toBe('lb')
    expect(engine.getState().program.unit).toBe('lb')
    expect(engine.getState().program.workouts.A[0]?.weight).toBe(150)

    const reread = await storage.hydrate()
    expect(reread.program?.unit).toBe('lb')
    expect(reread.settings?.unit ?? 'lb').toBe('lb')
  })

  it('keeps the display unit and the program unit equal after a real switch', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 150, stage: 0, increment: 5 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    await engine.actions.switchUnit('kg', true)
    const after = engine.getState()
    expect(after.settings.unit).toBe('kg')
    expect(after.program.unit).toBe('kg')
  })

  it('regridProgram=true converts weights/increments onto the new unit grid and persists immediately', async () => {
    const seed = program({ workouts: { A: [exercise({ id: 'A1', tier: 1, weight: 145, stage: 0, increment: 5 })], B: [], C: [], D: [] } })
    const engine = await readyEngine(seed)
    await engine.actions.switchUnit('kg', true)

    const meta = unitMeta('kg')
    const expectedWeight = roundToIncrement(convertWeight(145, 'lb', 'kg'), meta.roundingGrid)
    const expectedInc = roundToIncrement(convertWeight(5, 'lb', 'kg'), meta.roundingGrid)

    const s = engine.getState()
    expect(s.program.unit).toBe('kg')
    expect(s.program.workouts.A[0]?.weight).toBe(expectedWeight)
    expect(s.program.workouts.A[0]?.increment).toBe(expectedInc)

    const reread = await storage.hydrate()
    expect(reread.program?.unit).toBe('kg')
    expect(reread.program?.workouts.A[0]?.weight).toBe(expectedWeight)
  })

  it('never rewrites session history', async () => {
    const seed = program()
    await storage.putSession({
      id: 'app:1',
      startedAt: 1,
      date: '2026-01-01T10:00',
      letter: 'A',
      minutes: 10,
      source: 'app',
      unit: 'lb',
      exercises: [{ name: 'Test Lift', sets: [{ weight: 150, reps: 3 }] }],
    })
    const engine = await readyEngine(seed)
    await engine.actions.switchUnit('kg', true)
    expect(engine.getState().sessions[0]?.unit).toBe('lb')
    expect(engine.getState().sessions[0]?.exercises[0]?.sets[0]?.weight).toBe(150)
  })
})

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

describe('completeSetup', () => {
  it('template path builds a program from entered weights and transitions to ready', async () => {
    const engine = createAppStore({ storage })
    await engine.hydrate()
    expect(engine.getState().status).toBe('setup')

    await engine.actions.completeSetup({
      userName: 'Robin',
      unit: 'lb',
      choice: { kind: 'template', weights: [{ letter: 'A', exerciseId: templateExerciseId('A', 0), weight: 135 }] },
    })

    const s = engine.getState()
    expect(s.status).toBe('ready')
    expect(s.settings.userName).toBe('Robin')
    expect(s.program.workouts.A[0]?.weight).toBe(135)

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.weight).toBe(135)
  })

  it('import path resolves a program CSV and a workouts CSV together', async () => {
    const engine = createAppStore({ storage })
    await engine.hydrate()

    const programCsvText =
      'workout,order,exercise,tier,next_weight_lbs,stage,add_lbs,rest_sec,t2_reset_base_lbs\n' +
      'A,1,Test Lift,T1,150,5x3+,5,180,\n'
    const workoutsCsvText =
      'title,start_time,end_time,exercise_title,set_type,weight_lbs,reps,source\n' +
      'Gzclp A,"1 Jan 2026, 10:00","1 Jan 2026, 10:40",Test Lift,normal,150,3,app\n'

    await engine.actions.completeSetup({
      userName: 'Robin',
      unit: 'lb',
      choice: { kind: 'import', programCsv: programCsvText, workoutsCsv: workoutsCsvText },
    })

    const s = engine.getState()
    expect(s.status).toBe('ready')
    expect(s.program.workouts.A[0]?.name).toBe('Test Lift')
    expect(s.sessions).toHaveLength(1)
  })

  it('import path with no programCsv falls back to the default template at zero weights', async () => {
    const engine = createAppStore({ storage })
    await engine.hydrate()
    await engine.actions.completeSetup({
      userName: 'Robin',
      unit: 'kg',
      choice: { kind: 'import', workoutsCsv: undefined, programCsv: undefined },
    })
    const s = engine.getState()
    expect(s.status).toBe('ready')
    expect(s.program.workouts.A.length).toBeGreaterThan(0)
    expect(s.program.workouts.A.every((e) => e.weight === 0)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Import / export plumbing
// ---------------------------------------------------------------------------

describe('importWorkoutsCsv / importProgramCsv', () => {
  it('importWorkoutsCsv upserts into state.sessions and reports imported/skipped', async () => {
    const engine = await readyEngine(program())
    const text =
      'title,start_time,end_time,exercise_title,set_type,weight_lbs,reps,source\n' +
      'Gzclp A,"1 Jan 2026, 10:00","1 Jan 2026, 10:40",Test Lift,normal,150,3,app\n' +
      'Gzclp A,"1 Jan 2026, 10:00","1 Jan 2026, 10:40",Test Lift,warmup,50,5,app\n'
    const result = await engine.actions.importWorkoutsCsv(text)
    expect(result.imported).toBe(1)
    expect(result.skipped).toBe(1)
    expect(engine.getState().sessions).toHaveLength(1)
  })

  it('importWorkoutsCsv reports an error for an unreadable file rather than throwing', async () => {
    const engine = await readyEngine(program())
    const result = await engine.actions.importWorkoutsCsv('not,a,workout,export\n1,2,3,4\n')
    expect(result.error).toBeDefined()
    expect(result.imported).toBe(0)
  })

  it('importProgramCsv replaces the program and reports counts', async () => {
    const engine = await readyEngine(program())
    const text =
      'workout,order,exercise,tier,next_weight_lbs,stage,add_lbs,rest_sec,t2_reset_base_lbs\n' +
      'A,1,Test Lift,T1,150,5x3+,5,180,\n' +
      'A,2,Bad Tier Lift,T9,100,5x3+,5,90,\n'
    const result = await engine.actions.importProgramCsv(text)
    expect(result.imported).toBe(1)
    expect(result.skipped).toBe(1)
    expect(engine.getState().program.workouts.A).toHaveLength(1)

    const reread = await storage.hydrate()
    expect(reread.program?.workouts.A[0]?.name).toBe('Test Lift')
  })
})

describe('exportWorkoutsCsv / exportProgramCsv round trip', () => {
  it('a built program + sessions round-trips through the existing importers', async () => {
    const seed = program({
      last: 'A',
      lastDate: '2026-11-20T18:00',
      workouts: {
        A: [
          exercise({ id: 'A1', tier: 1, name: 'Test Squat (Barbell)', weight: 150, stage: 0, increment: 5 }),
          exercise({ id: 'A2', tier: 2, name: 'Test Bench (Barbell)', weight: 100, stage: 1, increment: 5, base: 95 }),
        ],
        B: [],
        C: [],
        D: [],
      },
    })
    await storage.putSessions([
      {
        id: 'app:60000000',
        startedAt: 60_000_000,
        date: '2026-11-19T10:00',
        letter: 'A',
        minutes: 45,
        source: 'app',
        unit: 'lb',
        exercises: [{ name: 'Test Squat (Barbell)', sets: [{ weight: 145, reps: 3 }, { weight: 145, reps: 3 }] }],
      },
    ])
    const engine = await readyEngine(seed)

    const programText = engine.actions.exportProgramCsv()
    const workoutsText = engine.actions.exportWorkoutsCsv()

    const resolvedProgram = resolveImportedProgram(parseProgramCsv(programText))
    expect(resolvedProgram.skipped).toBe(0)
    expect(resolvedProgram.program.last).toBe('A')
    expect(resolvedProgram.program.lastDate).toBe('2026-11-20T18:00')
    expect(resolvedProgram.program.workouts.A[0]?.name).toBe('Test Squat (Barbell)')
    expect(resolvedProgram.program.workouts.A[0]?.tier).toBe(1)
    expect(resolvedProgram.program.workouts.A[0]?.weight).toBe(150)
    expect(resolvedProgram.program.workouts.A[1]?.base).toBe(95)

    const reimported = parseHevyCsv(workoutsText)
    expect(reimported.sessions).toHaveLength(1)
    expect(reimported.sessions[0]?.letter).toBe('A')
    expect(reimported.sessions[0]?.exercises[0]?.sets).toEqual([{ weight: 145, reps: 3 }, { weight: 145, reps: 3 }])
    expect(reimported.sessions[0]?.id).toBe('app:60000000')
  })
})

// ---------------------------------------------------------------------------
// Reset
// ---------------------------------------------------------------------------

describe('resetEverything', () => {
  it('wipes storage and returns to setup', async () => {
    const engine = await readyEngine(program({ last: 'B' }))
    await engine.actions.resetEverything()
    expect(engine.getState().status).toBe('setup')
    const reread = await storage.hydrate()
    expect(reread.program).toBeNull()
    expect(reread.sessions).toEqual([])
  })
})

describe('saveWorkout refuses an empty workout', () => {
  it('rejects, writes no session, and leaves the rotation alone', async () => {
    const seed = program({
      last: 'A',
      workouts: {
        A: [],
        B: [exercise({ id: 'B1', tier: 1, weight: 100, stage: 0, increment: 5 })],
        C: [],
        D: [],
      },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('B')

    // Nothing checked off.
    await expect(engine.actions.saveWorkout({})).rejects.toThrow(/nothing was logged/)

    const after = engine.getState()
    // The workout is still in progress — a failed save must not discard it.
    expect(after.active).not.toBeNull()
    expect(after.sessions).toHaveLength(0)
    // And the rotation hasn't moved: next up is still B, not C.
    expect(after.program.last).toBe('A')

    const reread = await storage.hydrate()
    expect(reread.sessions).toHaveLength(0)
    expect(reread.program?.last ?? 'A').toBe('A')
  })
})

describe('startWorkout prefills the set rows', () => {
  // The reference seeds every set with `w: e.w` (line 236). Shipping them
  // blank meant you had to tick a set off before the app would tell you what
  // to load — backwards for something you read mid-set.
  it('prefills each set weight with the prescription, and leaves reps empty', async () => {
    const seed = program({
      workouts: {
        A: [exercise({ id: 'A1', tier: 1, weight: 155, stage: 0 })],
        B: [],
        C: [],
        D: [],
      },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')

    const sets = engine.getState().active?.exercises[0]?.sets ?? []
    expect(sets.length).toBeGreaterThan(0)
    for (const set of sets) {
      expect(set.weight).toBe('155')
      // Reps are what you actually did; the target is a placeholder.
      expect(set.reps).toBe('')
    }
  })

  it('formats a fractional weight cleanly rather than leaking float noise', async () => {
    const seed = program({
      unit: 'kg',
      workouts: {
        A: [exercise({ id: 'A1', tier: 3, weight: 37.5, stage: 0, increment: 2.5 })],
        B: [],
        C: [],
        D: [],
      },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    expect(engine.getState().active?.exercises[0]?.sets[0]?.weight).toBe('37.5')
  })

  it('an added set copies the prefilled weight rather than inheriting a blank', async () => {
    const seed = program({
      workouts: {
        A: [exercise({ id: 'A1', tier: 1, weight: 155, stage: 0 })],
        B: [],
        C: [],
        D: [],
      },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    engine.actions.addSet(0)

    const sets = engine.getState().active?.exercises[0]?.sets ?? []
    const added = sets[sets.length - 1]
    expect(added?.isPrescribed).toBe(false)
    expect(added?.weight).toBe('155')
  })
})

// ---------------------------------------------------------------------------
// "Couldn't lift it" — switch, undo, reload, finish
// ---------------------------------------------------------------------------

describe("couldn't lift it", () => {
  function seedT1T2(t2: Partial<ProgramExercise> = {}): Program {
    return program({
      workouts: {
        A: [
          exercise({ id: 'A1', tier: 1, weight: 190, stage: 0, restSeconds: 180 }),
          exercise({ id: 'A2', tier: 2, weight: 100, stage: 0, base: 90, ...t2 }),
          exercise({ id: 'A3', tier: 3, weight: 50 }),
        ],
        B: [],
        C: [],
        D: [],
      },
    })
  }

  it('offers nothing for a T3, and both T1 options with their weights', async () => {
    const engine = await readyEngine(seedT1T2())
    engine.actions.startWorkout('A')
    expect(engine.actions.liftOptions(2)).toEqual([])
    expect(engine.actions.liftOptions(0)).toEqual([
      { kind: 'stage', stage: 1, weight: 190 },
      { kind: 'reset', stage: 0, weight: 160 },
    ])
  })

  it('reset replaces the sets: fresh 5×3+ at 160, last set AMRAP, nothing done, rest timer stopped', async () => {
    const engine = await readyEngine(seedT1T2())
    engine.actions.startWorkout('A')
    engine.actions.toggleSet(0, 0) // starts the rest timer
    engine.actions.addSet(0)
    expect(engine.getState().active?.rest).not.toBeNull()

    engine.actions.switchExercise(0, 'reset')
    const ex = engine.getState().active?.exercises[0]
    expect(ex?.prescribedWeight).toBe(160)
    expect(ex?.stage).toBe(0)
    expect(ex?.sets).toHaveLength(5)
    expect(ex?.sets.every((s) => !s.done && s.reps === '' && s.weight === '160' && s.prescribedWeight === 160)).toBe(true)
    expect(ex?.sets.every((s) => s.isPrescribed && s.targetReps === 3)).toBe(true)
    expect(ex?.sets.map((s) => s.isAmrap)).toEqual([false, false, false, false, true])
    expect(engine.getState().active?.rest).toBeNull()
    // Only one switch at a time: no options until Undo.
    expect(engine.actions.liftOptions(0)).toEqual([])
  })

  it('next stage on T2 gives 3×8 at the same weight with no AMRAP', async () => {
    const engine = await readyEngine(seedT1T2())
    engine.actions.startWorkout('A')
    engine.actions.switchExercise(1, 'stage')
    const ex = engine.getState().active?.exercises[1]
    expect(ex?.stage).toBe(1)
    expect(ex?.prescribedWeight).toBe(100)
    expect(ex?.sets.map((s) => s.targetReps)).toEqual([8, 8, 8])
    expect(ex?.sets.some((s) => s.isAmrap)).toBe(false)
  })

  it('an option that is not offered is a no-op (T2 reset before 3×6)', async () => {
    const engine = await readyEngine(seedT1T2())
    engine.actions.startWorkout('A')
    const before = engine.getState().active
    engine.actions.switchExercise(1, 'reset')
    expect(engine.getState().active).toBe(before)
  })

  it('undo restores the original weight, stage and sets exactly, typed reps included', async () => {
    const engine = await readyEngine(seedT1T2())
    engine.actions.startWorkout('A')
    engine.actions.editSet(0, 0, 'reps', '2')
    engine.actions.toggleSet(0, 0)
    engine.actions.editSet(0, 1, 'reps', '1')
    engine.actions.addSet(0)
    const original = engine.getState().active?.exercises[0]

    engine.actions.switchExercise(0, 'reset')
    engine.actions.toggleSet(0, 0) // log something on the switched sets too
    engine.actions.undoSwitch(0)

    const restored = engine.getState().active?.exercises[0]
    expect(restored).toEqual(original)
    expect(restored?.switched).toBeUndefined()
    expect(engine.actions.liftOptions(0)).toHaveLength(2)
  })

  it('a switch survives a reload, and Undo still works after it', async () => {
    const engine1 = await readyEngine(seedT1T2())
    engine1.actions.startWorkout('A')
    engine1.actions.editSet(0, 0, 'reps', '2')
    const original = engine1.getState().active?.exercises[0]
    engine1.actions.switchExercise(0, 'reset')
    engine1.flushPending()

    const engine2 = createAppStore({ storage })
    await engine2.hydrate()
    const ex = engine2.getState().active?.exercises[0]
    expect(ex?.prescribedWeight).toBe(160)
    expect(ex?.switched?.kind).toBe('reset')
    expect(ex?.switched?.from.prescribedWeight).toBe(190)

    engine2.actions.undoSwitch(0)
    expect(engine2.getState().active?.exercises[0]).toEqual(original)
  })

  it('after a reload, switched sets get ids no set on screen already has', async () => {
    const engine1 = await readyEngine(seedT1T2())
    engine1.actions.startWorkout('A')
    engine1.flushPending()

    const engine2 = createAppStore({ storage })
    await engine2.hydrate()
    const before = new Set(engine2.getState().active?.exercises.flatMap((x) => x.sets.map((s) => s.id)))
    engine2.actions.switchExercise(0, 'reset')
    const fresh = engine2.getState().active?.exercises[0]?.sets.map((s) => s.id) ?? []
    expect(fresh).toHaveLength(5)
    for (const id of fresh) expect(before.has(id)).toBe(false)
  })

  it('finish: T1 reset to 160, all sets done → 165 at 5×3+, switch in front of the logged result', async () => {
    const engine = await readyEngine(seedT1T2())
    engine.actions.startWorkout('A')
    engine.actions.switchExercise(0, 'reset')
    checkAllSets(engine, 0)
    const { session } = await engine.actions.saveWorkout({})

    const reread = await storage.hydrate()
    const a1 = reread.program?.workouts.A[0]
    expect(a1?.weight).toBe(165)
    expect(a1?.stage).toBe(0)
    expect(session.results?.[0]?.message).toBe('Reset to 5×3+ at 160 lb · Hit it → 165 lb, 5×3+')
    expect(session.exercises[0]?.sets.every((s) => s.weight === 160)).toBe(true)
  })

  it('finish: T2 switched 3×10 → 3×8 stores the original weight as base', async () => {
    const engine = await readyEngine(seedT1T2({ base: 90 }))
    engine.actions.startWorkout('A')
    engine.actions.switchExercise(1, 'stage')
    checkAllSets(engine, 1)
    await engine.actions.saveWorkout({})
    const a2 = (await storage.hydrate()).program?.workouts.A[1]
    expect(a2?.weight).toBe(105)
    expect(a2?.stage).toBe(1)
    expect(a2?.base).toBe(100)
  })

  it('finish: T2 reset at 3×6 stores the reset weight as base (kg, no base → 85%)', async () => {
    const seed = program({
      unit: 'kg',
      workouts: { A: [exercise({ id: 'A2', tier: 2, weight: 50, stage: 2, increment: 2.5 })], B: [], C: [], D: [] },
    })
    const engine = await readyEngine(seed)
    engine.actions.startWorkout('A')
    expect(engine.actions.liftOptions(0)).toEqual([{ kind: 'reset', stage: 0, weight: 42.5 }])
    engine.actions.switchExercise(0, 'reset')
    checkAllSets(engine, 0)
    await engine.actions.saveWorkout({})
    const a2 = (await storage.hydrate()).program?.workouts.A[0]
    expect(a2?.weight).toBe(45)
    expect(a2?.stage).toBe(0)
    expect(a2?.base).toBe(42.5)
  })
})
