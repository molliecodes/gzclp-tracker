/**
 * First run: name → units → either the default template with your own
 * starting weights, or a CSV import.
 *
 * Entirely new work — the reference has no setup at all, it ships a `SEED`
 * constant (NOTES §2.2). **That constant's weights are one real person's
 * working weights, and this screen is the reason they can stay out of the
 * repo**: the template contributes structure (which lifts, which tier, how
 * long to rest) and the user contributes every number. So:
 *
 * - no starting-weight input here has a `value` or a `defaultValue`;
 * - their placeholders are words, not example numbers;
 * - `TemplateExercise` has no weight field for one to hide in.
 *
 * There's a test that walks every starting-weight input and asserts it is
 * empty, so adding a "typical" default later fails the suite rather than
 * quietly shipping someone's training log.
 *
 * `useDisplay()` is deliberately not called here: there is no program yet, so
 * there may be no `DisplayProvider` above this screen, and there is nothing
 * to convert anyway — the weights the user types *define* the program's unit.
 */

import { useState } from 'react'
import type { Unit, WorkoutLetter } from '../../types'
import type { ImportSummary, SetupLiftWeight } from '../../state/contract'
import { useStore } from '../../state/store'
import { stageLabel } from '../../engine/schemes'
import { DEFAULT_TEMPLATE, LETTERS, templateExerciseId } from './defaultTemplate'
import './Setup.css'

type Step = 'name' | 'unit' | 'choice' | 'template' | 'import'

const UNIT_NAME: Record<Unit, string> = { lb: 'pounds (lb)', kg: 'kilos (kg)' }
const UNITS: readonly Unit[] = ['lb', 'kg']

interface Slot {
  letter: WorkoutLetter
  index: number
  name: string
  tier: 1 | 2
  stage: 0 | 1 | 2
}

/**
 * The id Setup reports for the nth exercise of a workout.
 *
 * `SetupLiftWeight` wants an `exerciseId`, but `ProgramTemplate` carries no
 * ids, so the only thing Setup can report is the position.
 * `buildProgramFromTemplate` looks weights up by `(letter, exerciseId)` and
 * silently starts a lift at 0 when the key misses, so this *must* be the same
 * function the program builder uses — hence importing it rather than
 * rebuilding `${letter}${index + 1}` here. (That shared key is the one join
 * `contract.ts` doesn't mention; see the report.)
 */
const slotId = templateExerciseId

/** Every T1 and T2 slot in the template, in A–D order. */
function weightSlots(): Slot[] {
  const slots: Slot[] = []
  for (const letter of LETTERS) {
    DEFAULT_TEMPLATE[letter].forEach((exercise, index) => {
      if (exercise.tier === 1 || exercise.tier === 2) {
        slots.push({
          letter,
          index,
          name: exercise.name,
          tier: exercise.tier,
          stage: exercise.stage,
        })
      }
    })
  }
  return slots
}

