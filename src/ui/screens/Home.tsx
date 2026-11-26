/**
 * Home. Port of `vHome` (reference 369–380).
 *
 * Differences from the reference, all deliberate:
 *
 * - The greeting uses `settings.userName`; the reference hardcodes a real
 *   person's name (line 374, NOTES §2.3).
 * - The `#sync` pill is gone with the rest of the Firestore machinery
 *   (NOTES §2).
 * - The speech bubble shows the local fallback line only. The Anthropic-powered
 *   pep talk (`genCoach`, 359) is phase 4 and opt-in via
 *   `settings.pepTalkEnabled`, so there is no "↻ New pep talk" button yet.
 * - Weights render through `useDisplay()`; nothing here passes a unit into an
 *   engine call except `moodNow`, which has no unit-free form — see the note at
 *   its call site.
 */

import { useEffect, useRef, useState } from 'react'
import type { WorkoutLetter } from '../../types'
import { useStore } from '../../state/store'
import { useDisplay } from '../display'
import { homeStats, moodNow } from '../../engine/stats'
import { nextLetter, stageLabel } from '../../engine/schemes'
import { shortName } from '../../engine/format'
import { Clawd } from '../components/Clawd'
import { InProgressBanner } from '../components/Banner'
import { PlanList } from '../components/PlanList'
import { ScreenHeader } from '../components/ScreenHeader'
import { StartButton } from '../components/StartButton'
import { StatTiles } from '../components/StatTiles'
import { useArmedAction } from '../components/useArmedAction'
import './Home.css'

/** How long Clawd's celebration jump runs, matching Clawd's own keyframes. */
const JUMP_MS = 700

export interface HomeProps {
  /**
   * Injected clock. The engine's `moodNow`/`homeStats` take `now` explicitly
   * so they're testable; this prop is the same idea one level up. Defaults to
   * the time the screen mounted — deliberately not re-read on every render, so
   * the greeting can't flip mid-interaction.
   */
  now?: number
  /**
   * **One-shot.** Set when a workout saves, consumed by the next Home render
   * to make Clawd jump exactly once (reference 264 and 464).
   *
   * `contract.ts` offers no channel for it — there's no field on `AppState`
   * and no action to consume one — so it arrives as a prop from whichever
   * caller navigates here after `saveWorkout()` resolves, and is consumed into
   * local state here. The consume latch is a **ref**, not derived state: under
   * StrictMode an effect runs setup → cleanup → setup on the same instance, so
   * a boolean guard held in state (or cleared in the effect's cleanup) either
   * fires the celebration twice or loses it entirely. A ref survives the
   * double-invoke, so the jump fires once per mount and a re-render with the
   * prop still `true` is ignored.
   */
  celebrate?: boolean
  /** Shell navigation — the store has no concept of the current view. */
  onResume?: () => void
  onStarted?: (letter: WorkoutLetter) => void
}

function greeting(hour: number): string {
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function Home({ now, celebrate = false, onResume, onStarted }: HomeProps) {
  const { settings, program, sessions, active, actions } = useStore()
  const display = useDisplay()

  const [mountedAt] = useState(() => Date.now())
  const nowMs = now ?? mountedAt

  const [celebrating, setCelebrating] = useState(false)
  const consumed = useRef(false)

  useEffect(() => {
    if (!celebrate || consumed.current) return
    setCelebrating(true)
    // The latch closes when the jump *ends*, not when it starts, and the timer
    // is owned by this effect. Both details matter under StrictMode, which runs
    // setup → cleanup → setup on one instance:
    //
    // - closing the latch on setup would make the second pass early-return, so
    //   the cleanup that just cancelled the timer would never reschedule it and
    //   the jump class would stick forever;
    // - a timer cleared by some *other* effect's unmount cleanup has the same
    //   problem, which is why it lives here rather than in a shared ref.
    //
    // The effect only depends on `celebrate`, so a re-render with the prop
    // still true doesn't re-run it; once the latch is closed, a genuine
    // re-run early-returns. Net effect: exactly one jump per mount.
    const timer = setTimeout(() => {
      consumed.current = true
      setCelebrating(false)
    }, JUMP_MS)
    return () => clearTimeout(timer)
  }, [celebrate])

  // Starting while a workout is already running is a two-tap confirm, sharing
  // the screen's one armed token (NOTES §6).
  const armed = useArmedAction()

  const upcoming = nextLetter(program)
  const plan = program.workouts[upcoming] ?? []
  const t1 = plan.find((e) => e.tier === 1)

  const stats = homeStats(sessions, nowMs)
  // The one engine call that takes a unit. `moodNow` needs both the program's
  // unit (which it reads off `program`) and the display unit, and has no
  // unit-free form — NOTES §10 predicted this would be the rough edge of the
  // display boundary. Flagged in the handover rather than worked around.
  const mood = moodNow(sessions, program, display.unit, nowMs)

  const date = new Date(nowMs)
  const dateLine = date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })

  /**
   * The local fallback pep talk — `localPep` (reference 341). Same shape: the
   * next workout's letter, its T1 lift, that lift's weight and its scheme.
   */
  const pep =
    `Workout ${upcoming} is up next` +
    (t1 === undefined
      ? '.'
      : `: ${shortName(t1.name)} at ${display.weight(t1.weight)} for ${stageLabel(t1.tier, t1.stage)}.`) +
    ' Show up, hit your sets, log them. That’s the whole job today.'

  const start = (letter: WorkoutLetter) => {
    armed.clear()
    actions.startWorkout(letter)
    onStarted?.(letter)
  }

  return (
    <div {...armed.rootProps}>
      <ScreenHeader
        eyebrow={dateLine}
        title={`${greeting(date.getHours())}, ${settings.userName}`}
      />

      <section className="hero">
        <div className={`hero-coach${celebrating ? ' is-celebrating' : ''}`}>
          <Clawd mood={mood.mood} look={settings.coach} />
        </div>
        <div className="bubble" aria-live="polite">
          <span className="who">{settings.coach.name}</span>
          <span>{pep}</span>
        </div>
      </section>

      <div className="coachctl">
        <span className={`mood ${mood.mood}`}>{mood.text}</span>
      </div>

      {active !== null && (
        <InProgressBanner letter={active.letter} onResume={onResume} />
      )}

      <StatTiles stats={stats} />

      <section className="card next" style={{ marginTop: 14 }}>
        <div className="mut">Up next</div>
        <h3>Workout {upcoming}</h3>
        <PlanList exercises={plan} mainOnly tierTags={false} />
        <StartButton
          className="big"
          letter={upcoming}
          label={
            active === null
              ? `Let’s go — start Workout ${upcoming}`
              : `Start Workout ${upcoming} (replaces current)`
          }
          confirm={active !== null}
          armed={armed}
          onStart={start}
        />
      </section>
    </div>
  )
}
