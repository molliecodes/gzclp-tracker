/**
 * The API every screen calls. Written before the parallel phase-2 work so the
 * state implementation and the five screens are built against one shape.
 *
 * Rules this encodes:
 *
 * - **Screens never touch Dexie and never import from `src/data/`.** They call
 *   these actions; the implementation owns persistence, debouncing, and the
 *   `flushP()`-equivalent on tab hide (NOTES §2).
 * - **Screens never pass a unit into an engine call.** Weight display goes
 *   through `useDisplay()` (src/ui/display.tsx). The one exception is the
 *   finish summary, which shows engine-authored message strings verbatim.
 * - **The active workout's set inputs are edited as raw strings**, so a
 *   half-typed "13" isn't coerced to 13 and bounced back into the field
 *   mid-keystroke (NOTES §6).
 */

import type {
  ActiveWorkout,
  EvaluateResult,
  LiftOption,
  LiftSwitchKind,
  LoggedSet,
  Program,
  ProgramExercise,
  Session,
  Settings,
  Stage,
  Tier,
  Unit,
  WorkoutLetter,
} from '../types'

/**
 * `loading` until `hydrate()` resolves — nothing renders a screen before then,
 * so the app can't flash Home over a workout in progress (NOTES §6, B4).
 * `setup` when there is no stored program yet.
 */
export type AppStatus = 'loading' | 'setup' | 'ready'

export interface AppState {
  status: AppStatus
  settings: Settings
  program: Program
  /** Newest first. */
  sessions: Session[]
  active: ActiveWorkout | null
}

// ---------------------------------------------------------------------------
// First-run setup
// ---------------------------------------------------------------------------

/** One row of the "enter your starting weights" step. */
export interface SetupLiftWeight {
  letter: WorkoutLetter
  exerciseId: string
  weight: number
}

export type SetupChoice =
  | { kind: 'template'; weights: SetupLiftWeight[] }
  | { kind: 'import'; workoutsCsv?: string; programCsv?: string }

export interface SetupInput {
  userName: string
  unit: Unit
  choice: SetupChoice
}

// ---------------------------------------------------------------------------
// Import / export
// ---------------------------------------------------------------------------

export interface ImportSummary {
  /** Sessions or exercises written. */
  imported: number
  /** Rows the importer could not use — see `src/data/csv/hevy.ts`. */
  skipped: number
  /** Present when the file could not be read at all. */
  error?: string
}

// ---------------------------------------------------------------------------
// Finishing a workout
// ---------------------------------------------------------------------------

export interface SaveOutcome {
  session: Session
  /** Drives the "New best: …" toast and the party mood. */
  newBests: Array<{ name: string; weight: number }>
}

export interface AppActions {
  // --- setup ------------------------------------------------------------
  completeSetup(input: SetupInput): Promise<void>

  // --- settings ---------------------------------------------------------
  updateSettings(patch: Partial<Settings>): void
  /**
   * Switches the unit you lift in.
   *
   * **History is never rewritten** (NOTES §4, B2) — every session keeps the
   * unit it was recorded in and converts at display time. That guarantee is
   * the whole point and is unaffected by this call.
   *
   * The program's *next weights* are different: they have to sit on a grid
   * you can actually load, so switching re-grids them. `regridProgram: false`
   * therefore **cancels the switch entirely** rather than leaving the program
   * in one unit while the UI reads in another.
   *
   * That divergence was the original design and it was wrong. Two independent
   * screen builds hit the same wall: the set-row inputs would show
   * program-unit numbers under a display-unit header, `previous` values would
   * convert from the wrong unit, and the plate hint would list plates that
   * aren't on your bar. The invariant `program.unit === settings.unit` removes
   * all of it, and the user-facing choice is simply confirm or cancel.
   */
  switchUnit(unit: Unit, regridProgram: boolean): Promise<void>

