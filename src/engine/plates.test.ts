import { describe, expect, it } from 'vitest'
import { platesForWeight } from './plates'

describe('platesForWeight', () => {
  it('returns not-barbell for a dumbbell/machine name regardless of weight', () => {
    expect(platesForWeight('Bicep Curl (Dumbbell)', 500, 'lb')).toEqual({ status: 'not-barbell' })
    expect(platesForWeight('Crunch (Machine)', 45, 'lb')).toEqual({ status: 'not-barbell' })
  })

  it('is case-insensitive about "barbell" in the name', () => {
    expect(platesForWeight('BARBELL Row', 95, 'lb').status).toBe('plates')
  })

  it('returns below-bar for a barbell weight under the bar', () => {
    expect(platesForWeight('Squat (Barbell)', 30, 'lb')).toEqual({ status: 'below-bar', bar: 45 })
  })

  it('returns empty-bar for exactly the bar weight', () => {
    expect(platesForWeight('Squat (Barbell)', 45, 'lb')).toEqual({ status: 'empty-bar', bar: 45 })
    expect(platesForWeight('Squat (Barbell)', 20, 'kg')).toEqual({ status: 'empty-bar', bar: 20 })
  })

  it('breaks down a weight needing only the smallest plate', () => {
    // 50 lb = 45 bar + 2x2.5/side
    const result = platesForWeight('Squat (Barbell)', 50, 'lb')
    expect(result).toEqual({ status: 'plates', bar: 45, plates: [2.5], leftoverPerSide: 0 })
  })

  it('breaks down a weight using multiple plate sizes greedily, largest first', () => {
    // 175 lb = 45 bar + 2x65/side -> 45+10+10 per side
    const result = platesForWeight('Squat (Barbell)', 175, 'lb')
    expect(result).toEqual({ status: 'plates', bar: 45, plates: [45, 10, 10], leftoverPerSide: 0 })
  })

  it('reports (does not drop) a remainder the plate set cannot make', () => {
    // 100 lb = 45 bar + 27.5/side. 27.5 -> 25 + 2.5, leaving 0 (exact), so
    // pick a weight engineered to leave a genuine remainder: 101 lb -> 28/side.
    // 28 -> 25 + 2.5 = 27.5, leaving 0.5/side unmade (no plate is 0.5).
    const result = platesForWeight('Squat (Barbell)', 101, 'lb')
    expect(result.status).toBe('plates')
    if (result.status === 'plates') {
      expect(result.plates).toEqual([25, 2.5])
      expect(result.leftoverPerSide).toBeCloseTo(0.5, 9)
    }
  })

  it('reports an impossible remainder on the kg plate set too', () => {
    // 20 bar + 2x5.3/side: kg plates bottom out at 1.25, so 5.3 leaves 0.05/side.
    const result = platesForWeight('Deadlift (Barbell)', 30.6, 'kg')
    expect(result.status).toBe('plates')
    if (result.status === 'plates') {
      expect(result.leftoverPerSide).toBeGreaterThan(0)
    }
  })

  it('uses the kg bar and plate set for a kg program', () => {
    // 20 bar + 2x15/side -> 15 (one plate) per side
    const result = platesForWeight('Squat (Barbell)', 50, 'kg')
    expect(result).toEqual({ status: 'plates', bar: 20, plates: [15], leftoverPerSide: 0 })
  })
})
