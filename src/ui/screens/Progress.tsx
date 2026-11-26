/**
 * Progress. Port of `vProgress` (reference 402–419): an exercise picker, the
 * heaviest-set chart, three summary stats, backup, and recent sessions.
 *
 * Two things worth knowing:
 *
 * - **Exercise names match exactly.** `exNames` keys on the logged name, and
 *   so does the series lookup, so "Bench Press (Barbell)" and "Bench Press
 *   (Dumbbell)" are different lines on purpose (NOTES §10).
 * - **Every weight is converted through `useDisplay()`** before it's plotted
 *   or printed, because each session keeps the unit it was recorded in
 *   (NOTES §4, B2). A history with both lb and kg sessions therefore plots on
 *   one scale instead of ranking 100 kg below 150 lb.
 */

import { useMemo, useState } from 'react'
import type { SessionLetter, Tier } from '../../types'
import { useStore } from '../../state/store'
import { useDisplay } from '../display'
import { allSessions, exNames } from '../../engine/stats'
import { dLabel, setStr } from '../../engine/format'
import { BackupCard } from '../components/BackupCard'
import { Chart, type ChartPoint, type ChartSeries } from '../components/Chart'
import { ScreenHeader } from '../components/ScreenHeader'
import './Progress.css'

/** The reference caps the history list at 40 sessions (line 411). */
const RECENT_LIMIT = 40

export function Progress() {
  const { program, sessions, actions } = useStore()
  const display = useDisplay()

  const names = useMemo(() => exNames(sessions), [sessions])
  const [picked, setPicked] = useState<string | null>(null)
  /**
   * Defaults to the most-logged exercise (`exNames` is frequency-ordered), and
   * falls back to it again if the picked name vanishes — which happens when an
   * import replaces the history. Derived rather than synced in an effect, so
   * there's no render where the select points at a name with no series.
   */
  const selected = picked !== null && names.includes(picked) ? picked : (names[0] ?? null)

  const ordered = useMemo(() => allSessions(sessions), [sessions])

  const series = useMemo<ChartSeries[]>(() => {
    if (selected === null) return []

    /**
     * Colour comes from the exercise's *current* configured tier, so editing
     * the program can recolour a historical series (reference `tierOf`, 406).
     * Intentional: the line answers "how is this lift going", and the tier is
     * part of how you read it today.
     */
    const tierOf = (letter: SessionLetter): Tier => {
      if (letter === '-') return 3
      const entry = (program.workouts[letter] ?? []).find((e) => e.name === selected)
      return entry?.tier ?? 3
    }

    const byLetter = new Map<SessionLetter, ChartPoint[]>()
    // Oldest first, so each polyline's points run left to right.
    for (const session of [...ordered].reverse()) {
      const ex = session.exercises.find((x) => x.name === selected)
      if (ex === undefined || ex.sets.length === 0) continue
      const heaviest = ex.sets.reduce((max, set) => Math.max(max, set.weight), 0)
      const points = byLetter.get(session.letter) ?? []
      points.push({
        t: session.startedAt,
        v: display.convert(heaviest, session.unit),
        title: `${dLabel(session.date)}: ${display.weight(heaviest, session.unit)}`,
      })
      byLetter.set(session.letter, points)
    }

    return [...byLetter.keys()]
      .sort()
      .map((letter) => ({
        key: letter,
        tier: tierOf(letter),
        points: byLetter.get(letter) ?? [],
      }))
  }, [ordered, selected, program, display])

  /**
   * The series the stats describe: lowest tier first, then the longest. With
   * one lift programmed at T1 in workout A and as a T2 in workout C, the
   * numbers follow the T1 line (reference 408).
   */
  const primary = [...series].sort(
    (a, b) => a.tier - b.tier || b.points.length - a.points.length,
  )[0]
  const points = primary?.points ?? []
  const best = points.reduce((max, p) => Math.max(max, p.v), 0)
  const latest = points[points.length - 1]
  const first = points[0]
  const change =
    first !== undefined && latest !== undefined ? latest.v - first.v : null

  // `from: display.unit` because these values were already converted above;
  // `weight()`'s default source is the program's unit, which is the wrong
  // scale for an already-converted number.
  const show = (value: number) => display.weight(value, display.unit)

  const oldest = ordered[ordered.length - 1]
  const recent = ordered.slice(0, RECENT_LIMIT)

  return (
    <>
      <ScreenHeader
        eyebrow={
          oldest === undefined
            ? 'No sessions logged yet'
            : `${ordered.length} sessions logged since ${dLabel(oldest.date)}`
        }
        title="Progress"
      />

      <section className="card">
        <label htmlFor="progress-exercise">Exercise</label>
        {names.length === 0 ? (
          <p className="mut">
            Log a workout or import a CSV and your lifts will show up here.
          </p>
        ) : (
          <select
            id="progress-exercise"
            value={selected ?? ''}
            onChange={(event) => setPicked(event.target.value)}
          >
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}

        <div className="legend">
          {series.map((s) => (
            <span key={s.key}>
              <i style={{ background: `var(--t${s.tier})` }} />
              Workout {s.key}
              {s.key === '-' ? '' : ` · T${s.tier}`}
            </span>
          ))}
        </div>

        <Chart
          series={series}
          label={`Heaviest set per session for ${selected ?? 'no exercise'}`}
        />

        <div className="mut" style={{ marginTop: 10 }}>
          Heaviest set per session
          {primary !== undefined && (
            <span className="mut">
              {' '}
              (Workout {primary.key}
              {primary.key === '-' ? '' : ` · T${primary.tier}`})
            </span>
          )}
        </div>
        <div className="pstats">
          <div>
            <span className="mut">Best</span>
            <b>{points.length > 0 ? show(best) : '—'}</b>
          </div>
          <div>
            <span className="mut">Latest</span>
            <b>{latest === undefined ? '—' : show(latest.v)}</b>
          </div>
          <div>
            <span className="mut">Since start</span>
            <b>{change === null ? '—' : `${change >= 0 ? '+' : ''}${show(change)}`}</b>
          </div>
        </div>
      </section>

      <h2>Backup</h2>
      <BackupCard
        exportWorkoutsCsv={actions.exportWorkoutsCsv}
        exportProgramCsv={actions.exportProgramCsv}
        importWorkoutsCsv={actions.importWorkoutsCsv}
        importProgramCsv={actions.importProgramCsv}
      />

      <h2>Recent sessions</h2>
      <section className="card">
        {recent.length === 0 && <p className="mut">Nothing logged yet.</p>}
        {recent.map((session) => (
          <div className="hist" key={session.id}>
            <div className="hist-head">
              <b>
                Workout {session.letter} · {dLabel(session.date)}
              </b>
              <span className="mut">
                {session.minutes > 0 ? `${session.minutes} min` : ''}
                {session.source === 'hevy' ? ' · Hevy' : ''}
              </span>
            </div>
            {session.exercises.map((ex) => (
              <div className="ln" key={ex.name}>
                <span>{ex.name}</span>
                <span>
                  {/* Converted set by set, so a kg session reads in lb when
                      that's the display unit. `setStr` groups adjacent equal
                      weights, and conversion is a single multiply, so equal
                      stored weights stay equal and still group. */}
                  {setStr(
                    ex.sets.map((set) => ({
                      weight: display.convert(set.weight, session.unit),
                      reps: set.reps,
                    })),
                  )}
                </span>
              </div>
            ))}
          </div>
        ))}
      </section>
    </>
  )
}
