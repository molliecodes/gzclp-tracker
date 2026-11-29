import { describe, expect, it } from 'vitest'
import { evaluate, evaluateWorkout } from './progression'
import type { ActiveExercise, ActiveSet, ActiveWorkout, EvaluateInput, Program, ProgramExercise, Stage } from '../types'

let setCounter = 0
function set(overrides: Partial<ActiveSet> = {}): ActiveSet {
  setCounter += 1
  return {
    id: `set-${setCounter}`,
    prescribedWeight: 100,
    targetReps: 3,
    weight: '100',
    reps: '3',
    isAmrap: false,
    isPrescribed: true,
    done: true,
    ...overrides,
  }
}

function exercise(overrides: Partial<ActiveExercise> & { sets: ActiveSet[] }): ActiveExercise {
  return {
    id: 'ex1',
    name: 'Squat (Barbell)',
    tier: 1,
    stage: 0,
    prescribedWeight: 100,
    restSeconds: 180,
    previous: null,
    ...overrides,
  }
}

function programEx(overrides: Partial<ProgramExercise> = {}): ProgramExercise {
  return {
    id: 'ex1',
    name: 'Squat (Barbell)',
    tier: 1,
    weight: 100,
    stage: 0,
    increment: 5,
    restSeconds: 180,
    ...overrides,
  }
}

/** Five prescribed sets all hitting weight 100 reps 3 — a clean T1 5x3+ hit. */
function t1HitSets(): ActiveSet[] {
  return Array.from({ length: 5 }, (_, i) =>
    set({ id: `s${i}`, prescribedWeight: 100, targetReps: 3, weight: '100', reps: '3', isAmrap: i === 4 }),
  )
}

function run(input: EvaluateInput) {
  return evaluate(input)
}

// ---------------------------------------------------------------------------
// T1
// ---------------------------------------------------------------------------

