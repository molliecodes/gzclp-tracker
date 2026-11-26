/**
 * The transient pill above the nav. Ported from the reference's `toast()`
 * (line 474) and `.toast` CSS (156–157), which shows a message for ~2.4s.
 *
 * `useToast()` is the imperative handle the save flow wants ("New best: …"),
 * exposed via context so any screen can fire one without threading a callback.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import './Toast.css'

const VISIBLE_MS = 2400

type ShowToast = (message: string) => void

const ToastContext = createContext<ShowToast | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )

  const show = useCallback<ShowToast>((next) => {
    setMessage(next)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(null), VISIBLE_MS)
  }, [])

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* Always mounted so assistive tech announces a change rather than the
          arrival of a new region. */}
      <div className={`toast${message === null ? '' : ' on'}`} role="status" aria-live="polite">
        {message}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ShowToast {
  const show = useContext(ToastContext)
  if (show === null) {
    throw new Error('useToast must be called inside a <ToastProvider>')
  }
  return show
}
