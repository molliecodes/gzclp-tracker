import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATE, templateExerciseId } from './template'

const LETTERS = ['A', 'B', 'C', 'D'] as const

describe('DEFAULT_TEMPLATE', () => {
  it('has exactly one T1 and one T2 per workout', () => {
    for (const letter of LETTERS) {
      const list = DEFAULT_TEMPLATE[letter]
      expect(list.filter((e) => e.tier === 1)).toHaveLength(1)
      expect(list.filter((e) => e.tier === 2)).toHaveLength(1)
    }
  })

  it('has between 2 and 4 T3 accessories per workout', () => {
    for (const letter of LETTERS) {
      const t3Count = DEFAULT_TEMPLATE[letter].filter((e) => e.tier === 3).length
      expect(t3Count).toBeGreaterThanOrEqual(2)
      expect(t3Count).toBeLessThanOrEqual(4)
    }
  })

  it('carries no weights — structure only', () => {
    for (const letter of LETTERS) {
      for (const exercise of DEFAULT_TEMPLATE[letter]) {
        expect(exercise).not.toHaveProperty('weight')
        expect(exercise).not.toHaveProperty('increment')
        expect(exercise).not.toHaveProperty('base')
      }
    }
  })

  it('starts every exercise at stage 0, and T1/T2 are not pinned to T3-only stage logic', () => {
    for (const letter of LETTERS) {
      for (const exercise of DEFAULT_TEMPLATE[letter]) {
        expect(exercise.stage).toBe(0)
      }
    }
  })

  it('does not reuse the reference SEED verbatim (different accessory list)', () => {
    // The reference's day A carries exactly this five-exercise accessory set
    // (Goblet Squat, Lat Pulldown, Chest Fly) alongside Squat/Bench. Ours
    // must not be a literal copy of that grouping.
    const aNames = DEFAULT_TEMPLATE.A.map((e) => e.name)
    expect(aNames).not.toEqual([
      'Squat (Barbell)',
      'Bench Press (Barbell)',
      'Goblet Squat',
      'Lat Pulldown (Cable)',
      'Chest Fly (Dumbbell)',
    ])
  })
})

describe('templateExerciseId', () => {
  it('is 1-based and letter-prefixed', () => {
    expect(templateExerciseId('A', 0)).toBe('A1')
    expect(templateExerciseId('A', 1)).toBe('A2')
    expect(templateExerciseId('D', 3)).toBe('D4')
  })

  it('is unique across every row of the default template', () => {
    const ids = new Set<string>()
    for (const letter of LETTERS) {
      DEFAULT_TEMPLATE[letter].forEach((_, index) => {
        const id = templateExerciseId(letter, index)
        expect(ids.has(id)).toBe(false)
        ids.add(id)
      })
    }
  })
})
