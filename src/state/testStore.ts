/**
 * A hand-built store for screen tests, so the screens can be tested without
 * Dexie, a real clock, or a real workout — and so the three screen agents
 * share one fake instead of inventing three that drift.
 *
 * All actions are inert by default. Override the ones a test cares about:
 *
 *   const store = makeTestStore({ actions: { startWorkout: spy } })
 *
 * The sample program uses invented lift names and round numbers. Do not
 * replace them with anything from `_reference/` — that's one person's real
 * training data (NOTES §2).
 */

import type {
  ActiveSet,
  ActiveWorkout,
  Program,
  ProgramExercise,
  Session,
  Settings,
  Tier,
  WorkoutLetter,
} from '../types'
import type { AppActions, AppStore, AppStatus } from './contract'

export function testExercise(overrides: Partial<ProgramExercise> & { id: string }): ProgramExercise {
  return {
    name: 'Test Lift',
    tier: 3,
    weight: 100,
    stage: 0,
    increment: 5,
    restSeconds: 90,
    ...overrides,
  }
}

function letterExercises(letter: WorkoutLetter): ProgramExercise[] {
  const t1: Record<WorkoutLetter, [string, Tier]> = {
    A: ['Test Squat (Barbell)', 1],
    B: ['Test Overhead Press (Barbell)', 1],
    C: ['Test Bench Press (Barbell)', 1],
    D: ['Test Deadlift (Barbell)', 1],
  }
  const [name] = t1[letter]
  return [
    testExercise({ id: `${letter}1`, name, tier: 1, weight: 150, stage: 0, restSeconds: 180 }),
    testExercise({
      id: `${letter}2`,
      name: 'Test Secondary (Barbell)',
      tier: 2,
      weight: 100,
      stage: 0,
      restSeconds: 150,
    }),
    testExercise({ id: `${letter}3`, name: 'Test Accessory (Machine)', tier: 3, weight: 50 }),
  ]
}

export function testProgram(overrides: Partial<Program> = {}): Program {
  return {
    unit: 'lb',
    order: ['A', 'B', 'C', 'D'],
    workouts: {
      A: letterExercises('A'),
      B: letterExercises('B'),
      C: letterExercises('C'),
      D: letterExercises('D'),
    },
    last: 'A',
    lastDate: '2030-03-01T18:00',
    updatedAt: 0,
    ...overrides,
  }
}

export function testSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    userName: 'Tester',
    unit: 'lb',
    soundEnabled: true,
    coach: { name: 'Clawd', body: 'clay', band: 'teal' },
    pepTalkEnabled: false,
    ...overrides,
  }
}

/** Every action a no-op, so a test only wires up what it asserts on. */
export function inertActions(overrides: Partial<AppActions> = {}): AppActions {
  const noop = () => undefined
  const asyncNoop = async () => undefined
  return {
    completeSetup: asyncNoop,
    updateSettings: noop,
    switchUnit: asyncNoop,
    updateExercise: noop,
    addExercise: noop,
    removeExercise: noop,
    moveExercise: noop,
    setLastCompleted: noop,
    startWorkout: noop,
    toggleSet: noop,
    editSet: noop,
    addSet: noop,
    removeSet: noop,
    liftOptions: () => [],
    switchExercise: noop,
    undoSwitch: noop,
    discardWorkout: noop,
    previewFinish: () => [],
    saveWorkout: async () => ({
      session: {
        id: 'app:0',
        startedAt: 0,
        date: '2030-03-01T18:00',
        letter: 'A',
        minutes: 0,
        source: 'app',
        unit: 'lb',
        exercises: [],
      },
      newBests: [],
    }),
    adjustRest: noop,
    skipRest: noop,
    previousSets: () => null,
    importWorkoutsCsv: async () => ({ imported: 0, skipped: 0 }),
    importProgramCsv: async () => ({ imported: 0, skipped: 0 }),
    exportWorkoutsCsv: () => '',
    exportProgramCsv: () => '',
    resetEverything: asyncNoop,
    ...overrides,
  }
}

export interface TestStoreOverrides {
  status?: AppStatus
  settings?: Partial<Settings>
  program?: Partial<Program>
  sessions?: Session[]
  active?: ActiveWorkout | null
  actions?: Partial<AppActions>
}

export function makeTestStore(overrides: TestStoreOverrides = {}): AppStore {
  return {
    status: overrides.status ?? 'ready',
    settings: testSettings(overrides.settings),
    program: testProgram(overrides.program),
    sessions: overrides.sessions ?? [],
    active: overrides.active ?? null,
    actions: inertActions(overrides.actions),
  }
}

/** One prescribed set, with raw-string inputs as the real store holds them. */
export function testSet(overrides: Partial<ActiveSet> & { id: string }): ActiveSet {
  return {
    prescribedWeight: 150,
    targetReps: 3,
    weight: '',
    reps: '',
    isAmrap: false,
    isPrescribed: true,
    done: false,
    ...overrides,
  }
}

/**
 * An in-progress workout for screen tests. Both the workout-mode and home
 * screens need one, and three agents writing three fixtures is how they drift
 * — `startedAt` defaults to a fixed instant so elapsed-time assertions are
 * deterministic.
 */
export function testActiveWorkout(overrides: Partial<ActiveWorkout> = {}): ActiveWorkout {
  const startedAt = overrides.startedAt ?? new Date(2030, 2, 1, 18, 0, 0).getTime()
  return {
    letter: 'A',
    startedAt,
    updatedAt: startedAt,
    rest: null,
    exercises: [
      {
        id: 'A1',
        name: 'Test Squat (Barbell)',
        tier: 1,
        stage: 0,
        prescribedWeight: 150,
        restSeconds: 180,
        previous: [{ weight: 145, reps: 3 }],
        sets: Array.from({ length: 5 }, (_, i) =>
          testSet({ id: `A1-${i}`, isAmrap: i === 4 }),
        ),
      },
      {
        id: 'A2',
        name: 'Test Secondary (Barbell)',
        tier: 2,
        stage: 0,
        prescribedWeight: 100,
        restSeconds: 150,
        previous: null,
        sets: Array.from({ length: 3 }, (_, i) =>
          testSet({ id: `A2-${i}`, targetReps: 10 }),
        ),
      },
    ],
    ...overrides,
  }
}