function readWeight(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function SummaryLine({ what, summary }: { what: string; summary: ImportSummary }) {
  if (summary.error !== undefined) {
    return (
      <p className="warnline">
        {what}: couldn’t read that file — {summary.error}
      </p>
    )
  }
  return (
    <p className="mut">
      {what}: imported {summary.imported}
      {summary.skipped > 0 ? `, skipped ${summary.skipped}` : ''}
      {summary.imported === 0 ? ' — nothing in that file could be used' : ''}
    </p>
  )
}

export function Setup() {
  const { actions } = useStore()
  const [step, setStep] = useState<Step>('name')
  const [userName, setUserName] = useState('')
  const [unit, setUnit] = useState<Unit>('lb')
  const [weights, setWeights] = useState<Record<string, string>>({})
  const [workoutsCsv, setWorkoutsCsv] = useState<string | null>(null)
  const [programCsv, setProgramCsv] = useState<string | null>(null)
  const [workoutsSummary, setWorkoutsSummary] = useState<ImportSummary | null>(null)
  const [programSummary, setProgramSummary] = useState<ImportSummary | null>(null)
  const [busy, setBusy] = useState(false)

  const slots = weightSlots()
  const named = userName.trim() !== ''

  const entered: SetupLiftWeight[] = []
  for (const slot of slots) {
    const weight = readWeight(weights[slotId(slot.letter, slot.index)])
    if (weight !== null) {
      entered.push({ letter: slot.letter, exerciseId: slotId(slot.letter, slot.index), weight })
    }
  }
  const allEntered = entered.length === slots.length && slots.length > 0

  const importedSomething =
    (workoutsSummary !== null && workoutsSummary.imported > 0) ||
    (programSummary !== null && programSummary.imported > 0)
  const triedImporting = workoutsSummary !== null || programSummary !== null

  async function pickFile(file: File, which: 'workouts' | 'program'): Promise<void> {
    setBusy(true)
    if (which === 'program') {
      // `importProgramCsv` saves a program and flips the store's status to
      // 'ready' as soon as it parses one (state/appStore.ts), so a shell that
      // picks its screen from `status` can unmount this one before "Start
      // lifting" is pressed and `completeSetup` is reached. Writing the two
      // answers already given means that path can't cost the user their name
      // and unit — it does *not* save them the summary or the second file,
      // which is a flow hazard for the shell to resolve, not this screen.
      // `importWorkoutsCsv` only upserts sessions, so it needs none of this.
      actions.updateSettings({ userName: userName.trim(), unit })
    }
    try {
      const text = await file.text()
      // The summary can only come from the import actions — `completeSetup`
      // returns void — and import is an idempotent upsert on deterministic
      // ids (NOTES §7, B1), so applying the same CSV again at the end of
      // setup costs nothing.
      if (which === 'workouts') {
        setWorkoutsCsv(text)
        setWorkoutsSummary(await actions.importWorkoutsCsv(text))
      } else {
        setProgramCsv(text)
        setProgramSummary(await actions.importProgramCsv(text))
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error'
      const summary: ImportSummary = { imported: 0, skipped: 0, error: message }
      if (which === 'workouts') setWorkoutsSummary(summary)
      else setProgramSummary(summary)
    } finally {
      setBusy(false)
    }
  }

  async function finish(
    choice:
      | { kind: 'template'; weights: SetupLiftWeight[] }
      | { kind: 'import'; workoutsCsv?: string; programCsv?: string },
  ): Promise<void> {
    setBusy(true)
    try {
      await actions.completeSetup({ userName: userName.trim(), unit, choice })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="setup">
      <header className="top">
        <div>
          <div className="mut">First run</div>
          <h1>{step === 'name' ? 'Hello!' : 'Set up your program'}</h1>
        </div>
      </header>

      {step === 'name' ? (
        <section className="card">
          <div className="pfield">
            <label htmlFor="setup-name">What should we call you?</label>
            <input
              id="setup-name"
              autoComplete="given-name"
              maxLength={32}
              placeholder="Your name"
              value={userName}
              onChange={(event) => setUserName(event.target.value)}
            />
          </div>
          <p className="mut">Used for the greeting on Home. It stays on this device.</p>
          <button
            type="button"
            className="big pri"
            disabled={!named}
            onClick={() => setStep('unit')}
          >
            Next
          </button>
        </section>
      ) : null}

      {step === 'unit' ? (
        <section className="card">
          <label>Which units do you lift in?</label>
          <div className="choices">
            {UNITS.map((option) => (
              <button
                key={option}
                type="button"
                className={option === unit ? 'big pri' : 'big'}
                aria-pressed={option === unit}
                onClick={() => setUnit(option)}
              >
                {UNIT_NAME[option]}
              </button>
            ))}
          </div>
          <p className="mut">
            You can change this later. Switching units never rewrites what you’ve already
            logged.
          </p>
          <div className="row2">
            <button type="button" onClick={() => setStep('name')}>
              Back
            </button>
            <button type="button" className="pri" onClick={() => setStep('choice')}>
              Next
            </button>
          </div>
        </section>
      ) : null}

      {step === 'choice' ? (
        <>
          <section className="card">
            <b>Start from the GZCLP template</b>
            <p className="mut">
              Four workouts, A–D, with a T1 and a T2 lift each. You enter your starting weights
              and add your own T3 accessories afterwards.
            </p>
            <button type="button" className="big pri" onClick={() => setStep('template')}>
              Use the template
            </button>
          </section>
          <section className="card">
            <b>Import from CSV</b>
            <p className="mut">
              Bring in a Hevy workout export, a program export from this app, or both. Either
              one on its own is fine.
            </p>
            <button type="button" className="big" onClick={() => setStep('import')}>
              Import CSVs
            </button>
          </section>
          <button type="button" className="ghost" onClick={() => setStep('unit')}>
            Back
          </button>
        </>
      ) : null}

      {step === 'template' ? (
        <>
          <section className="card">
            <b>Your starting weights</b>
            <p className="mut" style={{ margin: '2px 0 0' }}>
              The weight you’ll put on the bar for your <em>first</em> session of each lift, in{' '}
              {unit}. Start lighter than your best — GZCLP adds weight every session you hit.
              The same lift can appear as both a T1 and a T2; give each its own weight.
            </p>
          </section>

          {LETTERS.map((letter) => {
            const forLetter = slots.filter((slot) => slot.letter === letter)
            if (forLetter.length === 0) return null
            return (
              <section className="card" key={letter} aria-label={`Workout ${letter}`}>
                <b>Workout {letter}</b>
                {forLetter.map((slot) => {
                  const id = slotId(slot.letter, slot.index)
                  return (
                    <div className="wrow" key={id}>
                      <div>
                        <span className={`tag t${slot.tier}`}>T{slot.tier}</span>{' '}
                        <span className="wname">{slot.name}</span>
                        <div className="mut">{stageLabel(slot.tier, slot.stage)}</div>
                      </div>
                      <div className="pfield">
                        <label htmlFor={`w-${id}`}>Start {unit}</label>
                        {/* No `value`, no `defaultValue`, no number in the
                            placeholder. See the file comment. */}
                        <input
                          id={`w-${id}`}
                          className="n"
                          type="text"
                          inputMode="decimal"
                          placeholder="—"
                          aria-label={`Starting weight for ${slot.name} as T${slot.tier} in workout ${letter}`}
                          data-starting-weight="true"
                          value={weights[id] ?? ''}
                          onChange={(event) =>
                            setWeights((previous) => ({ ...previous, [id]: event.target.value }))
                          }
                        />
                      </div>
                    </div>
                  )
                })}
              </section>
            )
          })}

          <div className="row2">
            <button type="button" onClick={() => setStep('choice')}>
              Back
            </button>
            <button
              type="button"
              className="pri"
              disabled={!allEntered || busy}
              onClick={() => void finish({ kind: 'template', weights: entered })}
            >
              {allEntered
                ? 'Start lifting'
                : `${entered.length} of ${slots.length} weights entered`}
            </button>
          </div>
        </>
      ) : null}

      {step === 'import' ? (
        <>
          <section className="card">
            <div className="pfield">
              <label htmlFor="imp-workouts">Hevy workout export (history)</label>
              <input
                id="imp-workouts"
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file !== undefined) void pickFile(file, 'workouts')
                }}
              />
            </div>
            {workoutsSummary !== null ? (
              <SummaryLine what="History" summary={workoutsSummary} />
            ) : null}

            <div className="pfield" style={{ marginTop: 14 }}>
              <label htmlFor="imp-program">Program export (A–D and next weights)</label>
              <input
                id="imp-program"
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file !== undefined) void pickFile(file, 'program')
                }}
              />
            </div>
            {programSummary !== null ? (
              <SummaryLine what="Program" summary={programSummary} />
            ) : null}

            <p className="mut">
              Warm-ups, drop sets and duration-only rows are skipped. Re-importing the same
              history file later updates those workouts instead of duplicating them — but a
              program file <em>replaces</em> all four workouts rather than merging into them.
            </p>
          </section>

          {triedImporting && !importedSomething ? (
            <section className="card">
              <b>Nothing came through</b>
              <p className="mut">
                That’s fine — you can still start from the template and import again later from
                Settings.
              </p>
              <button type="button" className="big" onClick={() => setStep('template')}>
                Use the template instead
              </button>
            </section>
          ) : null}

          <div className="row2">
            <button type="button" onClick={() => setStep('choice')}>
              Back
            </button>
            <button
              type="button"
              className="pri"
              disabled={busy || !importedSomething}
              onClick={() =>
                void finish({
                  kind: 'import',
                  ...(workoutsCsv === null ? {} : { workoutsCsv }),
                  ...(programCsv === null ? {} : { programCsv }),
                })
              }
            >
              Start lifting
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}
