import { describe, expect, it } from 'vitest'
import { parseProgramCsv } from './program'

// Synthetic throughout: invented lift names and round weights.

const CURRENT_HEADER = 'workout,order,exercise,tier,next_weight,stage,add,rest_sec,t2_reset_base'
const LEGACY_HEADER =
  'workout,order,exercise,tier,next_weight_lbs,stage,add_lbs,rest_sec,t2_reset_base_lbs'

describe('parseProgramCsv', () => {
  it('parses exercise rows, leaving tier and stage raw for the engine', () => {
    const csv =
      `${LEGACY_HEADER}\n` +
      'A,1,Test Squat (Barbell),T1,100,5x3+,5,120,\n' +
      'A,2,Test Bench (Barbell),T2,50,3x8,5,120,40\n' +
      'A,3,Test Curl (Dumbbell),T3,20,3x15+,5,75,\n'

    const { rows, unit } = parseProgramCsv(csv)
    expect(unit).toBe('lb')
    expect(rows).toEqual([
      {
        workout: 'A',
        order: 1,
        name: 'Test Squat (Barbell)',
        tier: 'T1',
        weight: 100,
        stage: '5x3+',
        increment: 5,
        restSeconds: 120,
        base: undefined,
      },
      {
        workout: 'A',
        order: 2,
        name: 'Test Bench (Barbell)',
        tier: 'T2',
        weight: 50,
        stage: '3x8',
        increment: 5,
        restSeconds: 120,
        base: 40,
      },
      {
        workout: 'A',
        order: 3,
        name: 'Test Curl (Dumbbell)',
        tier: 'T3',
        weight: 20,
        stage: '3x15+',
        increment: 5,
        restSeconds: 75,
        base: undefined,
      },
    ])
  })

  it('reads the trailing last_completed line instead of emitting a junk exercise', () => {
    // The real export ends with a blank line and then this row; a naive loop
    // turns it into an exercise named "C".
    const csv =
      `${LEGACY_HEADER}\n` +
      'A,1,Test Squat (Barbell),T1,100,5x3+,5,120,\n' +
      'D,1,Test Crunch (Machine),T3,20,3x15+,5,75,\n' +
      '\n' +
      'last_completed,C,2030-11-26T10:22\n'

    const { rows, last, lastDate } = parseProgramCsv(csv)
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.name)).not.toContain('C')
    expect(last).toBe('C')
    expect(lastDate).toBe('2030-11-26T10:22')
  })

  it("reads a '-' last letter and a missing last date", () => {
    const csv = `${LEGACY_HEADER}\n\nlast_completed,-,\n`
    const { last, lastDate } = parseProgramCsv(csv)
    expect(last).toBe('-')
    expect(lastDate).toBeNull()
  })

  it('leaves last null when the file has no last_completed line', () => {
    const csv = `${LEGACY_HEADER}\nA,1,Test Squat (Barbell),T1,100,5x3+,5,120,\n`
    const { last, lastDate } = parseProgramCsv(csv)
    expect(last).toBeNull()
    expect(lastDate).toBeNull()
  })

  it('ignores an unreadable last_completed letter', () => {
    const csv = `${LEGACY_HEADER}\n\nlast_completed,Gzclp C,2030-11-26T10:22\n`
    expect(parseProgramCsv(csv).last).toBeNull()
  })

  it('accepts the current unsuffixed headers', () => {
    const csv = `${CURRENT_HEADER}\nB,1,Test Deadlift (Barbell),T1,200,6x2+,10,120,\n`
    const { rows, unit } = parseProgramCsv(csv)
    expect(unit).toBe('lb')
    expect(rows[0]?.weight).toBe(200)
    expect(rows[0]?.increment).toBe(10)
    expect(rows[0]?.stage).toBe('6x2+')
  })

  it('accepts kg headers and reports the unit', () => {
    const header =
      'workout,order,exercise,tier,next_weight_kg,stage,add_kg,rest_sec,t2_reset_base_kg'
    const csv = `${header}\nB,1,Test Deadlift (Barbell),T1,100,6x2+,2.5,120,\n`
    const { rows, unit } = parseProgramCsv(csv)
    expect(unit).toBe('kg')
    expect(rows[0]?.increment).toBe(2.5)
  })

  it('prefers an explicit unit column over the header suffix', () => {
    const csv =
      `${CURRENT_HEADER},unit\n` + 'B,1,Test Deadlift (Barbell),T1,100,6x2+,2.5,120,,kg\n'
    expect(parseProgramCsv(csv).unit).toBe('kg')
  })

  it('tolerates a missing t2_reset_base column', () => {
    const header = 'workout,order,exercise,tier,next_weight_lbs,stage,add_lbs,rest_sec'
    const csv = `${header}\nC,1,Test Press (Barbell),T2,50,3x10,5,120\n`
    const { rows } = parseProgramCsv(csv)
    expect(rows[0]?.base).toBeUndefined()
    expect(rows[0]?.restSeconds).toBe(120)
  })

  it('reads columns by name, in any order, ignoring extras', () => {
    const header = 'stage,exercise,notes,tier,workout,rest_sec,next_weight_lbs,add_lbs,order'
    const csv = `${header}\n10x1+,Test Squat (Barbell),be brave,T1,A,180,120,5,1\n`
    const { rows } = parseProgramCsv(csv)
    expect(rows[0]).toMatchObject({
      workout: 'A',
      name: 'Test Squat (Barbell)',
      tier: 'T1',
      weight: 120,
      stage: '10x1+',
      increment: 5,
      restSeconds: 180,
      order: 1,
    })
  })

  it('skips rows with no workout letter or no exercise name', () => {
    const csv =
      `${LEGACY_HEADER}\n` +
      'A,1,Test Squat (Barbell),T1,100,5x3+,5,120,\n' +
      ',2,Orphan Row,T3,20,3x15+,5,75,\n' +
      'E,3,Not A Workout,T3,20,3x15+,5,75,\n' +
      'B,1,,T3,20,3x15+,5,75,\n'
    expect(parseProgramCsv(csv).rows.map((r) => r.name)).toEqual(['Test Squat (Barbell)'])
  })

  it('falls back to positional order when the order cell is blank or junk', () => {
    const csv =
      `${LEGACY_HEADER}\n` +
      'A,,Test Squat (Barbell),T1,100,5x3+,5,120,\n' +
      'A,x,Test Bench (Barbell),T2,50,3x8,5,120,\n' +
      'B,,Test Row (Barbell),T2,60,3x8,5,120,\n'
    expect(parseProgramCsv(csv).rows.map((r) => [r.workout, r.order])).toEqual([
      ['A', 1],
      ['A', 2],
      ['B', 1],
    ])
  })

  it('coerces blank and unparseable numbers to 0 rather than NaN', () => {
    const csv = `${LEGACY_HEADER}\nA,1,Test Squat (Barbell),T1,,5x3+,,,\n`
    expect(parseProgramCsv(csv).rows[0]).toMatchObject({
      weight: 0,
      increment: 0,
      restSeconds: 0,
      base: undefined,
    })
  })

  it('handles CRLF endings and a quoted exercise name containing a comma', () => {
    const csv =
      `${LEGACY_HEADER}\r\n` +
      'A,1,"Test Squat, Low Bar (Barbell)",T1,100,5x3+,5,120,\r\n' +
      '\r\n' +
      'last_completed,A,2030-11-26T10:22\r\n'
    const { rows, last } = parseProgramCsv(csv)
    expect(rows[0]?.name).toBe('Test Squat, Low Bar (Barbell)')
    expect(rows[0]?.tier).toBe('T1')
    expect(last).toBe('A')
  })

  it('returns an empty import for empty input', () => {
    expect(parseProgramCsv('')).toEqual({ unit: 'lb', rows: [], last: null, lastDate: null })
  })

  it('throws when the file is not a program export', () => {
    expect(() => parseProgramCsv('a,b\n1,2\n')).toThrow(/not a program export/i)
  })

  it('keeps the shape of a full four-workout program', () => {
    // Mirrors the real export's shape — A with 5 exercises, B/C/D with 6 —
    // without any of its names or weights.
    const lines = [LEGACY_HEADER]
    const counts: Array<[string, number]> = [
      ['A', 5],
      ['B', 6],
      ['C', 6],
      ['D', 6],
    ]
    for (const [letter, count] of counts) {
      for (let i = 1; i <= count; i += 1) {
        lines.push(`${letter},${i},Test Lift ${letter}${i},T3,20,3x15+,5,75,`)
      }
    }
    lines.push('', 'last_completed,C,2030-11-26T10:22')

    const { rows, last } = parseProgramCsv(`${lines.join('\n')}\n`)
    expect(rows).toHaveLength(23)
    expect(rows.filter((r) => r.workout === 'A')).toHaveLength(5)
    expect(rows.filter((r) => r.workout === 'D')).toHaveLength(6)
    expect(last).toBe('C')
  })
})
