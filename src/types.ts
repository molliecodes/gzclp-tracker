/**
 * Shared data model. Written before any parallel work so the engine, storage,
 * and UI agree on one set of shapes.
 *
 * Field names are spelled out rather than copying the reference's terse keys
 * (`w`, `st`, `inc`, `rest`, `tw`, `rx`); NOTES.md has the mapping table.
 */

export type Unit = 'lb' | 'kg'

/** T1 heavy lift, T2 secondary, T3 accessory. */
export type Tier = 1 | 2 | 3

/** Index into a tier's scheme ladder. T3 has only stage 0. */
export type Stage = 0 | 1 | 2

export type WorkoutLetter = 'A' | 'B' | 'C' | 'D'

/**
 * A logged session's slot. `'-'` is an imported workout that didn't come from
 * this program (Hevy title that isn't "Gzclp A".."Gzclp D").
 *
 * Anything deriving the *next* workout must handle `'-'`: the reference's
 * `nextLetter()` does `order.indexOf(P.last)`, and `indexOf` returns -1 for
 * `'-'`, which silently rotates to `order[0]`. See `nextLetter` in
 * engine/schemes.ts for the guard and its test.
 */
export type SessionLetter = WorkoutLetter | '-'

/** `{ sets: 5, reps: 3 }` renders as "5×3+". */
export interface Scheme {
  sets: number
  reps: number
}

// ---------------------------------------------------------------------------
// Program — the live prescription
// ---------------------------------------------------------------------------

export interface ProgramExercise {
  id: string
  name: string
  tier: Tier
  /** Weight for the next session, in `Program.unit`. */
  weight: number
  stage: Stage
  /** Added on a hit. Must stay > 0 — zero silently freezes progression. */
  increment: number
  restSeconds: number
  /**
   * T2 only: the most recent 3×10 weight, recorded whether that session was
   * hit *or* missed (reference line 251). Used by the 3×6-miss reset, which
   * goes to `base + 2 × increment`.
   *
   * May be undefined — a program built from a template, or imported from a CSV
   * without the `t2_reset_base_lbs` column, has never seen a 3×10 session.
   * The reset path must treat 0 and undefined alike without the reference's
   * `||` bug; see NOTES.md "the ||-zero trap".
   */
  base?: number
}

