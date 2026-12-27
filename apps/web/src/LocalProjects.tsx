import React, { useEffect, useState } from 'react'
import { ChevronRight, FolderOpen, Plus } from 'lucide-react'
import { listProjects } from './storage.ts'
import type { Summary } from './storage.ts'
import { Modal } from './common.tsx'
export function LocalProjects({
  current,
  select,
  create,
  open,
  close,
}: {
  current: string
  select: (id: string) => void
  create: () => void
  open: () => void
  close: () => void
}) {
  const [entries, show] = useState<Summary[]>()
  const [notice, warn] = useState('')
  useEffect(() => {
    listProjects()
      .then(show)
      .catch(() => warn('Local storage is unavailable. You can still open a file.'))
  }, [])
  return (
    <Modal title="Local projects" close={close}>
      <div className="history projects">
        {entries?.map((p) => (
          <button key={p.id} aria-pressed={p.id === current} onClick={() => select(p.id)}>
            <strong>
              {p.name}
              <small>
                {new Date(p.updated).toLocaleString()} · v{p.revision}
              </small>
            </strong>
            <span>
              {p.sheets} {p.sheets === 1 ? 'sheet' : 'sheets'} · {p.favourites} ♥
            </span>
            <ChevronRight />
          </button>
        ))}
        {entries?.length === 0 && <p>No local projects yet.</p>}
        {notice && <p role="alert">{notice}</p>}
      </div>
      <div className="dialogFoot">
        <button className="link" onClick={open}>
          <FolderOpen />
          Import file
        </button>
        <span className="spacer" />
        <button className="black" onClick={create}>
          <Plus />
          New project
        </button>
      </div>
    </Modal>
  )
}
