// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sheet } from './Sheet'

afterEach(cleanup)

describe('Sheet', () => {
  it('renders its children in a labelled dialog portalled to the body', () => {
    const { container } = render(
      <Sheet label="Workout summary" onClose={() => undefined}>
        <p>Inside</p>
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Workout summary' })
    expect(dialog.textContent).toBe('Inside')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    // Portalled: not inside the container React rendered into.
    expect(container.querySelector('.sheet')).toBeNull()
    expect(document.body.querySelector('.sheet')).toBeTruthy()
  })

  it('closes on the scrim and on Escape, but not on a tap inside the panel', () => {
    const onClose = vi.fn()
    render(
      <Sheet label="Sheet" onClose={onClose}>
        <button type="button">Keep me</button>
      </Sheet>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Keep me' }))
    expect(onClose).not.toHaveBeenCalled()

    const scrim = document.body.querySelector('.sheet')
    if (scrim === null) throw new Error('no scrim')
    fireEvent.click(scrim)
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('locks body scroll while open and restores it on unmount', () => {
    document.body.style.overflow = 'visible'
    const { unmount } = render(
      <Sheet label="Sheet" onClose={() => undefined}>
        <p>Inside</p>
      </Sheet>,
    )
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('visible')
  })
})
