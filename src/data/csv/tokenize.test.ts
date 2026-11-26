import { describe, expect, it } from 'vitest'
import {
  cellByName,
  firstPresent,
  headerIndex,
  isEmptyRow,
  tokenizeCsv,
  toNumber,
} from './tokenize'

describe('tokenizeCsv', () => {
  it('splits plain rows', () => {
    expect(tokenizeCsv('a,b,c\n1,2,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ])
  })

  it('keeps a comma inside a quoted field', () => {
    // The whole reason this module exists: a naive split on "," would shift
    // every column after the date by one.
    const rows = tokenizeCsv('title,start_time,reps\nTest A,"01 Jan 2030, 18:30",5')
    expect(rows[1]).toEqual(['Test A', '01 Jan 2030, 18:30', '5'])
  })

  it('unescapes "" inside a quoted field', () => {
    const rows = tokenizeCsv('name,note\n"Widget ""Pro"" Row","said ""hi"", twice"')
    expect(rows[1]).toEqual(['Widget "Pro" Row', 'said "hi", twice'])
  })

  it('keeps a newline inside a quoted field', () => {
    const rows = tokenizeCsv('a,b\n"line one\nline two",x\nc,d')
    expect(rows).toEqual([
      ['a', 'b'],
      ['line one\nline two', 'x'],
      ['c', 'd'],
    ])
  })

  it('normalises a CRLF inside a quoted field to LF', () => {
    const rows = tokenizeCsv('a\r\n"one\r\ntwo"\r\n')
    expect(rows).toEqual([['a'], ['one\ntwo']])
  })

  it('handles CRLF line endings', () => {
    expect(tokenizeCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('handles a lone CR as a line ending', () => {
    expect(tokenizeCsv('a,b\r1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('does not emit a row for a trailing newline', () => {
    expect(tokenizeCsv('a,b\n1,2\n')).toHaveLength(2)
    expect(tokenizeCsv('a,b\r\n1,2\r\n')).toHaveLength(2)
  })

  it('drops blank lines, including several trailing ones', () => {
    // Pins the documented blank-line policy: a line with no content at all is
    // dropped wherever it appears, which is what both parsers want for the
    // program export's blank separator line.
    expect(tokenizeCsv('a,b\n1,2\n\n\n3,4\n\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ])
  })

  it('keeps a row of empty fields and a quoted empty field', () => {
    expect(tokenizeCsv('a,b,c\n,,\n""\n')).toEqual([
      ['a', 'b', 'c'],
      ['', '', ''],
      [''],
    ])
  })

  it('keeps a trailing empty field', () => {
    expect(tokenizeCsv('a,b,\n1,2,')).toEqual([
      ['a', 'b', ''],
      ['1', '2', ''],
    ])
  })

  it('strips a UTF-8 BOM from the first header cell', () => {
    const rows = tokenizeCsv('\uFEFFtitle,reps\nTest A,5')
    expect(rows[0]).toEqual(['title', 'reps'])
  })

  it('returns no rows for empty input', () => {
    expect(tokenizeCsv('')).toEqual([])
    expect(tokenizeCsv('\n\n')).toEqual([])
  })

  it('keeps what it read from an unterminated quote', () => {
    expect(tokenizeCsv('a,"unfinished')).toEqual([['a', 'unfinished']])
  })
})

describe('row helpers', () => {
  it('isEmptyRow treats whitespace-only rows as empty', () => {
    expect(isEmptyRow([])).toBe(true)
    expect(isEmptyRow([''])).toBe(true)
    expect(isEmptyRow(['', '  '])).toBe(true)
    expect(isEmptyRow(['', 'x'])).toBe(false)
  })

  it('headerIndex lowercases, trims, and lets the first duplicate win', () => {
    const columns = headerIndex([' Title ', 'REPS', 'reps'])
    expect(columns.get('title')).toBe(0)
    expect(columns.get('reps')).toBe(1)
  })

  it('cellByName returns empty string for an absent column or a short row', () => {
    const columns = headerIndex(['title', 'reps', 'weight_lbs'])
    expect(cellByName(['Test A', ' 5 '], columns, 'reps')).toBe('5')
    expect(cellByName(['Test A', '5'], columns, 'weight_lbs')).toBe('')
    expect(cellByName(['Test A', '5'], columns, 'nope')).toBe('')
  })

  it('firstPresent picks the first known alias', () => {
    const columns = headerIndex(['next_weight_lbs'])
    expect(firstPresent(columns, ['next_weight', 'next_weight_lbs'])).toBe('next_weight_lbs')
    expect(firstPresent(columns, ['next_weight_kg'])).toBeUndefined()
  })

  it('toNumber coerces blanks and junk to 0', () => {
    expect(toNumber('82.5')).toBe(82.5)
    expect(toNumber(' 100 ')).toBe(100)
    expect(toNumber('')).toBe(0)
    expect(toNumber('bodyweight')).toBe(0)
    expect(toNumber('Infinity')).toBe(0)
  })
})
