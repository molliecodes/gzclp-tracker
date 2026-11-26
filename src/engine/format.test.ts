import { describe, expect, it } from 'vitest'
import { csvCell, csvRows, dLabel, formatWeight, hevyTime, isoLocal, mmss, plateHint, setStr, shortName } from './format'
import type { LoggedSet } from '../types'
import { platesForWeight } from './plates'

describe('shortName', () => {
  it('strips a trailing parenthetical', () => {
    expect(shortName('Squat (Barbell)')).toBe('Squat')
    expect(shortName('Bicep Curl (Dumbbell)')).toBe('Bicep Curl')
  })

  it('leaves a name with no parenthetical untouched', () => {
    expect(shortName('Goblet Squat')).toBe('Goblet Squat')
  })
})

describe('formatWeight', () => {
  it('composes the formatted number with the unit label', () => {
    expect(formatWeight(130, 'lb')).toBe('130 lb')
    expect(formatWeight(63.75, 'kg')).toBe('63.75 kg')
  })
})

describe('setStr', () => {
  const sets = (pairs: Array<[number, number]>): LoggedSet[] => pairs.map(([weight, reps]) => ({ weight, reps }))

  it('groups consecutive sets of the same weight into one run', () => {
    expect(setStr(sets([[100, 3], [100, 3], [100, 3]]))).toBe('100×3,3,3')
  })

  it('separates runs of different weights with a double space', () => {
    expect(setStr(sets([[100, 5], [100, 5], [80, 10]]))).toBe('100×5,5  80×10')
  })

  // Pins the reference's exact grouping semantics (NOTES build instructions):
  // grouping only looks at the *immediately preceding* group, so a weight
  // that recurs non-adjacently starts a new group instead of merging back
  // into the earlier one.
  it('does NOT merge a weight that repeats non-adjacently', () => {
    expect(setStr(sets([[100, 3], [80, 10], [100, 3]]))).toBe('100×3  80×10  100×3')
  })

  it('returns an empty string for no sets', () => {
    expect(setStr([])).toBe('')
  })

  it('handles a single set', () => {
    expect(setStr(sets([[135, 5]]))).toBe('135×5')
  })
})

describe('mmss', () => {
  it('formats whole minutes', () => {
    expect(mmss(0)).toBe('0:00')
    expect(mmss(60_000)).toBe('1:00')
  })

  it('ceils a partial second up', () => {
    expect(mmss(1)).toBe('0:01')
    expect(mmss(59_001)).toBe('1:00')
  })

  it('pads seconds under 10', () => {
    expect(mmss(65_000)).toBe('1:05')
  })

  it('clamps negative durations to zero instead of going negative', () => {
    expect(mmss(-5000)).toBe('0:00')
  })
})

describe('isoLocal', () => {
  it('formats using local date/time components, not UTC', () => {
    const d = new Date(2026, 10, 24, 19, 34, 0) // Nov 24 2026, 19:34 local
    expect(isoLocal(d.getTime())).toBe('2026-11-24T19:34')
  })

  it('zero-pads month, day, hour, and minute', () => {
    const d = new Date(2026, 0, 2, 3, 4, 0) // Jan 2 2026, 03:04 local
    expect(isoLocal(d.getTime())).toBe('2026-01-02T03:04')
  })
})

describe('dLabel', () => {
  // Uses a full local-ISO-to-the-minute string (what Session.date/
  // Program.lastDate actually contain), not a bare "YYYY-MM-DD" date. A
  // date-only string is parsed as UTC midnight by `Date`, which would then
  // render one calendar day earlier in any timezone behind UTC — exactly
  // the UTC-shift hazard NOTES §1 warns about, just on the parse side
  // instead of the format side.
  it('formats a valid local-ISO date string with an explicit locale for determinism', () => {
    // Tuesday, Nov 24 2026
    expect(dLabel('2026-11-24T19:34', 'en-US')).toBe('Tue, Nov 24')
  })

  it('falls back to the raw string for an unparseable date', () => {
    expect(dLabel('not-a-date', 'en-US')).toBe('not-a-date')
  })
})

describe('hevyTime', () => {
  it('formats as "D Mon YYYY, HH:MM"', () => {
    const d = new Date(2026, 10, 24, 19, 34, 0)
    expect(hevyTime(d.getTime())).toBe('24 Nov 2026, 19:34')
  })

  it('zero-pads hours and minutes but not the day-of-month', () => {
    const d = new Date(2026, 2, 5, 8, 2, 0)
    expect(hevyTime(d.getTime())).toBe('5 Mar 2026, 08:02')
  })
})

describe('csvCell', () => {
  it('leaves a plain value unquoted', () => {
    expect(csvCell('Squat')).toBe('Squat')
    expect(csvCell(130)).toBe('130')
  })

  it('quotes and escapes a value containing a comma', () => {
    expect(csvCell('16 Mar 2026, 17:36')).toBe('"16 Mar 2026, 17:36"')
  })

  it('doubles embedded quotes', () => {
    expect(csvCell('5" plate')).toBe('"5"" plate"')
  })

  it('quotes a value containing a newline', () => {
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"')
  })

  it('renders null/undefined as empty string', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
  })
})

describe('csvRows', () => {
  it('joins cells with commas and rows with newlines, trailing newline included', () => {
    expect(csvRows([['a', 'b'], [1, 2]])).toBe('a,b\n1,2\n')
  })

  it('quotes cells that need it inside a full row', () => {
    expect(csvRows([['title', 'start_time'], ['Gzclp A', '16 Mar 2026, 17:36']])).toBe(
      'title,start_time\nGzclp A,"16 Mar 2026, 17:36"\n',
    )
  })
})

describe('plateHint', () => {
  it('renders empty string for not-barbell and below-bar', () => {
    expect(plateHint(platesForWeight('Bicep Curl (Dumbbell)', 30, 'lb'))).toBe('')
    expect(plateHint(platesForWeight('Squat (Barbell)', 30, 'lb'))).toBe('')
  })

  it('renders "empty bar" for exactly the bar weight', () => {
    expect(plateHint(platesForWeight('Squat (Barbell)', 45, 'lb'))).toBe('empty bar')
  })

  it('renders a plate breakdown joined with " + " and a "/ side" suffix', () => {
    expect(plateHint(platesForWeight('Squat (Barbell)', 175, 'lb'))).toBe('45 + 10 + 10 / side')
  })

  it('appends the doubled leftover in parens when the plate set cannot make the remainder', () => {
    expect(plateHint(platesForWeight('Squat (Barbell)', 101, 'lb'))).toBe('25 + 2.5 / side (+1)')
  })
})
