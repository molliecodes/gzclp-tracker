import { describe, expect, it } from 'vitest'
import { appSessionId, floorToMinute, sessionStartedAt } from './sessionId'
import { hevyTime } from '../engine/format'
import { parseHevyCsv } from './csv/hevy'

describe('floorToMinute', () => {
  it('drops seconds and milliseconds', () => {
    const base = Date.UTC(2030, 2, 1, 10, 22, 0, 0)
    expect(floorToMinute(base + 37_412)).toBe(base)
    expect(floorToMinute(base + 59_999)).toBe(base)
    expect(floorToMinute(base)).toBe(base)
  })

  it('is stable for every instant inside one minute', () => {
    const base = Date.UTC(2030, 2, 1, 10, 22, 0, 0)
    const ids = new Set([0, 1, 500, 37_412, 59_999].map((o) => appSessionId(base + o)))
    expect(ids.size).toBe(1)
  })
})

describe('app session id survives an export/re-import round trip', () => {
  // This is the test that matters. The app mints its id from a raw Date.now()
  // reading, which carries seconds and milliseconds; the CSV export renders
  // timestamps only to the minute, so those are gone by the time anyone
  // re-imports. If the two paths disagree by even a second, re-importing this
  // app's own export re-adds every app-logged session under a second id and
  // silently doubles the user's history — which is what happens when they move
  // to a new phone. Floored on the app side, they agree.
  const header =
    'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps,distance_miles,duration_seconds,rpe,source'

  // A workout started at 10:22:37.412 local — deliberately not on a minute.
  const rawStartedAt = new Date(2030, 2, 1, 10, 22, 37, 412).getTime()
  const rawEndedAt = rawStartedAt + 61 * 60_000

  function exportedRow(): string {
    return [
      header,
      `Gzclp A,"${hevyTime(rawStartedAt)}","${hevyTime(rawEndedAt)}",,Back Squat,,,0,normal,200,5,,,,app`,
    ].join('\n')
  }

  it('rebuilds exactly the id the app would have stored', () => {
    const { sessions } = parseHevyCsv(exportedRow())
    const imported = sessions[0]
    expect(imported).toBeDefined()
    expect(imported?.source).toBe('app')
    expect(imported?.id).toBe(appSessionId(rawStartedAt))
  })

  it('rebuilds exactly the startedAt the app would have stored', () => {
    const { sessions } = parseHevyCsv(exportedRow())
    expect(sessions[0]?.startedAt).toBe(sessionStartedAt(rawStartedAt))
  })

  it('importing the same export twice yields one id, not two', () => {
    const first = parseHevyCsv(exportedRow()).sessions[0]
    const second = parseHevyCsv(exportedRow()).sessions[0]
    expect(first?.id).toBe(second?.id)
    expect(new Set([first?.id, second?.id]).size).toBe(1)
  })
})