export interface Program {
  /** The unit the weights and increments in this program are expressed in. */
  unit: Unit
  order: WorkoutLetter[]
  workouts: Record<WorkoutLetter, ProgramExercise[]>
  /** Last completed workout; the next one is the letter after it in `order`. */
  last: SessionLetter | null
  /** Local ISO to the minute, e.g. "2026-11-24T19:34". Not UTC. */
  lastDate: string | null
  updatedAt: number
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type CoachBody = 'clay' | 'lilac' | 'mint' | 'sunny' | 'pink'
export type CoachBand = 'teal' | 'violet' | 'coral' | 'sunny' | 'pink'

export interface CoachLook {
  name: string
  body: CoachBody
  band: CoachBand
}

export interface Settings {
  /** Shown in the Home greeting. Never defaulted to a real person's name. */
  userName: string
  unit: Unit
  soundEnabled: boolean
  coach: CoachLook
  /** Phase 4. Opt-in, off by default. */
  pepTalkEnabled: boolean
}

// ---------------------------------------------------------------------------
// Active workout — in progress, survives reload
// ---------------------------------------------------------------------------

export interface ActiveSet {
  /**
   * Stable for the set's lifetime. Weight/reps inputs are uncontrolled and
   * keyed by this, so the 250ms clock tick can never re-key them and steal
   * focus mid-typing. See NOTES.md "the 250ms tick".
   */
  id: string
  /** Prescribed weight, frozen when the workout started. */
  prescribedWeight: number
  targetReps: number
  /** Raw input text, so a half-typed "13" isn't coerced. '' means empty. */
  weight: string
  reps: string
  /** Last prescribed set of a T1/T3 exercise: log the real rep count. */
  isAmrap: boolean
  /**
   * False for sets the user added mid-workout. Added sets are logged to
   * history but excluded from the hit/miss decision.
   */
  isPrescribed: boolean
  done: boolean
}

export interface ActiveExercise {
  /** Matches `ProgramExercise.id`. */
  id: string
  name: string
  tier: Tier
  stage: Stage
  /**
   * Frozen at start(). Evaluation compares against this, not the live program
   * value, so editing the program mid-workout can't retroactively change
   * whether the session counted as a hit.
   */
  prescribedWeight: number
  restSeconds: number
  /** Sets from the last time *this workout letter* was done, or null. */
  previous: LoggedSet[] | null
  sets: ActiveSet[]
  /**
   * Present when "Couldn't lift it" switched today's prescription. The switch
   * writes the new weight/stage straight onto `prescribedWeight`/`stage` (so
   * evaluation, plate hints and added sets just follow it); this keeps what
   * it replaced, verbatim, so Undo can put it back exactly. Optional so a
   * workout persisted before the feature existed still loads.
   */
  switched?: LiftSwitch
}

/**
 * - `stage` same weight, next rung of the ladder
 * - `reset` lighter weight back at the first rung (T1 85%; T2 base + 2 incs)
 */
export type LiftSwitchKind = 'stage' | 'reset'

export interface LiftSwitch {
  kind: LiftSwitchKind
  /** The prescription the lifter couldn't do, and the sets as they stood. */
  from: {
    prescribedWeight: number
    stage: Stage
    sets: ActiveSet[]
  }
}

/** One choice in the "Couldn't lift it" panel. Weight in `Program.unit`. */
export interface LiftOption {
  kind: LiftSwitchKind
  stage: Stage
  weight: number
}

export interface RestTimer {
  /**
   * Absolute epoch ms. Timestamp-based rather than a decrementing counter, so
   * the timer stays correct across a phone sleeping or the tab suspending.
   */
  endsAt: number
  totalMs: number
  /** Chime fires once when the timer runs out. */
  chimed: boolean
  /** Dedupes the 3-2-1 tick so each second only sounds once. */
  lastTickSecond: number | null
}

export interface ActiveWorkout {
  letter: WorkoutLetter
  startedAt: number
  updatedAt: number
  rest: RestTimer | null
  exercises: ActiveExercise[]
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export interface LoggedSet {
  weight: number
  reps: number
}

export interface SessionExercise {
  name: string
  /** Only completed sets, in the order performed. */
  sets: LoggedSet[]
}

export interface Session {
  /**
   * Deterministic, so re-importing the same CSV upserts instead of appending
   * a duplicate history. App sessions use `app:<startedAt>`; imported ones a
   * stable key derived from (title, start_time). The import side honours the
   * export's `source` column and rebuilds the `app:` form for rows this app
   * wrote, so re-importing our own export upserts too. Scheme documented on
   * `hevySessionId` in data/csv/hevy.ts.
   */
  id: string
  /**
   * **Minute-granular.** Mint it with `sessionStartedAt()` from
   * data/sessionId.ts, not a raw `Date.now()`. A CSV export only renders
   * timestamps to the minute, so storing seconds here would make the id the
   * app writes differ from the one a re-import rebuilds — and re-importing
   * our own export would double the user's history.
   *
   * Distinct from `ActiveWorkout.startedAt`, which keeps full precision
   * because the elapsed clock and `minutes` are measured from it.
   */
  startedAt: number
  /** Local ISO to the minute, matching `Program.lastDate`. */
  date: string
  letter: SessionLetter
  minutes: number
  source: 'app' | 'hevy'
  /**
   * The unit this session's weights were recorded in. Stored per session so a
   * later unit switch re-labels history at display time instead of rewriting
   * it. See NOTES.md "units".
   */
  unit: Unit
  exercises: SessionExercise[]
  /** Per-exercise progression messages shown on the finish summary. */
  results?: Array<{ name: string; message: string }>
}

// ---------------------------------------------------------------------------
// Progression
// ---------------------------------------------------------------------------

/**
 * - `hit`      every prescribed set made → weight goes up, stage holds
 * - `miss`     → next stage at the same weight, or a reset at the last stage
 * - `hold`     T3 below 25 reps on the AMRAP set: nothing changes
 * - `untouched` no prescribed set completed: nothing changes, including `base`
 */
export type Outcome = 'hit' | 'miss' | 'hold' | 'untouched'

export interface EvaluateInput {
  /** Frozen prescription plus what was actually logged. */
  exercise: ActiveExercise
  /**
   * The *current* program entry, which supplies `increment` and `base`. The
   * reference reads both live at finish time (line 241) while taking weight
   * from the frozen snapshot; that asymmetry is ported deliberately.
   * Undefined if the exercise was deleted from the program mid-workout.
   */
  programExercise: ProgramExercise | undefined
  unit: Unit
}

export interface EvaluateResult {
  exerciseId: string
  name: string
  tier: Tier
  nextWeight: number
  nextStage: Stage
  /** T2 only; undefined for T1/T3. */
  nextBase: number | undefined
  outcome: Outcome
  /** Human-readable explanation for the finish summary. */
  message: string
}

// ---------------------------------------------------------------------------
// Coach moods
// ---------------------------------------------------------------------------

export type Mood = 'happy' | 'party' | 'sleepy' | 'fired'

export interface MoodState {
  mood: Mood
  text: string
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

export interface HydratedState {
  program: Program | null
  settings: Settings | null
  active: ActiveWorkout | null
  sessions: Session[]
}

/**
 * Everything persistent goes through this. Dexie implements it today; a sync
 * backend can implement it later without the UI noticing.
 */
export interface StorageAdapter {
  /**
   * One awaited read of everything needed for the first paint. Deliberately a
   * single call: three stores resolving independently would let the app decide
   * which screen to show before it knows whether a workout is in progress.
   */
  hydrate(): Promise<HydratedState>

  saveProgram(program: Program): Promise<void>
  saveSettings(settings: Settings): Promise<void>
  /** null clears the in-progress workout. */
  saveActive(active: ActiveWorkout | null): Promise<void>

  /** Upsert by id, so repeated imports converge instead of duplicating. */
  putSession(session: Session): Promise<void>
  putSessions(sessions: Session[]): Promise<void>
  listSessions(limit?: number): Promise<Session[]>
  deleteSession(id: string): Promise<void>

  /** Wipe everything. Used by "start over" in Settings. */
  clear(): Promise<void>
}
