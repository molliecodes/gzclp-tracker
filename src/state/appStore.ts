/**
 * The state layer: `createAppStore()` is a framework-free engine that owns
 * `AppState`, every `AppActions` implementation, debounced autosave, and
 * the highest-risk code in the app — applying `evaluateWorkout()`'s results
 * back onto the live `Program` when a workout finishes (NOTES §10).
 *
 * `useAppStore()` is the thin React binding: one engine instance per
 * component (via `useRef`), subscribed with `useSyncExternalStore` (a React
 * built-in made for exactly this — an external store a component reads
 * without owning). No state library beyond what React ships.
 *
 * `createAppStore()` is deliberately independent of React so the lifecycle
 * tests — start a workout, log it, finish, re-read storage — can drive it
 * directly: `await engine.hydrate()`, call `engine.actions.foo()`, read
 * `engine.getState()`. No `renderHook`, no `act()`, no jsdom.
 */

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type {
  ActiveExercise,
  ActiveSet,
  ActiveWorkout,
  LoggedSet,
  Program,
  ProgramExercise,
  RestTimer,
  Session,
  SessionExercise,
  Settings,
  Stage,
  StorageAdapter,
  Tier,
  WorkoutLetter,
} from '../types'
import { liftOptions } from '../engine/cantLift'
import type { AppActions, AppState, AppStore, ImportSummary, SaveOutcome, SetupInput } from './contract'
import { scheme } from '../engine/schemes'
import { convertWeight, formatNumber, roundToIncrement, unitMeta } from '../engine/units'
import { evaluateWorkout } from '../engine/progression'
import { newBests, prevSets } from '../engine/stats'
import { isoLocal } from '../engine/format'
import { getStorage } from '../data/storage'
import { appSessionId, sessionStartedAt } from '../data/sessionId'
import { toNumber } from '../data/csv/tokenize'
import { parseHevyCsv } from '../data/csv/hevy'
import { parseProgramCsv } from '../data/csv/program'
import { programCsv, workoutsCsv } from '../data/csv/export'
import { buildProgramFromTemplate, emptyProgram, resolveImportedProgram } from './programBuilders'

const LETTERS: readonly WorkoutLetter[] = ['A', 'B', 'C', 'D']

