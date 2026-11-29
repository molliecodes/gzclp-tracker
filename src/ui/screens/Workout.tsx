import { useEffect, useRef, useState } from 'react'
import type { EvaluateResult } from '../../types'
import type { SaveOutcome } from '../../state/contract'
import { stageLabel } from '../../engine/schemes'
import { formatNumber } from '../../engine/units'
import { useStore } from '../../state/store'
import { useDisplay } from '../display'
import { armAudio, resumeAudio } from '../audio'
import { ElapsedClock } from '../components/ElapsedClock'
import { FinishSheet } from '../components/FinishSheet'
import { RestTimer } from '../components/RestTimer'
import { SetRow } from '../components/SetRow'
import './Workout.css'

/**
 * Workout mode: the screen you hold in one hand between sets.
 * Reference: `vWorkout` (389–400) plus the `chk`/`add`/`rm`/`finish`/`discard`
 * handlers (516–525).
 *
 * The render/tick split from NOTES §6 is the whole design of this file. This
 * component re-renders **only on user action** — checking a set, editing a
 * field, adding a set, opening the sheet. The two things that move on their
 * own, the elapsed clock and the rest countdown, are isolated leaves with
 * private intervals (`ElapsedClock`, `RestTimer`) and nothing in this tree
 * subscribes to them. That is what keeps a 250ms tick from re-rendering the
 * set rows, where it would drop keystrokes and steal focus on iOS.
 */

/** `navigator.wakeLock` isn't in every TS DOM lib yet, and is absent on iOS. */
interface WakeLockSentinelLike {
  release(): Promise<void>
}
interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>
}

function wakeLockApi(): WakeLockLike | null {
  if (typeof navigator === 'undefined') return null
  const nav = navigator as unknown as { wakeLock?: WakeLockLike }
  return nav.wakeLock ?? null
}

/**
 * Hold the screen awake for as long as a workout is in progress, and — the
 * part that is easy to miss — **re-request it on every return to visible**
 * (reference line 278). The browser drops the lock when the app is
 * backgrounded and does not hand it back, so without the re-request the screen
 * starts sleeping between sets the moment you check your phone for anything
 * else. The same handler resumes the AudioContext, which iOS also suspends.
 */
function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    const api = wakeLockApi()
    let sentinel: WakeLockSentinelLike | null = null
    let cancelled = false

    const request = async () => {
      if (api === null) return
      try {
        const next = await api.request('screen')
        if (cancelled) {
          void next.release().catch(() => undefined)
          return
        }
        sentinel = next
      } catch {
        /* denied, or no user activation — nothing to do but lift without it */
      }
    }

    void request()

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return
      resumeAudio()
      // Drop the stale handle before asking again, as the reference does
      // (`wl=null;wake()`). Backgrounding has almost certainly released it
      // already, but release it explicitly rather than just dropping the
      // reference: on a visibility event that wasn't a real background, the
      // old lock would otherwise be held forever with nothing able to free it.
      const stale = sentinel
      sentinel = null
      if (stale !== null) void stale.release().catch(() => undefined)
      void request()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibilityChange)
      const held = sentinel
      sentinel = null
      if (held !== null) void held.release().catch(() => undefined)
    }
  }, [enabled])
}

export interface WorkoutProps {
  /** Leave workout mode without discarding — the workout stays in progress. */
  onBack: () => void
  /** Fired after the session is written, with the new bests for the toast. */
  onSaved: (outcome: SaveOutcome) => void
}

