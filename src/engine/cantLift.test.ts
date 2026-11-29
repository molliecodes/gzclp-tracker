import { describe, expect, it } from 'vitest'
import { effectiveIncrement, liftOptions, resetWeight, switchSummary, t2ResetWeight } from './cantLift'
import type { ActiveExercise, ProgramExercise, Stage, Tier } from '../types'

// Invented lifts and round numbers only (NOTES §2).

function active(tier: Tier, stage: Stage, weight: number, extra: Partial<ActiveExercise> = {}): ActiveExercise {
  return {
    id: 'x1',
    name: 'Test Lift (Barbell)',
    tier,
    stage,
    prescribedWeight: weight,
    restSeconds: 120,
    previous: null,
    sets: [],
    ...extra,
  }
}

function programEx(extra: Partial<ProgramExercise> = {}): ProgramExercise {
  return { id: 'x1', name: 'Test Lift (Barbell)', tier: 2, weight: 100, stage: 0, increment: 5, restSeconds: 120, ...extra }
}

describe('liftOptions: T1', () => {
  it('5×3+: Next stage (6×2+, same weight) and Reset (85%, 5×3+)', () => {
    expect(liftOptions(active(1, 0, 190), programEx({ tier: 1 }), 'lb')).toEqual([
      { kind: 'stage', stage: 1, weight: 190 },
      { kind: 'reset', stage: 0, weight: 160 },
    ])
  })

  it('6×2+: Next stage is 10×1+', () => {
    expect(liftOptions(active(1, 1, 190), programEx({ tier: 1 }), 'lb')).toEqual([
      { kind: 'stage', stage: 2, weight: 190 },
      { kind: 'reset', stage: 0, weight: 160 },
    ])
  })

  it('10×1+ (last stage): Reset only', () => {
    expect(liftOptions(active(1, 2, 190), programEx({ tier: 1 }), 'lb')).toEqual([
      { kind: 'reset', stage: 0, weight: 160 },
    ])
  })

  it('reset rounds to the unit grid in kg (2.5)', () => {
    // 100 kg × 0.85 = 85; 87.5 × 0.85 = 74.375 → 75
    expect(liftOptions(active(1, 0, 100), undefined, 'kg')[1]).toEqual({ kind: 'reset', stage: 0, weight: 85 })
    expect(liftOptions(active(1, 0, 87.5), undefined, 'kg')[1]).toEqual({ kind: 'reset', stage: 0, weight: 75 })
  })

  it('reset rounds to the unit grid in lb (5)', () => {
    // 135 × 0.85 = 114.75 → 115
    expect(liftOptions(active(1, 2, 135), undefined, 'lb')).toEqual([{ kind: 'reset', stage: 0, weight: 115 }])
  })
})

describe('liftOptions: T2', () => {
  it('3×10: Next stage (3×8) only, no Reset', () => {
    expect(liftOptions(active(2, 0, 100), programEx({ base: 90 }), 'lb')).toEqual([
      { kind: 'stage', stage: 1, weight: 100 },
    ])
  })

  it('3×8: Next stage (3×6) only, no Reset', () => {
    expect(liftOptions(active(2, 1, 100), programEx({ base: 90 }), 'lb')).toEqual([
      { kind: 'stage', stage: 2, weight: 100 },
    ])
  })

  it('3×6 (last stage): Reset only, at stored base + 2 × increment, 3×10', () => {
    expect(liftOptions(active(2, 2, 120), programEx({ base: 100, increment: 5 }), 'lb')).toEqual([
      { kind: 'reset', stage: 0, weight: 110 },
    ])
  })

  it('3×6 reset in kg uses the kg base and increment', () => {
    expect(liftOptions(active(2, 2, 60), programEx({ base: 50, increment: 2.5 }), 'kg')).toEqual([
      { kind: 'reset', stage: 0, weight: 55 },
    ])
  })
})

describe('t2ResetWeight fallbacks to 85%', () => {
  it('no stored base (undefined) → 85% of the weight, rounded', () => {
    expect(t2ResetWeight(100, programEx({ base: undefined }), 'lb')).toBe(85)
  })

  it('base of 0 is treated as no base (the ||-zero trap) → 85%', () => {
    expect(t2ResetWeight(100, programEx({ base: 0 }), 'lb')).toBe(85)
  })

  it('base + 2 incs equal to the failed weight → 85%', () => {
    expect(t2ResetWeight(110, programEx({ base: 100, increment: 5 }), 'lb')).toBe(95) // 93.5 → 95
  })

  it('base + 2 incs above the failed weight → 85%', () => {
    expect(t2ResetWeight(100, programEx({ base: 100, increment: 5 }), 'lb')).toBe(85)
  })

  it('kg fallback rounds to 2.5', () => {
    expect(t2ResetWeight(45, programEx({ base: undefined }), 'kg')).toBe(37.5) // 38.25 → 37.5
  })

  it('deleted program entry → 85%', () => {
    expect(t2ResetWeight(100, undefined, 'lb')).toBe(85)
  })

  it('a zero increment is floored to the smallest plate, as evaluate() does', () => {
    expect(effectiveIncrement(programEx({ increment: 0 }), 'lb')).toBe(2.5)
    expect(t2ResetWeight(120, programEx({ base: 100, increment: 0 }), 'lb')).toBe(105)
  })
})

describe('liftOptions: nothing offered', () => {
  it('T3 never gets options', () => {
    expect(liftOptions(active(3, 0, 50), programEx({ tier: 3 }), 'lb')).toEqual([])
  })

  it('an exercise already switched gets none (Undo first)', () => {
    const x = active(1, 0, 160, { switched: { kind: 'reset', from: { prescribedWeight: 190, stage: 0, sets: [] } } })
    expect(liftOptions(x, programEx({ tier: 1 }), 'lb')).toEqual([])
  })
})

describe('resetWeight / switchSummary', () => {
  it('resetWeight is 85% on the grid', () => {
    expect(resetWeight(190, 'lb')).toBe(160)
    expect(resetWeight(100, 'kg')).toBe(85)
  })

  it('describes a reset and a stage move', () => {
    const from = { prescribedWeight: 190, stage: 0 as Stage, sets: [] }
    expect(switchSummary(active(1, 0, 160, { switched: { kind: 'reset', from } }), 'lb')).toBe('Reset to 5×3+ at 160 lb')
    expect(switchSummary(active(1, 1, 190, { switched: { kind: 'stage', from } }), 'lb')).toBe('Moved to 6×2+ at 190 lb')
    expect(switchSummary(active(2, 0, 50, { switched: { kind: 'reset', from } }), 'kg')).toBe('Reset to 3×10 at 50 kg')
    expect(switchSummary(active(1, 0, 160), 'lb')).toBe('')
  })
})
