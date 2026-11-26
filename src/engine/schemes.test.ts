import { describe, expect, it } from 'vitest'
import { clampStage, nextLetter, parseStageLabel, parseTier, scheme, stageLabel } from './schemes'
import type { Program } from '../types'

describe('scheme', () => {
  it('T1 ladder is 5x3+ -> 6x2+ -> 10x1+', () => {
    expect(scheme(1, 0)).toEqual({ sets: 5, reps: 3 })
    expect(scheme(1, 1)).toEqual({ sets: 6, reps: 2 })
    expect(scheme(1, 2)).toEqual({ sets: 10, reps: 1 })
  })

  it('T2 ladder is 3x10 -> 3x8 -> 3x6', () => {
    expect(scheme(2, 0)).toEqual({ sets: 3, reps: 10 })
    expect(scheme(2, 1)).toEqual({ sets: 3, reps: 8 })
    expect(scheme(2, 2)).toEqual({ sets: 3, reps: 6 })
  })

  it('T3 has only one stage and ignores the stage argument', () => {
    expect(scheme(3, 0)).toEqual({ sets: 3, reps: 15 })
    expect(scheme(3, 1)).toEqual({ sets: 3, reps: 15 })
    expect(scheme(3, 2)).toEqual({ sets: 3, reps: 15 })
  })
})

describe('stageLabel', () => {
  it('T1 and T3 render with a trailing +', () => {
    expect(stageLabel(1, 0)).toBe('5×3+')
    expect(stageLabel(1, 1)).toBe('6×2+')
    expect(stageLabel(1, 2)).toBe('10×1+')
    expect(stageLabel(3, 0)).toBe('3×15+')
  })

  it('T2 never gets the trailing + (no AMRAP set)', () => {
    expect(stageLabel(2, 0)).toBe('3×10')
    expect(stageLabel(2, 1)).toBe('3×8')
    expect(stageLabel(2, 2)).toBe('3×6')
  })
})

describe('clampStage', () => {
  it('passes valid stages through unchanged', () => {
    expect(clampStage(0)).toBe(0)
    expect(clampStage(1)).toBe(1)
    expect(clampStage(2)).toBe(2)
  })

  it('clamps a corrupt stage above range down to 2', () => {
    expect(clampStage(3)).toBe(2)
    expect(clampStage(99)).toBe(2)
  })

  it('clamps a corrupt stage below range up to 0', () => {
    expect(clampStage(-1)).toBe(0)
  })

  it('treats non-finite input as 0', () => {
    expect(clampStage(NaN)).toBe(0)
    expect(clampStage(Infinity)).toBe(2)
    expect(clampStage(-Infinity)).toBe(0)
  })

  it('rounds fractional stages before clamping', () => {
    expect(clampStage(1.4)).toBe(1)
    expect(clampStage(1.6)).toBe(2)
  })
})

describe('parseStageLabel / stageLabel round-trip', () => {
  const tiers = [1, 2, 3] as const

  it('round-trips the display label (unicode ×) for every stage of every tier', () => {
    for (const tier of tiers) {
      const stages = tier === 3 ? [0] : [0, 1, 2]
      for (const stage of stages) {
        const label = stageLabel(tier, stage as 0 | 1 | 2)
        expect(parseStageLabel(tier, label)).toBe(stage)
      }
    }
  })

  it('parses the CSV form (ascii x, same +/no-+ rules) per NOTES §7', () => {
    expect(parseStageLabel(1, '5x3+')).toBe(0)
    expect(parseStageLabel(1, '6x2+')).toBe(1)
    expect(parseStageLabel(1, '10x1+')).toBe(2)
    expect(parseStageLabel(2, '3x10')).toBe(0)
    expect(parseStageLabel(2, '3x8')).toBe(1)
    expect(parseStageLabel(2, '3x6')).toBe(2)
    expect(parseStageLabel(3, '3x15+')).toBe(0)
  })

  it('tolerates a missing or unexpected trailing + on T1/T3 and an extra one on T2', () => {
    expect(parseStageLabel(1, '5x3')).toBe(0) // missing +
    expect(parseStageLabel(2, '3x10+')).toBe(0) // extra + the reference would never emit
  })

  it('returns null for a label that matches no stage of the tier', () => {
    expect(parseStageLabel(1, '3x10')).toBeNull() // that's a T2 label
    expect(parseStageLabel(2, 'garbage')).toBeNull()
    expect(parseStageLabel(3, '5x3+')).toBeNull()
  })
})

describe('nextLetter', () => {
  const order: Program['order'] = ['A', 'B', 'C', 'D']

  it('rotates to the letter after `last`', () => {
    expect(nextLetter({ order, last: 'A' })).toBe('B')
    expect(nextLetter({ order, last: 'B' })).toBe('C')
    expect(nextLetter({ order, last: 'C' })).toBe('D')
  })

  it('wraps from the last letter back to the first', () => {
    expect(nextLetter({ order, last: 'D' })).toBe('A')
  })

  // Reference: `order.indexOf(P.last)` returns -1 for both `null` and `'-'`
  // (an imported non-program session), and `(-1+1)%len === 0` happens to
  // rotate to `order[0]` by arithmetic coincidence. Pinned explicitly here
  // per NOTES §5 test matrix, not relying on that coincidence.
  it('starts the rotation over at order[0] when `last` is null (never completed a workout)', () => {
    expect(nextLetter({ order, last: null })).toBe('A')
  })

  it('starts the rotation over at order[0] when `last` is "-" (an imported non-program session)', () => {
    expect(nextLetter({ order, last: '-' })).toBe('A')
  })

  it('falls back to order[0] if `last` is a letter not present in `order` (corrupt data)', () => {
    expect(nextLetter({ order: ['B', 'C', 'D'], last: 'A' })).toBe('B')
  })
})

describe('parseTier', () => {
  it('parses the exporter\'s "T1"/"T2"/"T3" form', () => {
    expect(parseTier('T1')).toBe(1)
    expect(parseTier('T2')).toBe(2)
    expect(parseTier('T3')).toBe(3)
  })

  it('tolerates lower case, bare digits and surrounding whitespace', () => {
    expect(parseTier('t2')).toBe(2)
    expect(parseTier('3')).toBe(3)
    expect(parseTier('  T1  ')).toBe(1)
  })

  it('returns null rather than guessing on anything unrecognised', () => {
    expect(parseTier('T4')).toBeNull()
    expect(parseTier('')).toBeNull()
    expect(parseTier('tier 1')).toBeNull()
    expect(parseTier('T1+')).toBeNull()
  })
})