  // --- program (autosaves, debounced) -----------------------------------
  updateExercise(letter: WorkoutLetter, index: number, patch: Partial<ProgramExercise>): void
  addExercise(letter: WorkoutLetter): void
  removeExercise(letter: WorkoutLetter, index: number): void
  /** Reorders within a workout; a no-op at either end of the list. */
  moveExercise(letter: WorkoutLetter, index: number, direction: -1 | 1): void
  /** Sets which workout counts as last completed, so "up next" follows it. */
  setLastCompleted(letter: WorkoutLetter): void

  // --- workout mode -----------------------------------------------------
  /** Snapshots the prescription, including each exercise's frozen weight. */
  startWorkout(letter: WorkoutLetter): void
  /**
   * Checks or unchecks a set. On check, fills blank weight/reps from the
   * prescription and starts the rest timer (reference line 516).
   */
  toggleSet(exerciseIndex: number, setIndex: number): void
  editSet(exerciseIndex: number, setIndex: number, field: 'weight' | 'reps', value: string): void
  addSet(exerciseIndex: number): void
  /** Pops the last set. See NOTES §5 divergence 7 for why that matters. */
  removeSet(exerciseIndex: number): void
  /**
   * "Couldn't lift it" choices for one exercise, weights in the program's
   * unit. Empty for a T3, or for an exercise already switched (Undo first).
   */
  liftOptions(exerciseIndex: number): LiftOption[]
  /**
   * Replaces today's sets for that exercise with fresh ones for the chosen
   * option's scheme and weight, and stops the rest timer. A no-op if the
   * option isn't currently offered.
   */
  switchExercise(exerciseIndex: number, kind: LiftSwitchKind): void
  /** Restores the weight, stage and sets the switch replaced, exactly. */
  undoSwitch(exerciseIndex: number): void
  discardWorkout(): void
  /** Preview for the finish sheet. Writes nothing. */
  previewFinish(): EvaluateResult[]
  /**
   * Applies progression and saves. `weightOverrides` is keyed by exercise id,
   * carrying any next-weight the user edited on the summary — in the
   * program's unit, since that is where the values land.
   *
   * **Rejects when nothing was logged.** Saving an empty workout would write a
   * zero-set session and still advance `program.last`, which costs the user
   * their place in the rotation for a workout they never did. Screens should
   * disable Finish in that state and offer Discard; this rejection is the
   * backstop, not the user-facing path.
   */
  saveWorkout(weightOverrides: Record<string, number>): Promise<SaveOutcome>

  // --- rest timer -------------------------------------------------------
  adjustRest(deltaSeconds: number): void
  skipRest(): void

  // --- history ----------------------------------------------------------
  /** Sets from the last time this workout letter was performed. */
  previousSets(letter: WorkoutLetter, exerciseName: string): LoggedSet[] | null

  // --- backup -----------------------------------------------------------
  importWorkoutsCsv(text: string): Promise<ImportSummary>
  importProgramCsv(text: string): Promise<ImportSummary>
  exportWorkoutsCsv(): string
  exportProgramCsv(): string
  /** Wipes everything and returns to first-run setup. */
  resetEverything(): Promise<void>
}

export type AppStore = AppState & { actions: AppActions }

/**
 * Default template: the A–D structure (which lifts, tiers, rest seconds) with
 * **no weights** — those come from setup. Deliberately not the reference's
 * `SEED`, whose weights are one person's working weights (NOTES §2).
 */
export interface TemplateExercise {
  name: string
  tier: Tier
  stage: Stage
  restSeconds: number
}

export type ProgramTemplate = Record<WorkoutLetter, TemplateExercise[]>

/** Non-null assertions are banned repo-wide; this is the guard to use. */
export function assertReady(state: AppState): asserts state is AppState & { status: 'ready' } {
  if (state.status !== 'ready') {
    throw new Error(`expected a ready store, got "${state.status}"`)
  }
}

export type { Program, Session, Settings }
