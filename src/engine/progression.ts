/**
 * `evaluate()` — the GZCLP progression decision for one exercise — and
 * `evaluateWorkout()`, which runs it across a finished workout.
 *
 * Reference: `evaluate` (239–255):
 * ```
 * function evaluate(){
 *   return A.ex.map(x=>{
 *     const pe=(P.workouts[A.w]||[]).find(e=>e.id===x.id);const inc=pe?num(pe.inc):5;
 *     const rx=x.sets.filter(s=>s.rx), did=x.sets.some(s=>s.done);
 *     let nw=x.tw,nst=x.st,cls="",msg,nb=pe?pe.base:undefined;
 *     if(!did)return{x,pe,nw,nst,nb,cls:"",msg:"Not done — stays at "+fmt(x.tw)+" lb, "+slabel(x.tier,x.st)};
 *     const ok=rx.length>0&&rx.every(s=>s.done&&num(s.w)>=s.tw&&num(s.r)>=s.tr);
 *     if(x.tier===3){const last=rx[rx.length-1];if(last&&last.done&&num(last.r)>=25&&num(last.w)>=x.tw){nw=x.tw+inc;cls="hit";msg="Last set "+num(last.r)+" reps → "+fmt(nw)+" lb"}else msg="Stay at "+fmt(x.tw)+" lb until last set hits 25"}
 *     else if(ok){nw=x.tw+inc;cls="hit";msg="Hit it → "+fmt(nw)+" lb, "+slabel(x.tier,x.st)}
 *     else if(x.st<2){nst=x.st+1;cls="miss";msg="Missed → "+slabel(x.tier,nst)+" at "+fmt(x.tw)+" lb"}
 *     else if(x.tier===1){nw=r5(x.tw*.85);nst=0;cls="miss";msg="Missed final stage → reset to "+fmt(nw)+" lb, 5×3+"}
 *     else{nw=num(nb||x.tw)+2*inc;nst=0;cls="miss";msg="Missed final stage → restart 3×10 at "+fmt(nw)+" lb"}
 *     if(x.tier===2&&x.st===0)nb=x.tw;
 *     if(x.tier===2&&x.st===2&&nst===0)nb=nw;
 *     return{x,pe,nw,nst,nb,cls,msg};
 *   });
 * }
 * ```
 *
 * Several places here deliberately diverge from that code — see NOTES.md
 * §5 "Divergences from the written rules — decisions taken". Each is
 * flagged in a comment at the point of divergence so a later reader doesn't
 * "fix" it back to matching the reference.
 */

import type {
  ActiveExercise,
  ActiveWorkout,
  EvaluateInput,
  EvaluateResult,
  Outcome,
  Program,
  Stage,
} from '../types'
import { clampStage, stageLabel } from './schemes'
import { formatWeight } from './format'
import { effectiveIncrement, resetWeight, switchSummary } from './cantLift'

// Reference's T3 progression threshold (line 246: `num(last.r)>=25`). It's a
// progression rule, not a ladder fact, so it lives here rather than in
// schemes.ts — the T3 scheme's own target is 15 reps (`3×15+`); 25 is the
// AMRAP bar that triggers advancing to the next weight.
const T3_PROGRESS_REPS = 25

/** `num()` from the reference (174): blank/non-numeric input reads as 0, never NaN. */
function toNumber(raw: string): number {
  const n = Number.parseFloat(raw)
  return Number.isFinite(n) ? n : 0
}

function result(
  exercise: ActiveExercise,
  nextWeight: number,
  nextStage: Stage,
  nextBase: number | undefined,
  outcome: Outcome,
  message: string,
): EvaluateResult {
  return {
    exerciseId: exercise.id,
    name: exercise.name,
    tier: exercise.tier,
    nextWeight,
    nextStage,
    nextBase,
    outcome,
    message,
  }
}

