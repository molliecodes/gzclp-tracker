/**
 * Settings — your name, your units, and "start over".
 *
 * **A card inside Program, not a fifth tab** (NOTES §4). The four-tab nav is
 * fixed, and the reference already keeps the things you'd expect in Settings
 * — the rest-timer sound and the coach's appearance — inside the Program
 * screen, so the remaining two settings belong in the same place rather than
 * in a tab that would have to displace Home, Workouts, Progress or Program.
 *
 * `armed` is passed in rather than created here so that "start over" shares
 * one armed-action token with the delete buttons above it: arming either
 * disarms the other, and any other click disarms both (NOTES §6).
 */

import { useStore } from '../../state/store'
import { StorageCard } from '../components/StorageCard'
import { UnitSwitch } from '../components/UnitSwitch'
import type { ArmedAction } from '../components/useArmedAction'

const RESET_TOKEN = 'reset-everything'

export function SettingsCard({ armed }: { armed: ArmedAction }) {
  const { settings, actions } = useStore()
  const resetArmed = armed.isArmed(RESET_TOKEN)

  return (
    <>
      <h2>Settings</h2>
      <section className="card">
        <div className="pfield">
          <label htmlFor="username">Your name</label>
          <input
            id="username"
            maxLength={32}
            placeholder="Your name"
            value={settings.userName}
            onChange={(event) => actions.updateSettings({ userName: event.target.value })}
          />
        </div>

        <div style={{ marginTop: 14 }}>
          <UnitSwitch
            unit={settings.unit}
            onSwitch={(unit, regridProgram) => {
              void actions.switchUnit(unit, regridProgram)
            }}
          />
        </div>
      </section>

      {/* Before "Start over", so the sentence about exporting a backup is
          read before the button that erases everything. */}
      <StorageCard />

      <section className="card">
        <b>Start over</b>
        <p className="mut" style={{ margin: '2px 0 10px' }}>
          Deletes your program, settings and every logged workout from this device, and returns
          to first-run setup. Export your CSVs first if you want to keep them.
        </p>
        <button
          type="button"
          className="danger"
          {...armed.armProps(RESET_TOKEN)}
          onClick={() => {
            if (resetArmed) {
              armed.clear()
              void actions.resetEverything()
            } else {
              armed.arm(RESET_TOKEN)
            }
          }}
        >
          {resetArmed ? 'Sure? Tap to erase everything' : 'Start over…'}
        </button>
      </section>
    </>
  )
}
