/**
 * The Program editor — the reference's `vProgram()` (lines 433–456) ported to
 * React, plus the Settings card that has nowhere else to live (NOTES §4).
 *
 * Sections, in the reference's order: the A–D tab bar, the editable exercise
 * list, "last workout completed", the rest-timer sound, the coach's
 * appearance, Settings, and the progression rules.
 *
 * Three things worth knowing before editing this file:
 *
 * **Edits autosave through the store's actions.** `updateExercise` and
 * friends own the 700 ms debounce and the flush on tab hide (NOTES §2); a
 * second debounce here would double the window in which an edit can be lost.
 * Hence the reference's "Changes save automatically." line and no Save
 * button.
 *
 * **The fields edit the program's own numbers, in the program's own unit.**
 * `useDisplay()` converts storage units to display units one way only; there
 * is no reverse, and inventing one would mean rewriting stored weights on
 * every blur — precisely what blocker B2 forbids. So an input is an edit
 * target on `Program.unit` and is labelled with it, while every *read-only*
 * weight on this screen (the plate hint, the converted read-out) goes through
 * `useDisplay()`. When the two units differ — the user declined the re-grid —
 * the row shows what the stored number reads as in their unit.
 *
 * **One armed action for the whole screen.** Delete needs two taps, and so
 * does "start over" in the Settings card below; a single token means arming
 * either disarms the other, and any other click disarms both (NOTES §6,
 * reference line 505).
 */

import { useState } from 'react'
import type { WorkoutLetter } from '../../types'
import { useStore } from '../../state/store'
import { nextLetter } from '../../engine/schemes'
import { useDisplay } from '../display'
import { Clawd } from '../components/Clawd'
import { ExerciseRow } from '../components/ExerciseRow'
import { BandSwatches, BodySwatches } from '../components/Swatches'
import { RulesTable } from '../components/RulesTable'
import { useArmedAction } from '../components/useArmedAction'
import { playTestSound } from '../components/testTone'
import { SettingsCard } from './Settings'
import { LETTERS } from './defaultTemplate'
import './Program.css'