/**
 * The normal decision, run against the switched prescription when the lifter
 * used "Couldn't lift it" — the switch already rewrote `prescribedWeight` and
 * `stage`, so the rules need no special case. Two additions on top:
 *
 * - The result line is prefixed with the switch ("Reset to 5×3+ at 160 lb ·
 *   Hit it → 165 lb, 5×3+"), so the summary and the session log say why.
 * - T2 moved from 3×10 to 3×8: the session evaluates at stage 1, which would
 *   leave `base` alone, but the 3×10 weight *was* attempted today — so `base`
 *   records it, exactly as a 3×10 session (hit or miss) does. A T2 reset
 *   evaluates at stage 0 and already sets `base` to the reset weight.
 */
export function evaluate(input: EvaluateInput): EvaluateResult {
  const decided = evaluateRules(input)
  const { exercise } = input
  const sw = exercise.switched
  if (sw === undefined) return decided

  let nextBase = decided.nextBase
  if (exercise.tier === 2 && sw.kind === 'stage' && sw.from.stage === 0 && decided.outcome !== 'untouched') {
    nextBase = sw.from.prescribedWeight
  }
  return { ...decided, nextBase, message: `${switchSummary(exercise, input.unit)} · ${decided.message}` }
}

function evaluateRules(input: EvaluateInput): EvaluateResult {
  const { exercise, programExercise, unit } = input
  const tw = exercise.prescribedWeight
  // NOTES §5 divergence 6 / B6: clamp a corrupt stage (e.g. 3) into range
  // *before* running the branch logic below, so a hit at a corrupt stage
  // just continues at the clamped stage instead of being forced into a
  // reset. (A miss at a clamped stage 2 legitimately reaches the reset
  // branch — that's not corruption, that's genuinely being at the final
  // stage and missing.)
  const stage = clampStage(exercise.stage)

  // NOTES §5 divergence 5 / B5: `increment` must never be 0 — that silently
  // freezes progression forever. The program editor clamps on blur; the
  // engine falls back to the unit's smallest plate defensively too, so a
  // corrupt stored value (or a deleted program entry, handled below) can't
  // freeze a lifter. Shared with the "Couldn't lift it" options.
  const inc = effectiveIncrement(programExercise, unit)

  const rxSets = exercise.sets.filter((s) => s.isPrescribed)

  // NOTES §5 divergence 2: the reference computes `did` from *any* set,
  // including ones the lifter added mid-workout (`x.sets.some(s=>s.done)`).
  // That means logging one extra added set — and none of the prescribed
  // ones — advances the stage, which contradicts both "extra sets don't
  // count" and "an exercise with no completed sets stays unchanged".
  // Decision taken in NOTES: follow the written rules, not the reference.
  // `did` here is prescribed-sets-only.
  const did = rxSets.some((s) => s.done)

  if (!did) {
    // Early return, matching the reference's early return at line 244 — the
    // T2 `base` bookkeeping below must never run for an untouched exercise.
    return result(
      exercise,
      tw,
      stage,
      exercise.tier === 2 ? programExercise?.base : undefined,
      'untouched',
      `Not done — stays at ${formatWeight(tw, unit)}, ${stageLabel(exercise.tier, stage)}`,
    )
  }

  if (exercise.tier === 3) {
    const last = rxSets[rxSets.length - 1]
    const lastReps = last !== undefined ? toNumber(last.reps) : 0
    const lastWeight = last !== undefined ? toNumber(last.weight) : 0
    // NOTES §5 divergence 1: T3 progression also requires weight >=
    // prescribed, not just 25+ reps on the last set — 25 reps at a lighter
    // weight does not progress. Ported as the reference has it (246).
    if (last !== undefined && last.done && lastReps >= T3_PROGRESS_REPS && lastWeight >= tw) {
      const nextWeight = tw + inc
      return result(
        exercise,
        nextWeight,
        stage,
        undefined,
        'hit',
        `Last set ${lastReps} reps → ${formatWeight(nextWeight, unit)}`,
      )
    }
    return result(
      exercise,
      tw,
      stage,
      undefined,
      'hold',
      `Stay at ${formatWeight(tw, unit)} until last set hits ${T3_PROGRESS_REPS}`,
    )
  }

  // T1 / T2 from here on.
  const hit =
    rxSets.length > 0 &&
    rxSets.every((s) => s.done && toNumber(s.weight) >= s.prescribedWeight && toNumber(s.reps) >= s.targetReps)

  let nextWeight: number
  let nextStage: Stage
  let outcome: Outcome
  let message: string

  if (hit) {
    nextWeight = tw + inc
    nextStage = stage
    outcome = 'hit'
    message = `Hit it → ${formatWeight(nextWeight, unit)}, ${stageLabel(exercise.tier, nextStage)}`
  } else if (stage < 2) {
    nextStage = stage === 0 ? 1 : 2
    nextWeight = tw
    outcome = 'miss'
    message = `Missed → ${stageLabel(exercise.tier, nextStage)} at ${formatWeight(tw, unit)}`
  } else if (exercise.tier === 1) {
    nextWeight = resetWeight(tw, unit)
    nextStage = 0
    outcome = 'miss'
    message = `Missed final stage → reset to ${formatWeight(nextWeight, unit)}, ${stageLabel(1, 0)}`
  } else {
    // tier === 2, final-stage (3×6) miss: reset to base + 2 increments.
    //
    // NOTES §5 divergence 4, "the ||-zero trap".
    //
    // The rule is "last 3×10 weight + 2 increments", applied as written when
    // `base` is known — *including* when that lands above the weight just
    // missed. That happens when few hits occurred at 3×8/3×6, and it is
    // textbook GZCLP, so it is not clamped away. (An earlier revision of
    // NOTES called for a universal clamp; that was wrong and forecloses a
    // legitimate case. See NOTES §5 divergence 4 for the corrected decision.)
    //
    // The genuine bug is the fallback. The reference does
    // `num(nb||x.tw)+2*inc`, so when `base` is 0 or undefined — a program
    // built from a template, or imported from a CSV with no
    // `t2_reset_base_lbs` column — it substitutes the just-missed weight and
    // *then* adds two increments, resetting a failing lifter above the weight
    // they just failed at, with no 3×10 history to justify it. With no base to
    // work from, restart 3×10 at the missed weight instead.
    const base = programExercise?.base
    const hasBase = base !== undefined && base !== 0
    nextWeight = hasBase ? base + 2 * inc : tw
    nextStage = 0
    outcome = 'miss'
    message = `Missed final stage → restart ${stageLabel(2, 0)} at ${formatWeight(nextWeight, unit)}`
  }

  // T2-only `base` bookkeeping, keyed off the stage that was *evaluated*
  // (the pre-update `stage`, not `nextStage`) — NOTES §5 lines 251–252.
  let nextBase: number | undefined = exercise.tier === 2 ? programExercise?.base : undefined
  if (exercise.tier === 2) {
    // NOTES §5 divergence 3: this fires on a 3×10 *miss* too (251 isn't
    // gated on outcome) — `base` means "most recent 3×10 weight attempted",
    // not "last successful one". Ported as written.
    if (stage === 0) nextBase = tw
    if (stage === 2 && nextStage === 0) nextBase = nextWeight
  }

  return result(exercise, nextWeight, nextStage, nextBase, outcome, message)
}

/**
 * Runs `evaluate` across every exercise in a finished workout, looking up
 * each one's live program entry by id within the workout's own letter.
 * Reference: the `A.ex.map(...)` body of `evaluate()` (240–241), minus the
 * per-exercise decision logic factored out above.
 */
export function evaluateWorkout(workout: ActiveWorkout, program: Program): EvaluateResult[] {
  const programExercises = program.workouts[workout.letter] ?? []
  return workout.exercises.map((exercise) => {
    const programExercise = programExercises.find((e) => e.id === exercise.id)
    return evaluate({ exercise, programExercise, unit: program.unit })
  })
}
