// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '../../types'
import type { ImportSummary } from '../../state/contract'
import { dLabel } from '../../engine/format'
import { Progress } from './Progress'
import { renderScreen, testSession } from './screenTestUtils'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2030-04-01T18:00:00').getTime()

/**
 * Invented history. `Test Secondary (Barbell)` is logged three times and
 * `Test Squat (Barbell)` twice, so the picker's "most-logged" default is the
 * secondary lift — and both names exist in `makeTestStore()`'s program, so the
 * series pick up a real tier.
 */
function history(): Session[] {
  return [
    testSession({
      startedAt: T0,
      letter: 'A',
      exercises: [
        {
          name: 'Test Squat (Barbell)',
          sets: [
            { weight: 100, reps: 5 },
            { weight: 100, reps: 5 },
            { weight: 105, reps: 3 },
          ],
        },
        { name: 'Test Secondary (Barbell)', sets: [{ weight: 80, reps: 10 }] },
      ],
    }),
    testSession({
      startedAt: T0 + 7 * DAY,
      letter: 'A',
      exercises: [
        { name: 'Test Squat (Barbell)', sets: [{ weight: 115, reps: 3 }] },
        { name: 'Test Secondary (Barbell)', sets: [{ weight: 85, reps: 10 }] },
      ],
    }),
    testSession({
      startedAt: T0 + 14 * DAY,
      letter: 'C',
      minutes: 52,
      exercises: [
        { name: 'Test Secondary (Barbell)', sets: [{ weight: 90, reps: 8 }] },
      ],
    }),
  ]
}

function stats(): Array<string | null> {
  return [...document.querySelectorAll('.pstats b')].map((b) => b.textContent)
}

/**
 * jsdom has no download mechanism — it treats a click on a blob URL as a page
 * navigation it can't perform — so the object URL is made to fail and the
 * component takes its documented fallback path instead.
 */
function noDownloads() {
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    throw new Error('no object URLs here')
  })
}

