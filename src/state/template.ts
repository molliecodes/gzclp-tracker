/**
 * The default GZCLP A–D program structure: which lifts, which tier, and rest
 * periods. Deliberately **no weights** — those are entered during setup
 * (NOTES §2: the reference's `SEED` ships one person's working weights and
 * must never land in source).
 *
 * The tier assignments and rest seconds are standard GZCLP program design
 * (T1 rotates Squat / Overhead Press / Bench Press / Deadlift across A–D;
 * T2 is the usual GZCLP pairing), which NOTES §2 explicitly says may be
 * reused since it isn't personal data. The T3 accessory picks below are
 * invented for this port — not the reference's `SEED` accessory list.
 */

import type { WorkoutLetter } from '../types'
import type { ProgramTemplate, TemplateExercise } from './contract'

const T1_REST = 180
const T2_REST = 150
const T3_REST = 75

function t1(name: string): TemplateExercise {
  return { name, tier: 1, stage: 0, restSeconds: T1_REST }
}

function t2(name: string): TemplateExercise {
  return { name, tier: 2, stage: 0, restSeconds: T2_REST }
}

function t3(name: string): TemplateExercise {
  return { name, tier: 3, stage: 0, restSeconds: T3_REST }
}

export const DEFAULT_TEMPLATE: ProgramTemplate = {
  A: [
    t1('Squat (Barbell)'),
    t2('Bench Press (Barbell)'),
    t3('Lat Pulldown (Cable)'),
    t3('Plank (Bodyweight)'),
  ],
  B: [
    t1('Overhead Press (Barbell)'),
    t2('Deadlift (Barbell)'),
    t3('Seated Cable Row (Cable)'),
    t3('Hanging Leg Raise (Bodyweight)'),
  ],
  C: [
    t1('Bench Press (Barbell)'),
    t2('Squat (Barbell)'),
    t3('Face Pull (Cable)'),
    t3('Calf Raise (Machine)'),
    t3('Crunch (Machine)'),
  ],
  D: [
    t1('Deadlift (Barbell)'),
    t2('Overhead Press (Barbell)'),
    t3('Pull Up (Assisted)'),
    t3('Leg Curl (Machine)'),
    t3('Ab Wheel (Bodyweight)'),
  ],
}

/**
 * Stable id for a template exercise, derived from its position:
 * `"A1"`, `"A2"`, … `"D5"`. `TemplateExercise` carries no id of its own —
 * the template is structure-only — so the first-run setup screen needs a
 * deterministic way to label each row's weight input (`SetupLiftWeight.
 * exerciseId`) that `completeSetup` can match back up when it builds the
 * `Program`. This function is that shared scheme; both sides must use it.
 *
 * Not part of `contract.ts` — flagged in the phase-2 report as a gap another
 * agent building the setup screen needs to know about.
 */
export function templateExerciseId(letter: WorkoutLetter, index: number): string {
  return `${letter}${index + 1}`
}
