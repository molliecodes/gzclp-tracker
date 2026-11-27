/**
 * Offers a new version, and knows when not to.
 *
 * The service worker is registered with `registerType: 'prompt'`, so a new
 * build installs and then waits rather than taking over. This decides when to
 * ask — and the answer is never during a workout. Reloading between two sets
 * would be the single most annoying bug this app could have: you'd look down
 * mid-rest and find the timer gone.
 *
 * So the banner is suppressed while `active` is set. The waiting worker stays
 * waiting; the moment the workout is finished or discarded, the prompt
 * appears. Nothing is lost either way, because the in-progress workout lives
 * in IndexedDB and survives the reload regardless — this is about not
 * yanking the screen away mid-set, not about data.
 */

import { useRegisterSW } from 'virtual:pwa-register/react'
import { useStore } from '../../state/store'
import './UpdatePrompt.css'

export function UpdatePrompt() {
  const { active } = useStore()
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  if (!needRefresh || active !== null) return null

  return (
    <div className="updateprompt" role="status">
      <span>A new version is ready.</span>
      <div className="updateprompt-actions">
        <button type="button" className="ghost" onClick={() => setNeedRefresh(false)}>
          Later
        </button>
        <button type="button" className="pri" onClick={() => void updateServiceWorker(true)}>
          Reload
        </button>
      </div>
    </div>
  )
}