describe('T1 (5x3+ -> 6x2+ -> 10x1+)', () => {
  it('stage 0 hit: weight + increment, stage stays 0', () => {
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets: t1HitSets() }), programExercise: programEx({ stage: 0, weight: 100, increment: 5 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(105)
    expect(r.nextStage).toBe(0)
  })

  it('stage 0 miss-undone (no prescribed set completed): untouched, nothing changes', () => {
    const sets = t1HitSets().map((s) => ({ ...s, done: false }))
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 0, weight: 100 }), unit: 'lb' })
    expect(r.outcome).toBe('untouched')
    expect(r.nextWeight).toBe(100)
    expect(r.nextStage).toBe(0)
  })

  it('stage 0 miss-underweight: one set logged below prescribed -> next stage, same weight', () => {
    const sets = t1HitSets()
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, weight: '95' }
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 0, weight: 100 }), unit: 'lb' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(1)
    expect(r.nextWeight).toBe(100)
  })

  it('stage 0 miss-underreps: one set logged below target reps -> next stage, same weight', () => {
    const sets = t1HitSets()
    const last = sets[sets.length - 1]
    if (last === undefined) throw new Error('fixture bug')
    sets[sets.length - 1] = { ...last, reps: '2' }
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 0, weight: 100 }), unit: 'lb' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(1)
    expect(r.nextWeight).toBe(100)
  })

  it('stage 1 hit: weight + increment, stage stays 1', () => {
    const sets = Array.from({ length: 6 }, (_, i) => set({ prescribedWeight: 100, targetReps: 2, weight: '100', reps: '2', isAmrap: i === 5 }))
    const r = run({ exercise: exercise({ stage: 1, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 1, weight: 100 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextStage).toBe(1)
    expect(r.nextWeight).toBe(105)
  })

  it('stage 1 miss-undone: untouched', () => {
    const sets = Array.from({ length: 6 }, () => set({ done: false }))
    const r = run({ exercise: exercise({ stage: 1, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 1 }), unit: 'lb' })
    expect(r.outcome).toBe('untouched')
    expect(r.nextStage).toBe(1)
  })

  it('stage 1 miss-underweight: advances to stage 2, same weight', () => {
    const sets = Array.from({ length: 6 }, (_, i) => set({ prescribedWeight: 100, targetReps: 2, weight: i === 0 ? '90' : '100', reps: '2' }))
    const r = run({ exercise: exercise({ stage: 1, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 1 }), unit: 'lb' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(2)
    expect(r.nextWeight).toBe(100)
  })

  it('stage 1 miss-underreps: advances to stage 2, same weight', () => {
    const sets = Array.from({ length: 6 }, (_, i) => set({ prescribedWeight: 100, targetReps: 2, weight: '100', reps: i === 0 ? '1' : '2' }))
    const r = run({ exercise: exercise({ stage: 1, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 1 }), unit: 'lb' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(2)
  })

  it('stage 2 hit: weight + increment, stage stays 2 (no reset on a hit)', () => {
    const sets = Array.from({ length: 10 }, (_, i) => set({ prescribedWeight: 150, targetReps: 1, weight: '150', reps: '1', isAmrap: i === 9 }))
    const r = run({ exercise: exercise({ stage: 2, prescribedWeight: 150, sets }), programExercise: programEx({ stage: 2, weight: 150 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextStage).toBe(2)
    expect(r.nextWeight).toBe(155)
  })

  it('stage 2 miss-undone: untouched', () => {
    const sets = Array.from({ length: 10 }, () => set({ done: false }))
    const r = run({ exercise: exercise({ stage: 2, prescribedWeight: 150, sets }), programExercise: programEx({ stage: 2 }), unit: 'lb' })
    expect(r.outcome).toBe('untouched')
  })

  // NOTES §5 test matrix: half-increment reset case, 150 -> 127.5 -> 130 lb.
  it('stage 2 miss-underweight: resets to round(weight*0.85), half-increment case (150 -> 130 lb)', () => {
    const sets = Array.from({ length: 10 }, (_, i) => set({ prescribedWeight: 150, targetReps: 1, weight: i === 0 ? '140' : '150', reps: '1' }))
    const r = run({ exercise: exercise({ stage: 2, prescribedWeight: 150, sets }), programExercise: programEx({ stage: 2, weight: 150 }), unit: 'lb' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(0)
    expect(r.nextWeight).toBe(130)
  })

  it('stage 2 miss-underreps: resets to round(weight*0.85)', () => {
    const sets = Array.from({ length: 10 }, (_, i) => set({ prescribedWeight: 150, targetReps: 1, weight: '150', reps: i === 0 ? '0' : '1' }))
    const r = run({ exercise: exercise({ stage: 2, prescribedWeight: 150, sets }), programExercise: programEx({ stage: 2, weight: 150 }), unit: 'lb' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(0)
    expect(r.nextWeight).toBe(130)
  })

  // The kg equivalent of the half-increment case: 75 * 0.85 = 63.75, an exact
  // midpoint on the 2.5 grid, rounds up to 65.
  it('stage 2 miss kg equivalent (75 -> 63.75 -> 65 kg)', () => {
    const sets = Array.from({ length: 10 }, (_, i) => set({ prescribedWeight: 75, targetReps: 1, weight: i === 0 ? '70' : '75', reps: '1' }))
    const r = run({ exercise: exercise({ stage: 2, prescribedWeight: 75, sets }), programExercise: programEx({ stage: 2, weight: 75, increment: 2.5 }), unit: 'kg' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(0)
    expect(r.nextWeight).toBe(65)
  })

  it('overshoot: logging MORE than the prescribed weight still counts as a hit', () => {
    const sets = t1HitSets().map((s) => ({ ...s, weight: '110' }))
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets }), programExercise: programEx({ stage: 0, weight: 100 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(105) // next weight is tw+inc, not based on what was overshot to
  })

  it('nextBase is always undefined for T1 (type contract), even if programExercise has a stray base', () => {
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets: t1HitSets() }), programExercise: programEx({ stage: 0, base: 999 }), unit: 'lb' })
    expect(r.nextBase).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// T2
// ---------------------------------------------------------------------------

function t2Sets(weight: number, reps: number, allDone = true): ActiveSet[] {
  return Array.from({ length: 3 }, () => set({ prescribedWeight: weight, targetReps: reps, weight: String(weight), reps: String(reps), done: allDone, isAmrap: false }))
}

describe('T2 (3x10 -> 3x8 -> 3x6), base bookkeeping', () => {
  it('stage 0 hit: weight + increment, base set to the weight just performed', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 0, prescribedWeight: 100, sets: t2Sets(100, 10) }),
      programExercise: programEx({ tier: 2, stage: 0, weight: 100, base: 95 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(105)
    expect(r.nextBase).toBe(100) // divergence 3: base = weight just performed, regardless of outcome
  })

  it('stage 0 miss: next stage, same weight, base STILL set to the weight just performed', () => {
    const sets = t2Sets(100, 10)
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, reps: '5' } // underreps -> miss
    const r = run({
      exercise: exercise({ tier: 2, stage: 0, prescribedWeight: 100, sets }),
      programExercise: programEx({ tier: 2, stage: 0, weight: 100, base: 95 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(1)
    expect(r.nextWeight).toBe(100)
    // NOTES §5 divergence 3: base updates on a 3x10 MISS too — it means
    // "most recent 3x10 weight attempted", not "last successful one".
    expect(r.nextBase).toBe(100)
  })

  it('stage 1 hit: weight + increment, base left untouched', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 1, prescribedWeight: 105, sets: t2Sets(105, 8) }),
      programExercise: programEx({ tier: 2, stage: 1, weight: 105, base: 100 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(110)
    expect(r.nextBase).toBe(100) // unchanged passthrough
  })

  it('stage 1 miss: next stage, base left untouched', () => {
    const sets = t2Sets(105, 8)
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, done: false }
    const r = run({
      exercise: exercise({ tier: 2, stage: 1, prescribedWeight: 105, sets }),
      programExercise: programEx({ tier: 2, stage: 1, weight: 105, base: 100 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(2)
    expect(r.nextBase).toBe(100)
  })

  it('stage 2 hit: weight + increment, stage stays 2, base left untouched (not a reset)', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 2, prescribedWeight: 110, sets: t2Sets(110, 6) }),
      programExercise: programEx({ tier: 2, stage: 2, weight: 110, base: 100 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('hit')
    expect(r.nextStage).toBe(2)
    expect(r.nextWeight).toBe(115)
    expect(r.nextBase).toBe(100)
  })

  it('stage 2 miss with a real base: resets to base + 2*increment, base updates to the new weight', () => {
    const sets = t2Sets(110, 6)
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, done: false }
    const r = run({
      exercise: exercise({ tier: 2, stage: 2, prescribedWeight: 110, sets }),
      programExercise: programEx({ tier: 2, stage: 2, weight: 110, base: 100, increment: 5 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(0)
    expect(r.nextWeight).toBe(110) // 100 + 2*5
    expect(r.nextBase).toBe(110)
  })

  // The reset is "last 3×10 weight + 2 increments", applied as written even
  // when the result sits ABOVE the weight just missed. base=140, tw=145,
  // inc=5 -> 150 > 145. That happens when few hits occurred at 3×8/3×6, and
  // it is textbook GZCLP, so it is deliberately not clamped. An earlier
  // revision of NOTES called for a universal clamp here; that was wrong. Only
  // the unknown-base fallback is guarded (next test).
  it('stage 2 miss: applies base+2*increment even when it exceeds the weight just missed', () => {
    const sets = t2Sets(145, 6)
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, done: false }
    const r = run({
      exercise: exercise({ tier: 2, stage: 2, prescribedWeight: 145, sets }),
      programExercise: programEx({ tier: 2, stage: 2, weight: 145, base: 140, increment: 5 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextWeight).toBe(150) // 140 + 2*5, not clamped to tw(145)
    expect(r.nextBase).toBe(150) // base follows the reset weight
  })

  it('stage 2 miss with base unset (undefined): the "||-zero trap" — holds at the weight just missed, does not reset higher', () => {
    const sets = t2Sets(110, 6)
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, done: false }
    const r = run({
      exercise: exercise({ tier: 2, stage: 2, prescribedWeight: 110, sets }),
      programExercise: programEx({ tier: 2, stage: 2, weight: 110, base: undefined, increment: 5 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextWeight).toBe(110) // NOT 110 + 10 = 120
    expect(r.nextBase).toBe(110)
  })

  it('stage 2 miss with base === 0: treated the same as unset, not as a real base of 0', () => {
    const sets = t2Sets(110, 6)
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, done: false }
    const r = run({
      exercise: exercise({ tier: 2, stage: 2, prescribedWeight: 110, sets }),
      programExercise: programEx({ tier: 2, stage: 2, weight: 110, base: 0, increment: 5 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextWeight).toBe(110) // NOT 0 + 10 = 10
    expect(r.nextBase).toBe(110)
  })
})

// ---------------------------------------------------------------------------
// T3
// ---------------------------------------------------------------------------

function t3Sets(lastReps: number, lastWeight = 50, lastDone = true): ActiveSet[] {
  return [
    set({ prescribedWeight: 50, targetReps: 15, weight: '50', reps: '15', isAmrap: false }),
    set({ prescribedWeight: 50, targetReps: 15, weight: '50', reps: '15', isAmrap: false }),
    set({ prescribedWeight: 50, targetReps: 15, weight: String(lastWeight), reps: String(lastReps), isAmrap: true, done: lastDone }),
  ]
}

describe('T3 (3x15+, single stage)', () => {
  it('24 reps on the AMRAP set: holds, nothing changes (not a miss)', () => {
    const r = run({ exercise: exercise({ tier: 3, stage: 0, prescribedWeight: 50, sets: t3Sets(24) }), programExercise: programEx({ tier: 2, stage: 0 }), unit: 'lb' })
    expect(r.outcome).toBe('hold')
    expect(r.nextWeight).toBe(50)
    expect(r.nextStage).toBe(0)
  })

  it('25 reps at/above prescribed weight: hits, weight + increment', () => {
    const r = run({ exercise: exercise({ tier: 3, stage: 0, prescribedWeight: 50, sets: t3Sets(25) }), programExercise: programEx({ increment: 5 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(55)
  })

  // NOTES §5 divergence 1: 25+ reps at a LIGHTER weight does not progress —
  // ported as the reference has it, even though the written rules only say
  // "reps >= 25".
  it('25 reps but UNDERWEIGHT: holds rather than hitting (divergence from the written rules)', () => {
    const r = run({ exercise: exercise({ tier: 3, stage: 0, prescribedWeight: 50, sets: t3Sets(25, 45) }), programExercise: programEx(), unit: 'lb' })
    expect(r.outcome).toBe('hold')
    expect(r.nextWeight).toBe(50)
  })

  it('last prescribed set not done: holds, even if reps/weight look sufficient', () => {
    const r = run({ exercise: exercise({ tier: 3, stage: 0, prescribedWeight: 50, sets: t3Sets(30, 50, false) }), programExercise: programEx(), unit: 'lb' })
    expect(r.outcome).toBe('hold')
  })

  it('25 reps logged on an ADDED (non-prescribed) set after the real last prescribed set does not count', () => {
    const sets = t3Sets(10) // last PRESCRIBED set only gets 10 reps
    sets.push(set({ prescribedWeight: 50, targetReps: 15, weight: '50', reps: '25', isAmrap: false, isPrescribed: false }))
    const r = run({ exercise: exercise({ tier: 3, stage: 0, prescribedWeight: 50, sets }), programExercise: programEx(), unit: 'lb' })
    expect(r.outcome).toBe('hold') // the added set's 25 reps is ignored
  })

  it('a T3 exercise with a nonzero stage value carries that stage through unchanged (the ladder lookup pins to index 0, not the stored field)', () => {
    // T3's type only ever expects stage 0 in practice, but the Stage type
    // permits 1/2 too; evaluate() must not silently rewrite this field to 0
    // just because the ladder lookup always reads index 0 for tier 3.
    const r = run({ exercise: exercise({ tier: 3, stage: 1 as Stage, prescribedWeight: 50, sets: t3Sets(25) }), programExercise: programEx(), unit: 'lb' })
    expect(r.nextStage).toBe(1)
  })

  it('nextBase is always undefined for T3', () => {
    const r = run({ exercise: exercise({ tier: 3, stage: 0, prescribedWeight: 50, sets: t3Sets(25) }), programExercise: programEx({ base: 42 }), unit: 'lb' })
    expect(r.nextBase).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// Divergence 2: "untouched" is based on prescribed sets only
// ---------------------------------------------------------------------------

describe('untouched (NOTES §5 divergence 2: prescribed sets only, not "any" set)', () => {
  it('no prescribed set done at all: untouched, including base', () => {
    const sets = t2Sets(100, 10, false)
    const r = run({
      exercise: exercise({ tier: 2, stage: 0, prescribedWeight: 100, sets }),
      programExercise: programEx({ tier: 2, stage: 0, base: 95 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('untouched')
    expect(r.nextWeight).toBe(100)
    expect(r.nextStage).toBe(0)
    expect(r.nextBase).toBe(95) // base passed through unchanged, not set to tw
  })

  // This is THE divergence: the reference computes `did` from any set
  // including added ones, so completing only an added set (no prescribed
  // sets touched) would advance the stage there. We follow the written
  // rules instead: an exercise where only an added set was completed is
  // untouched, exactly like one where nothing was completed at all.
  it('only an ADDED set completed, zero prescribed sets done: still untouched (deliberate divergence from the reference)', () => {
    const prescribed = t2Sets(100, 10, false) // none done
    const added = set({ prescribedWeight: 100, targetReps: 10, weight: '100', reps: '10', isPrescribed: false, done: true })
    const r = run({
      exercise: exercise({ tier: 2, stage: 0, prescribedWeight: 100, sets: [...prescribed, added] }),
      programExercise: programEx({ tier: 2, stage: 0, base: 95 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('untouched')
    expect(r.nextStage).toBe(0)
    expect(r.nextBase).toBe(95)
  })
})

// ---------------------------------------------------------------------------
// Misc engine-level edge cases
// ---------------------------------------------------------------------------

describe('increment edge cases', () => {
  it('increment of 0 falls back to the unit minimum plate rather than freezing progression (lb)', () => {
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets: t1HitSets() }), programExercise: programEx({ increment: 0 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(102.5) // 100 + minPlate(2.5), not 100 + 0
  })

  it('increment of 0 falls back to the unit minimum plate (kg)', () => {
    const sets = t1HitSets()
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets }), programExercise: programEx({ increment: 0 }), unit: 'kg' })
    expect(r.nextWeight).toBe(101.25) // 100 + minPlate(1.25)
  })

  it('a missing programExercise (deleted from the program mid-workout) falls back to the unit default increment', () => {
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets: t1HitSets() }), programExercise: undefined, unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(105) // 100 + defaultIncrement(5)
  })
})

describe('blank input strings', () => {
  it('a done set with a blank weight string is read as 0, which fails the hit threshold', () => {
    const sets = t1HitSets()
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, weight: '' }
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets }), programExercise: programEx(), unit: 'lb' })
    expect(r.outcome).toBe('miss') // 0 >= 100 is false
    expect(r.nextStage).toBe(1)
  })

  it('a done set with a blank reps string is read as 0, which fails the hit threshold', () => {
    const sets = t1HitSets()
    const first = sets[0]
    if (first === undefined) throw new Error('fixture bug')
    sets[0] = { ...first, reps: '' }
    const r = run({ exercise: exercise({ stage: 0, prescribedWeight: 100, sets }), programExercise: programEx(), unit: 'lb' })
    expect(r.outcome).toBe('miss')
  })
})

describe('corrupt stage (3) is clamped, not forced into a reset', () => {
  it('a HIT at a corrupt stage 3 clamps to stage 2 and stays there (not forced into a reset)', () => {
    const sets = Array.from({ length: 10 }, (_, i) => set({ prescribedWeight: 150, targetReps: 1, weight: '150', reps: '1', isAmrap: i === 9 }))
    const r = run({ exercise: exercise({ stage: 3 as Stage, prescribedWeight: 150, sets }), programExercise: programEx({ stage: 3 as Stage, weight: 150 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
    expect(r.nextStage).toBe(2) // clamped, not 3, and not a reset
    expect(r.nextWeight).toBe(155)
  })

  it('a MISS at a corrupt stage 3 legitimately resets — the clamped stage (2) IS the final stage', () => {
    // One prescribed set done but underweight: `did` is true (so this is a
    // genuine miss, not "untouched"), but the hit test fails.
    const sets = Array.from({ length: 10 }, (_, i) => set({ prescribedWeight: 150, targetReps: 1, weight: i === 0 ? '140' : '150', reps: '1' }))
    const r = run({ exercise: exercise({ stage: 3 as Stage, prescribedWeight: 150, sets }), programExercise: programEx({ stage: 3 as Stage, weight: 150 }), unit: 'lb' })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(0)
    expect(r.nextWeight).toBe(roundTo85(150))
  })
})

function roundTo85(w: number): number {
  return Math.round((w * 0.85) / 5) * 5
}

// ---------------------------------------------------------------------------
// NOTES §5 divergence 7: removing sets changes the hit test
// ---------------------------------------------------------------------------

describe('removing sets changes the hit/AMRAP test (NOTES §5 divergence 7)', () => {
  it('fewer remaining prescribed sets can turn what would be a miss into a hit', () => {
    // Simulates: a T2 3x10 exercise where the lifter removed one prescribed
    // set (the "rm" button in the reference pops from the end). What
    // remains is only 2 prescribed sets, both good — a hit, even though a
    // 3rd (now-removed) set would have failed.
    const sets = [
      set({ prescribedWeight: 100, targetReps: 10, weight: '100', reps: '10' }),
      set({ prescribedWeight: 100, targetReps: 10, weight: '100', reps: '10' }),
      // third set removed entirely — not present in the array at all
    ]
    const r = run({ exercise: exercise({ tier: 2, stage: 0, prescribedWeight: 100, sets }), programExercise: programEx({ tier: 2, stage: 0 }), unit: 'lb' })
    expect(r.outcome).toBe('hit')
  })

  it('popping the AMRAP (last) set makes the new last prescribed set the one T3 reads for 25+', () => {
    // Original T3 exercise: [set1 (not amrap, 15 reps), set2 (amrap, 30
    // reps)]. The AMRAP set gets removed; what remains is just set1, which
    // becomes `rx[rx.length-1]` positionally — evaluate() does not consult
    // the `isAmrap` flag at all, only array position.
    const sets = [set({ prescribedWeight: 50, targetReps: 15, weight: '50', reps: '26', isAmrap: false })]
    const r = run({ exercise: exercise({ tier: 3, stage: 0, prescribedWeight: 50, sets }), programExercise: programEx(), unit: 'lb' })
    expect(r.outcome).toBe('hit') // reads the remaining set's 26 reps as the AMRAP check
  })
})

// ---------------------------------------------------------------------------
// evaluateWorkout
// ---------------------------------------------------------------------------

describe('evaluateWorkout', () => {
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

  it('looks up each exercise by id within the workout letter and evaluates it', () => {
    const p = program({
      workouts: {
        A: [programEx({ id: 'sq', name: 'Squat (Barbell)', tier: 1, weight: 100, stage: 0, increment: 5 })],
        B: [],
        C: [],
        D: [],
      },
    })
    const workout: ActiveWorkout = {
      letter: 'A',
      startedAt: 0,
      updatedAt: 0,
      rest: null,
      exercises: [exercise({ id: 'sq', name: 'Squat (Barbell)', tier: 1, stage: 0, prescribedWeight: 100, sets: t1HitSets() })],
    }
    const results = evaluateWorkout(workout, p)
    expect(results).toHaveLength(1)
    expect(results[0]?.outcome).toBe('hit')
    expect(results[0]?.nextWeight).toBe(105)
  })

  it('passes programExercise as undefined for an exercise deleted from the program mid-workout', () => {
    const p = program({ workouts: { A: [], B: [], C: [], D: [] } })
    const workout: ActiveWorkout = {
      letter: 'A',
      startedAt: 0,
      updatedAt: 0,
      rest: null,
      exercises: [exercise({ id: 'gone', stage: 0, prescribedWeight: 100, sets: t1HitSets() })],
    }
    const results = evaluateWorkout(workout, p)
    expect(results[0]?.outcome).toBe('hit')
    expect(results[0]?.nextWeight).toBe(105) // fell back to the unit default increment
  })
})

// ---------------------------------------------------------------------------
// "Couldn't lift it" — evaluating a switched exercise
// ---------------------------------------------------------------------------

describe('switched exercises ("Couldn\'t lift it")', () => {
  function sets(n: number, weight: number, reps: number, done = true): ActiveSet[] {
    return Array.from({ length: n }, (_, i) =>
      set({ prescribedWeight: weight, targetReps: reps, weight: String(weight), reps: String(reps), done, isAmrap: i === n - 1 }),
    )
  }
  const from = (prescribedWeight: number, stage: Stage) => ({ prescribedWeight, stage, sets: [] })

  it('T1 reset to 160 at 5×3+, all sets done → 165 at 5×3+, with the switch in front of the result', () => {
    const r = run({
      exercise: exercise({ tier: 1, stage: 0, prescribedWeight: 160, sets: sets(5, 160, 3), switched: { kind: 'reset', from: from(190, 0) } }),
      programExercise: programEx({ tier: 1, weight: 190, stage: 0, increment: 5 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(165)
    expect(r.nextStage).toBe(0)
    expect(r.message).toBe('Reset to 5×3+ at 160 lb · Hit it → 165 lb, 5×3+')
  })

  it('T1 moved to 6×2+ and missed → normal rules from the switched stage (10×1+)', () => {
    const r = run({
      exercise: exercise({ tier: 1, stage: 1, prescribedWeight: 190, sets: sets(6, 190, 2).map((s) => ({ ...s, reps: '1' })), switched: { kind: 'stage', from: from(190, 0) } }),
      programExercise: programEx({ tier: 1, weight: 190, stage: 0 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextStage).toBe(2)
    expect(r.message).toBe('Moved to 6×2+ at 190 lb · Missed → 10×1+ at 190 lb')
  })

  it('T2 3×10 → 3×8: base becomes the original 3×10 weight on a hit', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 1, prescribedWeight: 100, sets: sets(3, 100, 8), switched: { kind: 'stage', from: from(100, 0) } }),
      programExercise: programEx({ tier: 2, weight: 100, stage: 0, base: 80 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('hit')
    expect(r.nextWeight).toBe(105)
    expect(r.nextStage).toBe(1)
    expect(r.nextBase).toBe(100)
  })

  it('T2 3×10 → 3×8: base becomes the original weight on a miss too', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 1, prescribedWeight: 100, sets: sets(3, 100, 8).map((s) => ({ ...s, reps: '5' })), switched: { kind: 'stage', from: from(100, 0) } }),
      programExercise: programEx({ tier: 2, weight: 100, stage: 0, base: 80 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('miss')
    expect(r.nextBase).toBe(100)
  })

  it('T2 3×8 → 3×6: base is left alone', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 2, prescribedWeight: 100, sets: sets(3, 100, 6), switched: { kind: 'stage', from: from(100, 1) } }),
      programExercise: programEx({ tier: 2, weight: 100, stage: 1, base: 80 }),
      unit: 'lb',
    })
    expect(r.nextBase).toBe(80)
  })

  it('T2 reset: base becomes the reset weight', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 0, prescribedWeight: 90, sets: sets(3, 90, 10), switched: { kind: 'reset', from: from(120, 2) } }),
      programExercise: programEx({ tier: 2, weight: 120, stage: 2, base: 80 }),
      unit: 'lb',
    })
    expect(r.nextWeight).toBe(95)
    expect(r.nextStage).toBe(0)
    expect(r.nextBase).toBe(90)
    expect(r.message).toBe('Reset to 3×10 at 90 lb · Hit it → 95 lb, 3×10')
  })

  it('switched but untouched: nothing changes, base included', () => {
    const r = run({
      exercise: exercise({ tier: 2, stage: 1, prescribedWeight: 100, sets: sets(3, 100, 8, false), switched: { kind: 'stage', from: from(100, 0) } }),
      programExercise: programEx({ tier: 2, weight: 100, stage: 0, base: 80 }),
      unit: 'lb',
    })
    expect(r.outcome).toBe('untouched')
    expect(r.nextBase).toBe(80)
  })

  it('an ordinary miss (not switched) has no prefix', () => {
    const r = run({
      exercise: exercise({ tier: 1, stage: 0, prescribedWeight: 100, sets: sets(5, 100, 3, false).map((s, i) => ({ ...s, done: i === 0 })) }),
      programExercise: programEx({ tier: 1 }),
      unit: 'lb',
    })
    expect(r.message).toBe('Missed → 6×2+ at 100 lb')
  })
})