export function Workout({ onBack, onSaved }: WorkoutProps) {
  const { active, settings, actions } = useStore()
  const d = useDisplay()

  /**
   * The two-tap confirm. NOTES §6 asks for one "armed action" token rather
   * than a boolean per button, because any other tap clears it (reference line
   * 505). Discard is the only armable action on this screen, but the shape
   * matches so the home screen's start-over-a-running-workout confirm can
   * share it later.
   */
  const [armed, setArmed] = useState<'discard' | null>(null)
  /**
   * Which exercise's "Couldn't lift it" panel is open. Transient UI only — the
   * switch it makes lives in the persisted active workout; the open panel
   * doesn't need to survive a reload.
   */
  const [cantLiftFor, setCantLiftFor] = useState<number | null>(null)
  const [results, setResults] = useState<EvaluateResult[] | null>(null)
  const saving = useRef(false)

  useWakeLock(active !== null)

  if (active === null) return null

  /** Every action disarms the pending confirm first (reference line 505). */
  const act = (fn: () => void) => {
    setArmed(null)
    fn()
  }

  /**
   * Nothing checked off means there is nothing to finish. The reference saves
   * anyway (`finishSave`, 256–267, has no guard), which writes an empty
   * session into your history and advances the A→B→C→D rotation as though you
   * had trained — so an accidentally-started workout silently costs you your
   * place in the cycle. Discard is what that case wants.
   */
  const anyLogged = active.exercises.some((exercise) => exercise.sets.some((set) => set.done))

  const openFinish = () => act(() => setResults(actions.previewFinish()))

  /**
   * The summary stays up until the write resolves, so a failed save leaves the
   * sheet (and the whole workout) exactly where it was instead of silently
   * dropping a session. The ref guard stops an impatient double-tap turning
   * into two writes.
   */
  const save = (overrides: Record<string, number>) => {
    if (saving.current) return
    saving.current = true
    void actions.saveWorkout(overrides).then(
      (outcome) => {
        saving.current = false
        setResults(null)
        onSaved(outcome)
      },
      () => {
        saving.current = false
      },
    )
  }

  const discard = () => {
    if (armed === 'discard') {
      setArmed(null)
      actions.discardWorkout()
      onBack()
    } else {
      setArmed('discard')
    }
  }

  // A fragment, not its own column: the shell wraps screens in the single
  // `.app` column from tokens.css, exactly as the reference renders each view
  // into `#app`. `.wtop` bleeds to the screen edges with negative margins that
  // assume that 14px of padding, and nesting a second `.app` would double it.
  return (
    <>
      <header className="wtop">
        <button type="button" className="ghost" onClick={() => act(onBack)}>
          ‹ Back
        </button>
        <div className="ttl">
          <b>Workout {active.letter}</b>
          <ElapsedClock startedAt={active.startedAt} className="mut num" />
        </div>
        <button type="button" className="pri" onClick={openFinish} disabled={!anyLogged}>
          Finish
        </button>
      </header>

      {active.exercises.map((x, ei) => {
        const plates = d.plates(x.name, x.prescribedWeight)
        const hasAmrap = x.sets.some((s) => s.isAmrap)
        // Bare numbers in the panel, as in "Reset · 5×3+ at 160": the unit is
        // already in the card header right above it.
        const num = (w: number) => formatNumber(d.convert(w))
        const canSwitch = x.tier !== 3 && x.switched === undefined
        const panelOpen = canSwitch && cantLiftFor === ei
        const options = panelOpen ? actions.liftOptions(ei) : []
        return (
          <section className="card" key={`${x.id}:${ei}`}>
            <div className="exh">
              <span className={`tag t${x.tier}`}>T{x.tier}</span>
              <div>
                <b>{x.name}</b>
                <div className="mut">
                  {stageLabel(x.tier, x.stage)} at {d.weight(x.prescribedWeight)}
                  {plates === '' ? '' : ` · ${plates}`}
                  {/* T3 progresses off the last set only, so say so where the
                      decision is actually made (reference line 394). */}
                  {x.tier === 3 ? ' · up when last set hits 25' : ''}
                </div>
              </div>
            </div>

            {x.switched !== undefined && (
              <div className="switched" role="status">
                <span>
                  {x.switched.kind === 'reset' ? 'Reset to' : 'Moved to'}{' '}
                  {stageLabel(x.tier, x.stage)} at {d.weight(x.prescribedWeight)} (couldn&rsquo;t
                  lift {num(x.switched.from.prescribedWeight)})
                </span>
                <button
                  type="button"
                  className="ghost"
                  aria-label={`Undo switch for ${x.name}`}
                  onClick={() => act(() => actions.undoSwitch(ei))}
                >
                  Undo
                </button>
              </div>
            )}

            <div className="srow hd">
              <span>Set</span>
              <span>Previous</span>
              <span>{d.label}</span>
              <span>Reps</span>
              <span />
            </div>

            {x.sets.map((s, si) => (
              <SetRow
                key={s.id}
                set={s}
                index={si}
                previous={x.previous === null ? undefined : x.previous[si]}
                onToggle={() =>
                  act(() => {
                    // Unlocking audio needs a real user gesture, and this is
                    // the tap that happens first and most often (ref. 516).
                    armAudio()
                    actions.toggleSet(ei, si)
                  })
                }
                onEdit={(field, value) => actions.editSet(ei, si, field, value)}
              />
            ))}

            {hasAmrap && (
              <div className="note">
                Orange set number = AMRAP: as many reps as you can, log the real count.
              </div>
            )}

            <div className="exf">
              <button type="button" className="ghost" onClick={() => act(() => actions.addSet(ei))}>
                + Add set
              </button>
              {x.sets.length > 1 && (
                <button
                  type="button"
                  className="ghost quiet"
                  onClick={() => act(() => actions.removeSet(ei))}
                >
                  − Remove set
                </button>
              )}
              {canSwitch && !panelOpen && (
                <button
                  type="button"
                  className="ghost danger cantlift-btn"
                  aria-label={`Couldn't lift ${x.name}`}
                  onClick={() => act(() => setCantLiftFor(ei))}
                >
                  ✕ Couldn&rsquo;t lift it
                </button>
              )}
            </div>

            {panelOpen && (
              <div className="cantlift" role="group" aria-label={`Switch today's sets for ${x.name}`}>
                <p>
                  Couldn&rsquo;t lift {num(x.prescribedWeight)}? Switch today&rsquo;s sets to:
                </p>
                <div className="opts">
                  {options.map((o) => (
                    <button
                      key={o.kind}
                      type="button"
                      onClick={() =>
                        act(() => {
                          setCantLiftFor(null)
                          actions.switchExercise(ei, o.kind)
                        })
                      }
                    >
                      {o.kind === 'reset' ? 'Reset' : 'Next stage'} · {stageLabel(x.tier, o.stage)} at{' '}
                      {num(o.weight)}
                    </button>
                  ))}
                  <button type="button" onClick={() => act(() => setCantLiftFor(null))}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        )
      })}

      <div className="wfinish">
        <button type="button" className="pri big" onClick={openFinish} disabled={!anyLogged}>
          Finish workout
        </button>
        {!anyLogged && (
          <p className="mut" style={{ margin: '8px 0 0', textAlign: 'center' }}>
            Nothing logged yet. Check off a set, or discard this workout — finishing an empty
            one would still move you on to the next workout.
          </p>
        )}
      </div>
      <div className="wdiscard">
        <button type="button" className="danger ghost" onClick={discard}>
          {armed === 'discard' ? 'Tap again to discard' : 'Discard workout'}
        </button>
      </div>

      {active.rest !== null && (
        <RestTimer
          rest={active.rest}
          soundEnabled={settings.soundEnabled}
          onAdjust={(delta) => actions.adjustRest(delta)}
          onSkip={() => actions.skipRest()}
          onToggleSound={() => actions.updateSettings({ soundEnabled: !settings.soundEnabled })}
        />
      )}

      {results !== null && (
        <FinishSheet
          letter={active.letter}
          startedAt={active.startedAt}
          results={results}
          onBack={() => setResults(null)}
          onSave={save}
        />
      )}
    </>
  )
}
