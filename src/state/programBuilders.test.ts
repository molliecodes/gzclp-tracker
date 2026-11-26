import { describe, expect, it } from 'vitest'
import { buildProgramFromTemplate, resolveImportedProgram } from './programBuilders'
import { templateExerciseId } from './template'
import type { RawProgramImport } from '../data/csv/program'

describe('buildProgramFromTemplate', () => {
  it('matches entered weights by (letter, exerciseId)', () => {
    const program = buildProgramFromTemplate('lb', [
      { letter: 'A', exerciseId: templateExerciseId('A', 0), weight: 135 },
      { letter: 'A', exerciseId: templateExerciseId('A', 1), weight: 95 },
    ])
    expect(program.workouts.A[0]?.weight).toBe(135)
    expect(program.workouts.A[1]?.weight).toBe(95)
  })

  it('defaults an unentered weight to 0 rather than dropping the exercise', () => {
    const program = buildProgramFromTemplate('lb', [])
    expect(program.workouts.A).toHaveLength(4)
    expect(program.workouts.A.every((e) => e.weight === 0)).toBe(true)
  })

  it('clamps a negative entered weight to 0', () => {
    const program = buildProgramFromTemplate('lb', [
      { letter: 'B', exerciseId: templateExerciseId('B', 0), weight: -20 },
    ])
    expect(program.workouts.B[0]?.weight).toBe(0)
  })

  it('seeds the unit-appropriate default increment', () => {
    const lb = buildProgramFromTemplate('lb', [])
    const kg = buildProgramFromTemplate('kg', [])
    expect(lb.workouts.A[0]?.increment).toBe(5)
    expect(kg.workouts.A[0]?.increment).toBe(2.5)
  })

  it('mints no base for any exercise — there is no 3×10 history yet', () => {
    const program = buildProgramFromTemplate('lb', [])
    for (const letter of ['A', 'B', 'C', 'D'] as const) {
      for (const ex of program.workouts[letter]) {
        expect(ex.base).toBeUndefined()
      }
    }
  })

  it('ignores a weight entry for an exercise id that is a letter/index mismatch', () => {
    const program = buildProgramFromTemplate('lb', [{ letter: 'A', exerciseId: 'B1', weight: 999 }])
    expect(program.workouts.A.every((e) => e.weight === 0)).toBe(true)
  })
})

function raw(overrides: Partial<RawProgramImport> = {}): RawProgramImport {
  return { unit: 'lb', rows: [], last: null, lastDate: null, ...overrides }
}

describe('resolveImportedProgram', () => {
  it('resolves tier and stage text through the engine parsers', () => {
    const { program, skipped } = resolveImportedProgram(
      raw({
        rows: [
          {
            workout: 'A',
            order: 1,
            name: 'Test Squat (Barbell)',
            tier: 'T1',
            weight: 150,
            stage: '6x2+',
            increment: 5,
            restSeconds: 180,
            base: undefined,
          },
        ],
      }),
    )
    expect(skipped).toBe(0)
    const ex = program.workouts.A[0]
    expect(ex?.tier).toBe(1)
    expect(ex?.stage).toBe(1) // 6×2+ is T1's second ladder entry
    expect(ex?.weight).toBe(150)
  })

  it('drops a row whose tier does not parse, and counts it', () => {
    const { program, skipped } = resolveImportedProgram(
      raw({
        rows: [
          {
            workout: 'A',
            order: 1,
            name: 'Mystery Lift',
            tier: 'nonsense',
            weight: 100,
            stage: '5x3+',
            increment: 5,
            restSeconds: 90,
            base: undefined,
          },
        ],
      }),
    )
    expect(skipped).toBe(1)
    expect(program.workouts.A).toHaveLength(0)
  })

  it('falls back to stage 0 when the stage label does not parse, rather than dropping the row', () => {
    const { program, skipped } = resolveImportedProgram(
      raw({
        rows: [
          {
            workout: 'A',
            order: 1,
            name: 'Test Lift',
            tier: 'T2',
            weight: 100,
            stage: 'garbage',
            increment: 5,
            restSeconds: 90,
            base: undefined,
          },
        ],
      }),
    )
    expect(skipped).toBe(0)
    expect(program.workouts.A[0]?.stage).toBe(0)
  })

  it('clamps a zero/negative increment to the unit minimum plate (NOTES B5)', () => {
    const { program } = resolveImportedProgram(
      raw({
        rows: [
          {
            workout: 'A',
            order: 1,
            name: 'Test Lift',
            tier: 'T3',
            weight: 50,
            stage: '3x15+',
            increment: 0,
            restSeconds: 75,
            base: undefined,
          },
        ],
      }),
    )
    expect(program.workouts.A[0]?.increment).toBe(2.5)
  })

  it('treats a 0 or missing base as absent, not a stored zero (the ||-zero trap)', () => {
    const { program } = resolveImportedProgram(
      raw({
        rows: [
          {
            workout: 'A',
            order: 1,
            name: 'Test T2',
            tier: 'T2',
            weight: 100,
            stage: '3x10',
            increment: 5,
            restSeconds: 150,
            base: 0,
          },
          {
            workout: 'A',
            order: 2,
            name: 'Test T2 Other',
            tier: 'T2',
            weight: 100,
            stage: '3x10',
            increment: 5,
            restSeconds: 150,
            base: undefined,
          },
        ],
      }),
    )
    expect(program.workouts.A[0]?.base).toBeUndefined()
    expect(program.workouts.A[1]?.base).toBeUndefined()
  })

  it('keeps a real base for T2', () => {
    const { program } = resolveImportedProgram(
      raw({
        rows: [
          {
            workout: 'C',
            order: 1,
            name: 'Test T2',
            tier: 'T2',
            weight: 120,
            stage: '3x6',
            increment: 5,
            restSeconds: 150,
            base: 110,
          },
        ],
      }),
    )
    expect(program.workouts.C[0]?.base).toBe(110)
  })

  it('carries last/lastDate through unchanged', () => {
    const { program } = resolveImportedProgram(raw({ last: 'C', lastDate: '2026-11-20T10:00' }))
    expect(program.last).toBe('C')
    expect(program.lastDate).toBe('2026-11-20T10:00')
  })
})
