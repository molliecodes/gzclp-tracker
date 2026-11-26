/**
 * The `.top` header every full-page screen opens with: a small muted line, a
 * big Fredoka title, and an optional right-hand slot.
 *
 * Reference: the `<header class="top">` repeated in `vHome` (374),
 * `vWorkouts` (384), `vProgress` (412) and `vProgram` (435), plus the `.top`
 * CSS (line 27).
 *
 * The reference's right-hand slot held the Firestore `#sync` pill, which NOTES
 * §2 drops along with the rest of the sync machinery — the slot stays because
 * the layout reserves space for it and a later status line may want it.
 */

import type { ReactNode } from 'react'
import './ScreenHeader.css'

export function ScreenHeader({
  eyebrow,
  title,
  aside,
}: {
  eyebrow: ReactNode
  title: ReactNode
  aside?: ReactNode
}) {
  return (
    <header className="top">
      <div>
        <div className="mut">{eyebrow}</div>
        <h1>{title}</h1>
      </div>
      {aside}
    </header>
  )
}
