/**
 * One "armed action" token for a whole screen, and the capture handler that
 * clears it.
 *
 * The reference has a single module-level `armDel` string (not a boolean per
 * button) and clears it on *any* click that isn't one of the arming buttons
 * (line 505):
 *
 *   if(act!=="discard"&&act!=="pdel"&&armDel){armDel=null}
 *
 * NOTES §6 asks for that shape to be preserved rather than re-invented as a
 * `Record<string, boolean>`, because the whole point is that only one thing
 * can be armed at a time: arming row 2's delete must disarm row 1's, and
 * tapping anything else at all must disarm both.
 *
 * Usage — spread `rootProps` onto the screen's outermost element, and give
 * every arming button `{...armProps(token)}`:
 *
 *   const armed = useArmedAction()
 *   <div {...armed.rootProps}>
 *     <button
 *       {...armed.armProps(token)}
 *       onClick={() => (armed.isArmed(token) ? doIt() : armed.arm(token))}
 *     >
 *
 * The capture handler runs before the button's own `onClick`, so a click on a
 * non-arming control clears first and nothing re-arms; a click on an arming
 * control is skipped by the handler and the button decides for itself.
 */

import { useCallback, useState, type MouseEvent } from 'react'

export interface ArmedAction {
  /** The armed token, or null. Tokens are opaque strings. */
  armed: string | null
  isArmed(token: string): boolean
  arm(token: string): void
  clear(): void
  rootProps: { onClickCapture(event: MouseEvent): void }
  /** Marks a button as participating in arming, so the root doesn't clear it. */
  armProps(token: string): { 'data-arm': string }
}

export function useArmedAction(): ArmedAction {
  const [armed, setArmed] = useState<string | null>(null)

  const clear = useCallback(() => setArmed(null), [])
  const arm = useCallback((token: string) => setArmed(token), [])
  const isArmed = useCallback((token: string) => armed === token, [armed])

  const onClickCapture = useCallback((event: MouseEvent) => {
    const target = event.target
    // Clicks inside an arming button are that button's business. Everything
    // else disarms, including clicks on inert background.
    if (target instanceof Element && target.closest('[data-arm]') !== null) return
    setArmed(null)
  }, [])

  return {
    armed,
    isArmed,
    arm,
    clear,
    rootProps: { onClickCapture },
    armProps: (token) => ({ 'data-arm': token }),
  }
}