function defaultSettings(): Settings {
  return {
    userName: '',
    unit: 'lb',
    soundEnabled: true,
    coach: { name: 'Coach', body: 'clay', band: 'teal' },
    pepTalkEnabled: false,
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export interface CreateAppStoreOptions {
  storage?: StorageAdapter
  /** Injectable clock, for deterministic tests. */
  now?: () => number
  programDebounceMs?: number
  activeDebounceMs?: number
}

export interface AppStoreEngine {
  getState(): AppState
  subscribe(listener: () => void): () => void
  actions: AppActions
  /** One awaited read of everything the first paint needs (NOTES §6, B4). */
  hydrate(): Promise<void>
  /**
   * Forces any pending debounced program/active write to commit now.
   * `useAppStore()` wires this to `visibilitychange`/`pagehide`/
   * `beforeunload`; tests call it directly to assert a debounced write
   * actually landed without waiting on a real timer (NOTES §2).
   */
  flushPending(): void
}

/**
 * The store engine. Holds `AppState` in a closure (not React state), notifies
 * subscribers on every change, and exposes every `AppActions` method bound to
 * that state. See the module doc for why this is framework-free.
 */
export function createAppStore(options: CreateAppStoreOptions = {}): AppStoreEngine {
  const storage = options.storage ?? getStorage()
  const now = options.now ?? Date.now
  const programDelay = options.programDebounceMs ?? 700
  const activeDelay = options.activeDebounceMs ?? 1200

  let state: AppState = {
    status: 'loading',
    settings: defaultSettings(),
    program: emptyProgram('lb', now()),
    sessions: [],
    active: null,
  }

  const listeners = new Set<() => void>()
  function getState(): AppState {
    return state
  }
  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  function setState(patch: Partial<AppState> | ((prev: AppState) => Partial<AppState>)): void {
    const resolved = typeof patch === 'function' ? patch(state) : patch
    state = { ...state, ...resolved }
    for (const listener of listeners) listener()
  }

  let idSeq = 0
  function freshId(prefix: string): string {
    idSeq += 1
    return `${prefix}-${idSeq}`
  }
  /**
   * Moves the id counter past every `…-<n>` id already in persisted state.
   * Without this a reload restarts at `set-1`, so new sets (a "Couldn't lift
   * it" switch, an added set) could reuse the id of a set that is still on
   * screen — and the uncontrolled inputs keyed by it would keep showing the
   * old typed reps over a freshly cleared set.
   */
  function seedIds(program: Program, active: ActiveWorkout | null): void {
    const ids: string[] = []
    for (const letter of LETTERS) for (const pe of program.workouts[letter] ?? []) ids.push(pe.id)
    for (const ex of active?.exercises ?? []) {
      for (const set of ex.sets) ids.push(set.id)
      for (const set of ex.switched?.from.sets ?? []) ids.push(set.id)
    }
    for (const id of ids) {
      const match = /-(\d+)$/.exec(id)
      const n = match?.[1] === undefined ? 0 : Number(match[1])
      if (n > idSeq) idSeq = n
    }
  }

  /**
   * Fresh, empty prescribed sets for one exercise at a scheme and weight. The
   * last set of a T1/T3 is the AMRAP; T2 has none.
   */
  function prescribedSets(tier: Tier, stage: Stage, weight: number): ActiveSet[] {
    const sch = scheme(tier, stage)
    return Array.from({ length: sch.sets }, (_, i) => ({
      id: freshId('set'),
      prescribedWeight: weight,
      targetReps: sch.reps,
      // Prefilled with the prescribed weight, as the reference does
      // (`w: e.w`, line 236) — the number you're about to load should be
      // on screen before you lift, not appear after you tick the set off.
      // `formatNumber` so a converted 82.50000000000001 doesn't land in
      // the input.
      weight: formatNumber(weight),
      // Reps stay empty on purpose: the target is shown as the input's
      // placeholder (reference line 396) and you log what you actually
      // did, which for an AMRAP set is the whole point.
      reps: '',
      isAmrap: tier !== 2 && i === sch.sets - 1,
      isPrescribed: true,
      done: false,
    }))
  }

  /** Replaces one exercise of the active workout and schedules the save. */
  function patchActiveExercise(
    exerciseIndex: number,
    fn: (ex: ActiveExercise) => ActiveExercise,
    extra: Partial<ActiveWorkout> = {},
  ): void {
    const s = getState()
    if (s.active === null) return
    const exercises = s.active.exercises.map((ex, i) => (i === exerciseIndex ? fn(ex) : ex))
    const active: ActiveWorkout = { ...s.active, ...extra, exercises, updatedAt: now() }
    setState({ active })
    scheduleActive(active)
  }

  function programExerciseFor(active: ActiveWorkout, exercise: ActiveExercise): ProgramExercise | undefined {
    return (getState().program.workouts[active.letter] ?? []).find((pe) => pe.id === exercise.id)
  }

  // --- debounced autosave (NOTES §2) ---------------------------------------

  let programTimer: ReturnType<typeof setTimeout> | null = null
  let pendingProgram: Program | null = null
  let activeTimer: ReturnType<typeof setTimeout> | null = null
  // Wrapped so "no pending write" (null) is distinguishable from "pending
  // write of null", i.e. clearing the active workout.
  let pendingActive: { value: ActiveWorkout | null } | null = null

  function flushProgram(): void {
    if (programTimer !== null) {
      clearTimeout(programTimer)
      programTimer = null
    }
    if (pendingProgram !== null) {
      const toSave = pendingProgram
      pendingProgram = null
      void storage.saveProgram(toSave)
    }
  }
  function flushActive(): void {
    if (activeTimer !== null) {
      clearTimeout(activeTimer)
      activeTimer = null
    }
    if (pendingActive !== null) {
      const toSave = pendingActive.value
      pendingActive = null
      void storage.saveActive(toSave)
    }
  }
  function flushPending(): void {
    flushProgram()
    flushActive()
  }
  function scheduleProgram(program: Program): void {
    pendingProgram = program
    if (programTimer !== null) clearTimeout(programTimer)
    programTimer = setTimeout(flushProgram, programDelay)
  }
  function scheduleActive(active: ActiveWorkout | null): void {
    pendingActive = { value: active }
    if (activeTimer !== null) clearTimeout(activeTimer)
    activeTimer = setTimeout(flushActive, activeDelay)
  }
  /**
   * Discards a pending debounced write without saving it — used right
   * before an authoritative, immediately-awaited write (finishing a
   * workout, a unit regrid, setup, import) so a stale timer can't fire
   * afterwards and clobber it (NOTES §2, §10).
   */
  function cancelProgramTimer(): void {
    if (programTimer !== null) clearTimeout(programTimer)
    programTimer = null
    pendingProgram = null
  }
  function cancelActiveTimer(): void {
    if (activeTimer !== null) clearTimeout(activeTimer)
    activeTimer = null
    pendingActive = null
  }

  // --- hydrate (NOTES §6, B4) -----------------------------------------------

  async function hydrate(): Promise<void> {
    if (state.status !== 'loading') return
    const hydrated = await storage.hydrate()
    if (hydrated.program !== null) seedIds(hydrated.program, hydrated.active)
    setState({
      status: hydrated.program !== null ? 'ready' : 'setup',
      settings: hydrated.settings ?? defaultSettings(),
      program: hydrated.program ?? emptyProgram('lb', now()),
      sessions: hydrated.sessions,
      active: hydrated.active,
    })
  }

  // --- actions ---------------------------------------------------------

  const actions: AppActions = {
    async completeSetup(input: SetupInput): Promise<void> {
      let program: Program
      let sessions: Session[] = []

      if (input.choice.kind === 'template') {
        program = buildProgramFromTemplate(input.unit, input.choice.weights, now())
      } else {
        program =
          input.choice.programCsv !== undefined
            ? resolveImportedProgram(parseProgramCsv(input.choice.programCsv), now()).program
            : buildProgramFromTemplate(input.unit, [], now())
        if (input.choice.workoutsCsv !== undefined) {
          sessions = parseHevyCsv(input.choice.workoutsCsv).sessions
        }
      }

      const settings: Settings = { ...getState().settings, userName: input.userName, unit: input.unit }

      cancelProgramTimer()
      cancelActiveTimer()
      setState({ status: 'ready', program, settings, sessions, active: null })

      await storage.saveProgram(program)
      await storage.saveSettings(settings)
      if (sessions.length > 0) await storage.putSessions(sessions)
    },

    updateSettings(patch): void {
      const settings = { ...getState().settings, ...patch }
      setState({ settings })
      void storage.saveSettings(settings)
    },

    async switchUnit(unit, regridProgram): Promise<void> {
      const s = getState()
      // Declining the re-grid cancels the switch outright. Letting the
      // settings unit move while the program stayed behind produced a UI that
      // showed program-unit numbers under a display-unit header, converted
      // `previous` values from the wrong unit, and listed plate hints for
      // plates that aren't on the bar. `program.unit === settings.unit` is an
      // invariant now; see the note on `switchUnit` in contract.ts.
      if (!regridProgram) return
      if (s.program.unit === unit && s.settings.unit === unit) return

      const didRegrid = s.program.unit !== unit
      let program = s.program

      if (didRegrid) {
        const meta = unitMeta(unit)
        const fromUnit = s.program.unit
        const workouts = { A: [], B: [], C: [], D: [] } as Record<WorkoutLetter, ProgramExercise[]>
        for (const letter of LETTERS) {
          workouts[letter] = (s.program.workouts[letter] ?? []).map((exercise) => {
            const weight = roundToIncrement(convertWeight(exercise.weight, fromUnit, unit), meta.roundingGrid)
            const convertedInc = roundToIncrement(
              convertWeight(exercise.increment, fromUnit, unit),
              meta.roundingGrid,
            )
            const increment = convertedInc > 0 ? convertedInc : meta.minPlate
            const next: ProgramExercise = { ...exercise, weight, increment }
            if (exercise.base !== undefined) {
              next.base = roundToIncrement(convertWeight(exercise.base, fromUnit, unit), meta.roundingGrid)
            }
            return next
          })
        }
        program = { ...s.program, unit, workouts, updatedAt: now() }
      }

      const settings = { ...s.settings, unit }
      setState(didRegrid ? { settings, program } : { settings })
      await storage.saveSettings(settings)
      if (didRegrid) {
        // The regrid write is authoritative; a stale debounced edit from
        // before the switch must not land on top of it afterwards.
        cancelProgramTimer()
        await storage.saveProgram(program)
      }
    },

    updateExercise(letter, index, patch): void {
      const s = getState()
      const list = s.program.workouts[letter] ?? []
      const existing = list[index]
      if (existing === undefined) return

      const meta = unitMeta(s.program.unit)
      const next: ProgramExercise = { ...existing, ...patch }
      // NOTES §5 B5: clamp `increment` to at least the unit's smallest
      // plate on commit — 0 (or negative) would silently freeze
      // progression forever.
      if (patch.increment !== undefined) {
        next.increment = patch.increment >= meta.minPlate ? patch.increment : meta.minPlate
      }
      // NOTES §5 #6: clamp a corrupt stage into range.
      if (patch.stage !== undefined) {
        next.stage = patch.stage <= 0 ? 0 : patch.stage >= 2 ? 2 : 1
      }
      if (patch.weight !== undefined) next.weight = Math.max(0, patch.weight)
      if (patch.base !== undefined) next.base = Math.max(0, patch.base)
      // T3 only ever has stage 0 (NOTES §5, scheme ladder has one entry).
      if (next.tier === 3) next.stage = 0

      const nextList = list.map((e, i) => (i === index ? next : e))
      const program: Program = {
        ...s.program,
        workouts: { ...s.program.workouts, [letter]: nextList },
        updatedAt: now(),
      }
      setState({ program })
      scheduleProgram(program)
    },

    addExercise(letter): void {
      const s = getState()
      const list = s.program.workouts[letter] ?? []
      const meta = unitMeta(s.program.unit)
      const newExercise: ProgramExercise = {
        id: freshId(`${letter}x`),
        name: 'New exercise',
        tier: 3,
        weight: 0,
        stage: 0,
        increment: meta.defaultIncrement,
        restSeconds: 75,
      }
      const program: Program = {
        ...s.program,
        workouts: { ...s.program.workouts, [letter]: [...list, newExercise] },
        updatedAt: now(),
      }
      setState({ program })
      scheduleProgram(program)
    },

    removeExercise(letter, index): void {
      const s = getState()
      const list = s.program.workouts[letter] ?? []
      if (index < 0 || index >= list.length) return
      const nextList = list.filter((_, i) => i !== index)
      const program: Program = {
        ...s.program,
        workouts: { ...s.program.workouts, [letter]: nextList },
        updatedAt: now(),
      }
      setState({ program })
      scheduleProgram(program)
    },

    moveExercise(letter, index, direction): void {
      const s = getState()
      const list = s.program.workouts[letter] ?? []
      const target = index + direction
      if (index < 0 || index >= list.length || target < 0 || target >= list.length) return
      const a = list[index]
      const b = list[target]
      if (a === undefined || b === undefined) return
      const nextList = list.slice()
      nextList[index] = b
      nextList[target] = a
      const program: Program = {
        ...s.program,
        workouts: { ...s.program.workouts, [letter]: nextList },
        updatedAt: now(),
      }
      setState({ program })
      scheduleProgram(program)
    },

    setLastCompleted(letter): void {
      const s = getState()
      const program: Program = {
        ...s.program,
        last: letter,
        // Clear the date. The reference's `lastsel` handler (543) sets `last`
        // alone, leaving `lastDate` describing a different workout — so the
        // Workouts header would read "Last: Workout C · Mar 3" when C was
        // never done on Mar 3. Screens render the letter without a date
        // instead, which is at least true.
        lastDate: null,
        updatedAt: now(),
      }
      setState({ program })
      scheduleProgram(program)
    },

    startWorkout(letter): void {
      const s = getState()
      if (s.status !== 'ready') return
      const exercises: ActiveExercise[] = (s.program.workouts[letter] ?? []).map((pe) => {
        const sets = prescribedSets(pe.tier, pe.stage, pe.weight)
        return {
          id: pe.id,
          name: pe.name,
          tier: pe.tier,
          stage: pe.stage,
          prescribedWeight: pe.weight,
          restSeconds: pe.restSeconds,
          previous: prevSets(s.sessions, letter, pe.name),
          sets,
        }
      })
      const active: ActiveWorkout = { letter, startedAt: now(), updatedAt: now(), rest: null, exercises }
      cancelActiveTimer()
      setState({ active })
      scheduleActive(active)
    },

    toggleSet(exerciseIndex, setIndex): void {
      const s = getState()
      if (s.active === null) return
      let justChecked = false
      const exercises = s.active.exercises.map((ex, i) => {
        if (i !== exerciseIndex) return ex
        const sets = ex.sets.map((set, j) => {
          if (j !== setIndex) return set
          const done = !set.done
          if (done) {
            justChecked = true
            return {
              ...set,
              done,
              weight: set.weight === '' ? String(set.prescribedWeight) : set.weight,
              reps: set.reps === '' ? String(set.targetReps) : set.reps,
            }
          }
          return { ...set, done }
        })
        return { ...ex, sets }
      })
      const touched = exercises[exerciseIndex]
      const rest: RestTimer | null = justChecked
        ? {
            endsAt: now() + (touched?.restSeconds ?? 90) * 1000,
            totalMs: (touched?.restSeconds ?? 90) * 1000,
            chimed: false,
            lastTickSecond: null,
          }
        : s.active.rest
      const active: ActiveWorkout = { ...s.active, exercises, rest, updatedAt: now() }
      setState({ active })
      scheduleActive(active)
    },

    editSet(exerciseIndex, setIndex, field, value): void {
      const s = getState()
      if (s.active === null) return
      const exercises = s.active.exercises.map((ex, i) => {
        if (i !== exerciseIndex) return ex
        const sets = ex.sets.map((set, j) => (j === setIndex ? { ...set, [field]: value } : set))
        return { ...ex, sets }
      })
      const active: ActiveWorkout = { ...s.active, exercises, updatedAt: now() }
      setState({ active })
      scheduleActive(active)
    },

    addSet(exerciseIndex): void {
      const s = getState()
      if (s.active === null) return
      const exercises = s.active.exercises.map((ex, i) => {
        if (i !== exerciseIndex) return ex
        const last = ex.sets[ex.sets.length - 1]
        const first = ex.sets[0]
        const newSet: ActiveSet = {
          id: freshId('set'),
          prescribedWeight: ex.prescribedWeight,
          targetReps: last !== undefined ? last.targetReps : first?.targetReps ?? 0,
          weight: last !== undefined ? last.weight : formatNumber(ex.prescribedWeight),
          reps: '',
          isAmrap: false,
          isPrescribed: false,
          done: false,
        }
        return { ...ex, sets: [...ex.sets, newSet] }
      })
      const active: ActiveWorkout = { ...s.active, exercises, updatedAt: now() }
      setState({ active })
      scheduleActive(active)
    },

    removeSet(exerciseIndex): void {
      const s = getState()
      if (s.active === null) return
      const exercises = s.active.exercises.map((ex, i) => {
        if (i !== exerciseIndex || ex.sets.length === 0) return ex
        return { ...ex, sets: ex.sets.slice(0, -1) }
      })
      const active: ActiveWorkout = { ...s.active, exercises, updatedAt: now() }
      setState({ active })
      scheduleActive(active)
    },

    liftOptions(exerciseIndex) {
      const s = getState()
      const exercise = s.active?.exercises[exerciseIndex]
      if (s.active === null || exercise === undefined) return []
      return liftOptions(exercise, programExerciseFor(s.active, exercise), s.program.unit)
    },

    switchExercise(exerciseIndex, kind): void {
      const option = actions.liftOptions(exerciseIndex).find((o) => o.kind === kind)
      if (option === undefined) return
      // The rest timer belongs to a set that no longer exists — stop it.
      patchActiveExercise(
        exerciseIndex,
        (ex) => ({
          ...ex,
          prescribedWeight: option.weight,
          stage: option.stage,
          sets: prescribedSets(ex.tier, option.stage, option.weight),
          switched: {
            kind,
            from: { prescribedWeight: ex.prescribedWeight, stage: ex.stage, sets: ex.sets },
          },
        }),
        { rest: null },
      )
    },

    undoSwitch(exerciseIndex): void {
      patchActiveExercise(exerciseIndex, (ex) => {
        if (ex.switched === undefined) return ex
        const { switched, ...rest } = ex
        return {
          ...rest,
          prescribedWeight: switched.from.prescribedWeight,
          stage: switched.from.stage,
          sets: switched.from.sets,
        }
      })
    },

    discardWorkout(): void {
      cancelActiveTimer()
      setState({ active: null })
      void storage.saveActive(null)
    },

    previewFinish() {
      const s = getState()
      if (s.active === null) return []
      return evaluateWorkout(s.active, s.program)
    },

    async saveWorkout(weightOverrides): Promise<SaveOutcome> {
      const s = getState()
      if (s.active === null) {
        throw new Error('saveWorkout: no workout is in progress')
      }
      // Refuse an empty workout. The reference's `finishSave` (256–267) has no
      // such guard, so tapping Finish without checking anything off writes a
      // zero-set session into history *and* advances `program.last`, costing
      // the user their place in the A→B→C→D cycle for a workout they never
      // did. Discard is the action that case wants. The Workout screen
      // disables Finish for the same reason; this is the backstop.
      if (!s.active.exercises.some((ex) => ex.sets.some((set) => set.done))) {
        throw new Error('saveWorkout: nothing was logged — discard the workout instead')
      }
      const active = s.active
      const results = evaluateWorkout(active, s.program)
      const resultsById = new Map(results.map((r) => [r.exerciseId, r]))

      const currentList = s.program.workouts[active.letter] ?? []
      const nextList = currentList.map((pe) => {
        const result = resultsById.get(pe.id)
        // Untouched — including an exercise added to the program mid-workout
        // that has no result at all — is a strict no-op, `base` included
        // (NOTES §5): skip the write entirely rather than reassigning
        // values that merely happen to be equal, so an explicit `base:
        // undefined` key can never appear where the field was absent.
        if (result === undefined || result.outcome === 'untouched') return pe

        const hasOverride = Object.prototype.hasOwnProperty.call(weightOverrides, pe.id)
        const overrideValue = hasOverride ? weightOverrides[pe.id] : undefined
        const weight = overrideValue !== undefined ? overrideValue : result.nextWeight

        const updated: ProgramExercise = { ...pe, weight, stage: result.nextStage }
        // `nextBase` comes from the engine, never from the user's weight
        // override — the two are independent fields tracking different
        // things (NOTES §5 #3/#4), and letting an edited weight silently
        // redirect `base` would be its own, different bug.
        if (pe.tier === 2) updated.base = result.nextBase
        return updated
      })

      const nextProgram: Program = {
        ...s.program,
        workouts: { ...s.program.workouts, [active.letter]: nextList },
        last: active.letter,
        lastDate: isoLocal(sessionStartedAt(active.startedAt)),
        updatedAt: now(),
      }

      const exercises: SessionExercise[] = []
      for (const ex of active.exercises) {
        const doneSets: LoggedSet[] = ex.sets
          .filter((set) => set.done)
          .map((set) => ({ weight: toNumber(set.weight), reps: toNumber(set.reps) }))
        if (doneSets.length > 0) exercises.push({ name: ex.name, sets: doneSets })
      }

      const startedAt = sessionStartedAt(active.startedAt)
      const session: Session = {
        id: appSessionId(active.startedAt),
        startedAt,
        date: isoLocal(startedAt),
        letter: active.letter,
        minutes: Math.max(0, Math.round((now() - active.startedAt) / 60_000)),
        source: 'app',
        unit: s.program.unit,
        exercises,
        results: results.map((r) => ({ name: r.name, message: r.message })),
      }

      const bests = newBests(s.sessions, session)

      // Cancel any stale debounced program/active edit before the
      // authoritative write — otherwise a 700ms/1200ms timer armed during
      // the workout fires *after* this save and silently overwrites the
      // just-progressed program or re-arms the just-cleared active workout
      // (NOTES §2, §10 — the one place an off-by-timing bug would corrupt
      // next week's weights with no visible symptom).
      cancelProgramTimer()
      cancelActiveTimer()

      // Session first, then the program, then clearing `active` — so a
      // mid-write failure fails toward "session logged, program not yet
      // advanced" (the user can re-finish) rather than "program advanced,
      // no session exists" (silently wrong history with no way back).
      await storage.putSession(session)
      await storage.saveProgram(nextProgram)
      await storage.saveActive(null)

      setState({ program: nextProgram, sessions: [session, ...s.sessions], active: null })

      return { session, newBests: bests }
    },

    adjustRest(deltaSeconds): void {
      const s = getState()
      if (s.active === null || s.active.rest === null) return
      const rest = s.active.rest
      const next: RestTimer =
        deltaSeconds > 0
          ? {
              endsAt: rest.endsAt + deltaSeconds * 1000,
              totalMs: rest.totalMs + deltaSeconds * 1000,
              chimed: false,
              lastTickSecond: null,
            }
          : { ...rest, endsAt: rest.endsAt + deltaSeconds * 1000 }
      const active: ActiveWorkout = { ...s.active, rest: next, updatedAt: now() }
      setState({ active })
      scheduleActive(active)
    },

    skipRest(): void {
      const s = getState()
      if (s.active === null) return
      const active: ActiveWorkout = { ...s.active, rest: null, updatedAt: now() }
      setState({ active })
      scheduleActive(active)
    },

    previousSets(letter, exerciseName) {
      return prevSets(getState().sessions, letter, exerciseName)
    },

    async importWorkoutsCsv(text): Promise<ImportSummary> {
      try {
        const result = parseHevyCsv(text)
        if (result.sessions.length > 0) {
          await storage.putSessions(result.sessions)
          setState((s) => {
            const byId = new Map(s.sessions.map((session) => [session.id, session]))
            for (const session of result.sessions) byId.set(session.id, session)
            return { sessions: [...byId.values()].sort((a, b) => b.startedAt - a.startedAt) }
          })
        }
        return { imported: result.sessions.length, skipped: result.skippedSetType + result.skippedUnusable }
      } catch (err) {
        return { imported: 0, skipped: 0, error: errorMessage(err) }
      }
    },

    async importProgramCsv(text): Promise<ImportSummary> {
      try {
        const raw = parseProgramCsv(text)
        const { program, skipped } = resolveImportedProgram(raw, now())
        cancelProgramTimer()
        await storage.saveProgram(program)
        setState({ program, status: 'ready' })
        const imported = LETTERS.reduce((total, letter) => total + program.workouts[letter].length, 0)
        return { imported, skipped }
      } catch (err) {
        return { imported: 0, skipped: 0, error: errorMessage(err) }
      }
    },

    exportWorkoutsCsv() {
      return workoutsCsv(getState().sessions)
    },

    exportProgramCsv() {
      return programCsv(getState().program)
    },

    async resetEverything(): Promise<void> {
      cancelProgramTimer()
      cancelActiveTimer()
      await storage.clear()
      setState({
        status: 'setup',
        settings: defaultSettings(),
        program: emptyProgram('lb', now()),
        sessions: [],
        active: null,
      })
    },
  }

  return { getState, subscribe, actions, hydrate, flushPending }
}

/**
 * React binding: one `AppStoreEngine` per component instance, subscribed
 * with `useSyncExternalStore`. Hydrates once on mount and flushes any
 * pending debounced write on tab-hide / page-hide / unload (NOTES §2).
 */
export function useAppStore(storage?: StorageAdapter): AppStore {
  const engineRef = useRef<AppStoreEngine | null>(null)
  engineRef.current ??= createAppStore({ storage })
  const engine = engineRef.current

  const state = useSyncExternalStore(engine.subscribe, engine.getState)

  useEffect(() => {
    void engine.hydrate()
  }, [engine])

  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') engine.flushPending()
    }
    const onPageHide = (): void => engine.flushPending()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onPageHide)
    }
  }, [engine])

  return useMemo(() => ({ ...state, actions: engine.actions }), [state, engine])
}
