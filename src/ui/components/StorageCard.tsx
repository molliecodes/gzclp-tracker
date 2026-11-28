/**
 * Shows how much space the app is using and whether the browser has agreed
 * to protect it from automatic cleanup.
 *
 * Worth surfacing rather than doing silently. There is no server copy of the
 * training history, and `navigator.storage.persist()` can be refused —
 * Safari grants it inconsistently — so a claim of protection the app didn't
 * actually get would be worse than no claim. This reports the real answer
 * from the device, and says plainly what to do when the answer is "no".
 */

import { useEffect, useState } from 'react'
import {
  formatBytes,
  requestPersistentStorage,
  storageReport,
  type StorageReport,
} from '../../data/persistence'

export function StorageCard() {
  const [report, setReport] = useState<StorageReport | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      // Re-request on each visit: some browsers only grant persistence once a
      // site looks established, so an early refusal can become a grant later.
      await requestPersistentStorage()
      const next = await storageReport()
      if (alive) setReport(next)
    })()
    return () => {
      alive = false
    }
  }, [])

  const used = formatBytes(report?.usage ?? null)

  return (
    <>
      <h2>Storage</h2>
      <section className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <b>On this device</b>
          <span className="mut">{used ?? '—'}</span>
        </div>

        {report?.state === 'persisted' && (
          <p className="mut" style={{ margin: '6px 0 0' }}>
            Protected. Your workouts won't be cleared automatically if the phone runs low on
            space — only you can remove them, by deleting the app.
          </p>
        )}

        {report?.state === 'best-effort' && (
          <p className="mut" style={{ margin: '6px 0 0' }}>
            Not protected. This browser may clear saved workouts if the device runs very low
            on space. Export a backup now and then — the button is on the Progress tab.
          </p>
        )}

        {(report === null || report.state === 'unsupported') && (
          <p className="mut" style={{ margin: '6px 0 0' }}>
            This browser won't say whether your workouts are protected from automatic
            cleanup. Export a backup now and then — the button is on the Progress tab.
          </p>
        )}

        <p className="mut" style={{ margin: '8px 0 0' }}>
          Everything stays on this device. Nothing is uploaded anywhere.
        </p>
      </section>
    </>
  )
}
