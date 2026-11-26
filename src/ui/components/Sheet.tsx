import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './Sheet.css'

/**
 * A bottom sheet: scrim, panel, dialog semantics.
 * Reference: `renderSheet` (468–473) and the `.sheet` CSS (129–130).
 *
 * Portalled to `document.body` like the reference's detached `#sheet` element,
 * so the sticky workout header and the fixed rest timer can't trap it inside a
 * stacking context. Tapping the scrim or pressing Escape closes it; taps
 * inside the panel do not.
 */

export interface SheetProps {
  /** Accessible name for the dialog. */
  label: string
  onClose: () => void
  children: ReactNode
}

export function Sheet({ label, onClose, children }: SheetProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    // The page behind must not scroll under the sheet — on iOS that reads as
    // the sheet sliding around while you drag it.
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [onClose])

  const node = (
    <div
      className="sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="pan" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  )

  if (typeof document === 'undefined') return node
  return createPortal(node, document.body)
}
