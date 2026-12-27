import React, { useLayoutEffect, useRef } from 'react'
import { X, Heart } from 'lucide-react'
import type { Scene } from '../../../packages/contracts/index.ts'
import { viewBox } from '../../../packages/render/index.ts'

export const number = (n: number) => String(n).padStart(2, '0')
export function Mark({ scene }: { scene: Scene }) {
  return (
    <svg
      className="mark"
      aria-label={scene.source}
      role="img"
      viewBox={viewBox(scene)}
      fill="currentColor"
    >
      {scene.glyphs.map(
        (g, i) =>
          g.path && <path key={i} transform={'translate(' + g.x + ' ' + g.y + ')'} d={g.path} />,
      )}
    </svg>
  )
}
export function Fav({ active, toggle, label }: { active: boolean; toggle: () => void; label: string }) {
  const action = (active ? 'Remove favourite ' : 'Favourite ') + label
  return (
    <button
      type="button"
      className={'icon fav ' + (active ? 'active' : '')}
      aria-label={action}
      aria-pressed={active}
      title={action}
      onClick={toggle}
    >
      <Heart size={18} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  actions,
}: {
  title: string
  close: () => void
  children: React.ReactNode
  wide?: boolean
  actions?: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Close the dialog before React removes it so the browser can restore
  // keyboard focus to the control that opened it.
  useLayoutEffect(() => {
    const d = ref.current!
    const opener = document.activeElement
    d.showModal()
    return () => {
      d.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialogBody">
        <div className="dialogHeader">
          <h2>{title}</h2>
          <div className="spacer" />
          {actions}
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