export function Program() {
  const { program, settings, active, actions } = useStore()
  const display = useDisplay()
  const armed = useArmedAction()
  const [tab, setTab] = useState<WorkoutLetter>('A')

  const letters = program.order.length > 0 ? program.order : LETTERS
  const list = program.workouts[tab]
  const coach = settings.coach
  const sameUnit = program.unit === display.unit

  return (
    <div className="program" {...armed.rootProps}>
      <header className="top">
        <div>
          <div className="mut">Edit exercises, order, weights and stages for each workout</div>
          <h1>Program</h1>
        </div>
      </header>

      {/* Evaluation compares against the weight frozen when the workout
          started (ActiveExercise.prescribedWeight), so an edit made now
          genuinely cannot change today's result — reference line 436. */}
      {active !== null && active.letter === tab ? (
        <div className="banner ink">
          <span>
            Workout {active.letter} is in progress — edits here apply the next time you start
            it.
          </span>
        </div>
      ) : null}

      <div className="seg" role="tablist" aria-label="Workout">
        {letters.map((letter) => (
          <button
            key={letter}
            type="button"
            role="tab"
            aria-selected={letter === tab}
            aria-controls="program-exercises"
            className={letter === tab ? 'on' : ''}
            onClick={() => setTab(letter)}
          >
            {letter}
          </button>
        ))}
      </div>

      <section className="card" aria-label={`Workout ${tab} exercises`}>
        {list.length === 0 ? (
          <p className="mut" style={{ margin: 0 }}>
            No exercises in workout {tab} yet.
          </p>
        ) : null}

        {list.map((exercise, index) => {
          const token = `delete:${tab}:${index}`
          return (
            <ExerciseRow
              // Keyed by id, not index: `moveExercise` swaps positions, and an
              // index key would leave a half-typed draft attached to the row
              // that moved into that slot.
              key={exercise.id}
              exercise={exercise}
              index={index}
              count={list.length}
              unitLabel={program.unit}
              minIncrement={display.minPlate}
              plateHint={
                sameUnit
                  ? display.plates(exercise.name, exercise.weight)
                  : display.weight(exercise.weight)
              }
              armed={armed.isArmed(token)}
              armProps={armed.armProps(token)}
              onPatch={(patch) => actions.updateExercise(tab, index, patch)}
              onMove={(direction) => {
                const target = index + direction
                if (target < 0 || target >= list.length) return
                actions.moveExercise(tab, index, direction)
              }}
              onDeleteTap={() => {
                if (armed.isArmed(token)) {
                  armed.clear()
                  actions.removeExercise(tab, index)
                } else {
                  armed.arm(token)
                }
              }}
            />
          )
        })}

        <button
          type="button"
          className="ghost"
          style={{ marginTop: 6 }}
          onClick={() => actions.addExercise(tab)}
        >
          + Add exercise
        </button>
      </section>

      <section className="card">
        <div className="pfield">
          <label htmlFor="lastsel">Last workout completed (sets what’s next)</label>
          <select
            id="lastsel"
            value={program.last ?? '-'}
            onChange={(event) => {
              // `find` instead of a cast: the option values come from
              // `program.order`, so anything else is not a workout letter.
              const letter = letters.find((candidate) => candidate === event.target.value)
              if (letter !== undefined) actions.setLastCompleted(letter)
            }}
          >
            {program.last === null || program.last === '-' ? (
              <option value="-">— nothing yet</option>
            ) : null}
            {letters.map((letter) => (
              <option key={letter} value={letter}>
                {letter}
              </option>
            ))}
          </select>
        </div>
        <p className="mut" style={{ margin: '8px 0 0' }}>
          Next up: Workout {nextLetter(program)}
        </p>
      </section>

      <p className="mut" style={{ textAlign: 'center' }}>
        Changes save automatically.
      </p>

      <h2>Rest timer</h2>
      <section className="card">
        <div className="srow-between">
          <div>
            <b>Sound</b>
            <div className="mut">Soft ticks at 3-2-1, then a chime</div>
          </div>
          <button
            type="button"
            className={settings.soundEnabled ? 'pri' : ''}
            aria-pressed={settings.soundEnabled}
            onClick={() => actions.updateSettings({ soundEnabled: !settings.soundEnabled })}
          >
            {settings.soundEnabled ? 'On' : 'Off'}
          </button>
        </div>
        <button
          type="button"
          className="ghost"
          style={{ marginTop: 8, padding: 0 }}
          onClick={() => playTestSound()}
        >
          ▶ Test sound
        </button>
        <p className="mut" style={{ margin: '6px 0 0' }}>
          On iPhone, the sound only plays when the ringer switch is on and the screen is awake
          with this app open.
        </p>
      </section>

      <h2>Your coach</h2>
      <section className="card">
        <div className="bprev">
          {/* Static art in the preview: the tap-to-celebrate burst belongs on
              Home, not next to a name field. */}
          <Clawd mood="happy" look={coach} interactive={false} />
          <div className="pfield">
            <label htmlFor="coachname">Name</label>
            <input
              id="coachname"
              maxLength={24}
              placeholder="Coach Buddy"
              value={coach.name}
              onChange={(event) =>
                actions.updateSettings({ coach: { ...coach, name: event.target.value } })
              }
              onBlur={(event) => {
                // Clamp on commit, like every other field here: an empty box
                // is fine while typing, but the coach needs a name.
                if (event.target.value.trim() === '') {
                  actions.updateSettings({ coach: { ...coach, name: 'Coach Buddy' } })
                }
              }}
            />
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <BodySwatches
            value={coach.body}
            onPick={(body) => actions.updateSettings({ coach: { ...coach, body } })}
          />
        </div>
        <BandSwatches
          value={coach.band}
          onPick={(band) => actions.updateSettings({ coach: { ...coach, band } })}
        />

        <p className="mut" style={{ margin: 0 }}>
          Moods: party after you log a workout or hit a new best, sleepy after 4+ days off,
          fired up when your next T1 is a PR attempt. Tap them on Home to celebrate.
        </p>
      </section>

      <SettingsCard armed={armed} />

      <h2>How progression works</h2>
      <RulesTable />
    </div>
  )
}
