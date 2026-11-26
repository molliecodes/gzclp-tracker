/**
 * Export and import, on the Progress screen. Reference: the Backup card (417)
 * and `exportCSV` (493–499).
 *
 * `claude.use("downloads")` is replaced by a Blob + `<a download>` per NOTES
 * §2, keeping the reference's clipboard fallback for the environments where a
 * download can't start (and for jsdom, which implements neither).
 *
 * The importer is new work (NOTES §2/§7): the reference only ever wrote CSV.
 * Both files are header-driven and idempotent in the store, so re-importing
 * the same export upserts rather than duplicating history (NOTES B1) — which
 * is why offering an import button here is safe.
 */

import { useRef, useState } from 'react'
import type { ImportSummary } from '../../state/contract'
import { isoLocal } from '../../engine/format'
import './BackupCard.css'

type Kind = 'workouts' | 'program'

export interface BackupCardProps {
  exportWorkoutsCsv: () => string
  exportProgramCsv: () => string
  importWorkoutsCsv: (text: string) => Promise<ImportSummary>
  importProgramCsv: (text: string) => Promise<ImportSummary>
}

function filenameFor(kind: Kind): string {
  return `gzclp-${kind}-${isoLocal(Date.now()).slice(0, 10)}.csv`
}

/**
 * Starts a file download, or reports that it couldn't. Deliberately total —
 * every branch returns, so a caller never has to care which mechanism the
 * browser actually supports.
 */
function startDownload(filename: string, text: string): boolean {
  try {
    if (typeof URL.createObjectURL !== 'function') return false
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    // Revoked late: Safari has been known to cancel a download whose blob URL
    // is revoked in the same task as the click.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch {
    return false
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard === undefined) return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function summaryText(kind: Kind, summary: ImportSummary): string {
  if (summary.error !== undefined) return `Couldn't read that file — ${summary.error}`
  const what = kind === 'workouts' ? 'sessions' : 'exercises'
  const skipped = summary.skipped > 0 ? `, skipped ${summary.skipped} rows` : ''
  return `Imported ${summary.imported} ${what}${skipped}.`
}

export function BackupCard({
  exportWorkoutsCsv,
  exportProgramCsv,
  importWorkoutsCsv,
  importProgramCsv,
}: BackupCardProps) {
  const [status, setStatus] = useState('')
  const busy = useRef(false)

  const doExport = async (kind: Kind) => {
    // The export action runs first and unconditionally: whether a download can
    // start is a property of the browser, not of the data.
    const text = kind === 'program' ? exportProgramCsv() : exportWorkoutsCsv()
    const filename = filenameFor(kind)
    if (startDownload(filename, text)) {
      setStatus(`Saved ${filename}`)
      return
    }
    setStatus(
      (await copyToClipboard(text))
        ? "Couldn't save a file here — CSV copied instead"
        : "Export isn't available in this view",
    )
  }

  const doImport = async (kind: Kind, file: File) => {
    if (busy.current) return
    busy.current = true
    setStatus(`Reading ${file.name}…`)
    try {
      const text = await file.text()
      const summary = await (kind === 'program'
        ? importProgramCsv(text)
        : importWorkoutsCsv(text))
      setStatus(summaryText(kind, summary))
    } catch {
      setStatus("Couldn't read that file")
    } finally {
      busy.current = false
    }
  }

  return (
    <section className="card">
      <p className="mut" style={{ marginTop: 0 }}>
        Download everything as CSV. Workouts use the same columns as a Hevy
        export, so the same file imports back.
      </p>
      <div className="backup-actions">
        <button type="button" className="pri" onClick={() => void doExport('workouts')}>
          Export workouts (CSV)
        </button>
        <button type="button" onClick={() => void doExport('program')}>
          Export program (CSV)
        </button>
      </div>

      <div className="backup-imports">
        {(
          [
            ['workouts', 'Import workouts CSV'],
            ['program', 'Import program CSV'],
          ] as const
        ).map(([kind, text]) => (
          <div key={kind}>
            <label htmlFor={`import-${kind}`}>{text}</label>
            <input
              id={`import-${kind}`}
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => {
                const file = event.target.files?.[0]
                // Cleared so picking the same file twice fires `change` again.
                event.target.value = ''
                if (file !== undefined) void doImport(kind, file)
              }}
            />
          </div>
        ))}
      </div>

      <p className="mut" role="status" aria-live="polite" style={{ margin: '10px 0 0' }}>
        {status}
      </p>
    </section>
  )
}
