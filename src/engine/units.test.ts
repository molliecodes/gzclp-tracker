import { describe, expect, it } from 'vitest'
import { convertWeight, formatNumber, kgToLb, lbToKg, roundToIncrement, unitMeta } from './units'

describe('unitMeta', () => {
  it('lb: bar 45, default increment 5, rounding grid 5, min plate 2.5', () => {
    const m = unitMeta('lb')
    expect(m.barWeight).toBe(45)
    expect(m.defaultIncrement).toBe(5)
    expect(m.roundingGrid).toBe(5)
    expect(m.minPlate).toBe(2.5)
    expect(m.plates).toEqual([45, 35, 25, 10, 5, 2.5])
    expect(m.label).toBe('lb')
  })

  it('kg: bar 20, default increment 2.5, rounding grid 2.5, min plate 1.25', () => {
    const m = unitMeta('kg')
    expect(m.barWeight).toBe(20)
    expect(m.defaultIncrement).toBe(2.5)
    expect(m.roundingGrid).toBe(2.5)
    expect(m.minPlate).toBe(1.25)
    expect(m.plates).toEqual([25, 20, 15, 10, 5, 2.5, 1.25])
    expect(m.label).toBe('kg')
  })
})

describe('roundToIncrement', () => {
  it('rounds down when below the midpoint on a 5 grid', () => {
    expect(roundToIncrement(122, 5)).toBe(120)
  })

  it('rounds up when above the midpoint on a 5 grid', () => {
    expect(roundToIncrement(123, 5)).toBe(125)
  })

  // NOTES §5 test matrix: "T1 stage 2 miss -> 85% on the rounding grid,
  // including a half-increment case (150 -> 127.5 -> 130 lb)".
  it('rounds an exact midpoint UP on a 5 grid (150 * 0.85 = 127.5 -> 130)', () => {
    expect(roundToIncrement(150 * 0.85, 5)).toBe(130)
    expect(roundToIncrement(127.5, 5)).toBe(130)
    expect(roundToIncrement(132.5, 5)).toBe(135)
  })

  // The kg equivalent of the lb half-increment case above: 75 * 0.85 = 63.75,
  // an exact midpoint on the 2.5 grid (63.75 / 2.5 = 25.5), rounds up to 65.
  it('rounds an exact midpoint UP on a 2.5 grid (75 * 0.85 = 63.75 -> 65)', () => {
    expect(roundToIncrement(75 * 0.85, 2.5)).toBe(65)
    expect(roundToIncrement(63.75, 2.5)).toBe(65)
    expect(roundToIncrement(41.25, 2.5)).toBe(42.5)
  })

  it('is a no-op for a value already on the grid', () => {
    expect(roundToIncrement(130, 5)).toBe(130)
    expect(roundToIncrement(82.5, 2.5)).toBe(82.5)
  })

  it('does not corrupt an off-5-grid value that is on the 2.5 grid (B6 motivation)', () => {
    // The real motivating case from NOTES §4 B6: 82.5 lb is a valid 2.5-lb-
    // increment weight. roundToIncrement must never be applied to a plain
    // hit, but if it were called with the WRONG grid it would corrupt this;
    // called with the correct (2.5) grid it's untouched.
    expect(roundToIncrement(82.5, 2.5)).toBe(82.5)
  })

  it('returns the value unchanged for a non-positive increment rather than dividing by zero', () => {
    expect(roundToIncrement(123, 0)).toBe(123)
    expect(roundToIncrement(123, -5)).toBe(123)
  })
})

describe('lb <-> kg conversion', () => {
  it('converts a known reference weight both ways within a tight tolerance', () => {
    expect(lbToKg(45)).toBeCloseTo(20.411, 2)
    expect(kgToLb(20)).toBeCloseTo(44.09, 1)
  })

  it('round-trips lb -> kg -> lb back to the original value', () => {
    expect(kgToLb(lbToKg(135))).toBeCloseTo(135, 9)
  })

  it('convertWeight is a no-op when from === to', () => {
    expect(convertWeight(100, 'lb', 'lb')).toBe(100)
    expect(convertWeight(50, 'kg', 'kg')).toBe(50)
  })

  it('convertWeight dispatches to the right direction', () => {
    expect(convertWeight(45, 'lb', 'kg')).toBeCloseTo(lbToKg(45), 9)
    expect(convertWeight(20, 'kg', 'lb')).toBeCloseTo(kgToLb(20), 9)
  })
})

describe('formatNumber', () => {
  it('rounds to 2 decimal places', () => {
    expect(formatNumber(42.500001)).toBe('42.5')
    expect(formatNumber(1 / 3)).toBe('0.33')
  })

  it('drops trailing zeros via toString (no fixed-width padding)', () => {
    expect(formatNumber(130)).toBe('130')
    expect(formatNumber(63.75)).toBe('63.75')
    expect(formatNumber(82.5)).toBe('82.5')
  })
})