describe('Progress', () => {
  it('defaults the picker to the most-logged exercise', () => {
    renderScreen(<Progress />, { sessions: history() })

    const select = screen.getByLabelText('Exercise')
    expect((select as HTMLSelectElement).value).toBe('Test Secondary (Barbell)')
    // Frequency order, so the default is simply the first option.
    expect([...(select as HTMLSelectElement).options].map((o) => o.value)).toEqual([
      'Test Secondary (Barbell)',
      'Test Squat (Barbell)',
    ])
  })

  it('charts the selected exercise, and re-series on a change', async () => {
    renderScreen(<Progress />, { sessions: history() })

    // The secondary lift is a T2 in both workout A and workout C.
    expect([...document.querySelectorAll('.legend span')].map((s) => s.textContent)).toEqual([
      'Workout A · T2',
      'Workout C · T2',
    ])
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Heaviest set per session for Test Secondary (Barbell)',
    )
    // Stats follow the primary series — lowest tier, then most points, so
    // workout A's two sessions rather than workout C's one.
    expect(stats()).toEqual(['85 lb', '85 lb', '+5 lb'])

    await userEvent.selectOptions(
      screen.getByLabelText('Exercise'),
      'Test Squat (Barbell)',
    )

    // Squat is only ever logged at workout A, where it's the T1.
    expect([...document.querySelectorAll('.legend span')].map((s) => s.textContent)).toEqual([
      'Workout A · T1',
    ])
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Heaviest set per session for Test Squat (Barbell)',
    )
    expect(stats()).toEqual(['115 lb', '115 lb', '+10 lb'])
  })

  it('renders the chart container even though jsdom reports no size', () => {
    renderScreen(<Progress />, { sessions: history() })
    expect(document.querySelector('.fig')).not.toBeNull()
    expect(document.querySelectorAll('polyline')).toHaveLength(0)
  })

  it('converts the charted stats into the display unit', () => {
    renderScreen(<Progress />, {
      sessions: history(),
      settings: { unit: 'kg' },
      program: { unit: 'lb' },
    })
    // 85 lb logged → 38.56 kg, converted at display time because the session
    // keeps its own unit (NOTES §4, B2).
    expect(stats()[0]).toBe('38.56 kg')
  })

  it('lists recent sessions newest first with grouped set strings', () => {
    const sessions = history()
    renderScreen(<Progress />, { sessions })

    // Date labels come from the engine's `dLabel`, which uses the runtime
    // locale (as the reference does), so the expectation is built the same way
    // rather than hardcoding en-US strings.
    const blocks = [...document.querySelectorAll('.hist')]
    expect(blocks.map((b) => b.querySelector('b')?.textContent)).toEqual([
      `Workout C · ${dLabel(sessions[2]?.date ?? '')}`,
      `Workout A · ${dLabel(sessions[1]?.date ?? '')}`,
      `Workout A · ${dLabel(sessions[0]?.date ?? '')}`,
    ])

    const oldest = blocks[2]
    expect(oldest).toBeDefined()
    if (oldest === undefined) return
    const lines = [...oldest.querySelectorAll('.ln')].map((ln) =>
      [...ln.querySelectorAll('span')].map((s) => s.textContent),
    )
    // Adjacent equal weights group; 105 starts a new group (engine `setStr`).
    expect(lines).toEqual([
      ['Test Squat (Barbell)', '100×5,5  105×3'],
      ['Test Secondary (Barbell)', '80×10'],
    ])
  })

  it('says so when there is no history at all', () => {
    renderScreen(<Progress />)
    expect(document.body.textContent).toContain('No sessions logged yet')
    expect(document.body.textContent).toContain('Nothing logged yet.')
    expect(screen.queryByLabelText('Exercise')).toBeNull()
  })

  describe('backup', () => {
    it('export buttons call the export actions', () => {
      noDownloads()
      const exportWorkoutsCsv = vi.fn(() => 'workout,rows\n')
      const exportProgramCsv = vi.fn(() => 'program,rows\n')
      renderScreen(<Progress />, {
        sessions: history(),
        actions: { exportWorkoutsCsv, exportProgramCsv },
      })

      fireEvent.click(screen.getByRole('button', { name: 'Export workouts (CSV)' }))
      expect(exportWorkoutsCsv).toHaveBeenCalledTimes(1)

      fireEvent.click(screen.getByRole('button', { name: 'Export program (CSV)' }))
      expect(exportProgramCsv).toHaveBeenCalledTimes(1)
    })

    it('reports when the browser cannot start a download', async () => {
      noDownloads()
      renderScreen(<Progress />, {
        sessions: history(),
        actions: { exportWorkoutsCsv: () => 'workout,rows\n' },
      })

      fireEvent.click(screen.getByRole('button', { name: 'Export workouts (CSV)' }))

      // No download and no clipboard either — the same fallback chain a
      // locked-down WebView takes (reference 498).
      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toBe(
          "Export isn't available in this view",
        )
      })
    })

    it('a chosen workouts file is read and handed to the import action', async () => {
      const importWorkoutsCsv = vi.fn<(text: string) => Promise<ImportSummary>>(
        async () => ({ imported: 4, skipped: 1 }),
      )
      renderScreen(<Progress />, { actions: { importWorkoutsCsv } })

      await userEvent.upload(
        screen.getByLabelText('Import workouts CSV'),
        new File(['title,start_time\nGzclp A,1 Apr 2030, 18:00\n'], 'w.csv', {
          type: 'text/csv',
        }),
      )

      await waitFor(() => {
        expect(importWorkoutsCsv).toHaveBeenCalledTimes(1)
      })
      expect(importWorkoutsCsv.mock.calls[0]?.[0]).toContain('title,start_time')
      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toBe(
          'Imported 4 sessions, skipped 1 rows.',
        )
      })
    })

    it('a chosen program file goes to the program import action', async () => {
      const importProgramCsv = vi.fn<(text: string) => Promise<ImportSummary>>(
        async () => ({ imported: 0, skipped: 0, error: 'no workout column' }),
      )
      renderScreen(<Progress />, { actions: { importProgramCsv } })

      await userEvent.upload(
        screen.getByLabelText('Import program CSV'),
        new File(['nonsense\n'], 'p.csv', { type: 'text/csv' }),
      )

      await waitFor(() => {
        expect(importProgramCsv).toHaveBeenCalledTimes(1)
      })
      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toBe(
          "Couldn't read that file — no workout column",
        )
      })
    })
  })
})
