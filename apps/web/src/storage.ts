import type { Project } from '../../../packages/contracts/index.ts'

function database() {
  return new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open('wordmark-engine', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('workspace')
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
  })
}

export class LocalConflict extends Error {}
export type Slot = { id: string; version: number }
export type Summary = Slot & {
  name: string
  updated: number
  sheets: number
  revision: number
  favourites: number
}
type View = { active: string; columns: number; dark: boolean }
export function newSlot(): Slot {
  return {
    id: Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
      x.toString(16).padStart(8, '0'),
    ).join(''),
    version: 0,
  }
}

// Serialize local transactions. Keep the revision check and the write in the
// same IndexedDB transaction so two open tabs cannot silently lose a change.
let tail = Promise.resolve()
function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, done: (result: T) => void, abort: (reason: Error) => void) => void,
) {
  const promise = tail.then(async () => {
    const db = await database()
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('workspace', mode)
        let result: T
        let reason: Error | undefined
        tx.oncomplete = () => resolve(result)
        tx.onabort = () => reject(reason ?? tx.error)
        run(
          tx.objectStore('workspace'),
          (r) => (result = r),
          (e) => {
            reason = e
            tx.abort()
          },
        )
      })
    } finally {
      db.close()
    }
  })
  tail = promise.then(
    () => {},
    () => {},
  )
  return promise
}
export function listProjects() {
  return transaction<Summary[]>('readonly', (s, ok) => {
    const items = s.getAll(IDBKeyRange.bound('meta:', 'meta:~'))
    items.onsuccess = () => ok((items.result as Summary[]).sort((a, b) => b.updated - a.updated))
  })
}
export function openLocal(key?: string) {
  return transaction<{ slot: Slot; project: Project; view?: View } | undefined>(
    'readonly',
    (s, ok, fail) => {
      const active = s.get('active')
      active.onsuccess = () => {
        const id = key ?? active.result
        if (!id) {
          const legacy = s.get('current')
          legacy.onsuccess = () =>
            ok(
              legacy.result
                ? { slot: { id: 'legacy', version: 0 }, project: legacy.result }
                : undefined,
            )
          return
        }
        const meta = s.get('meta:' + id)
        const file = s.get('project:' + id)
        const view = s.get('view:' + id)
        view.onsuccess = () => {
          if (!meta.result || !file.result) {
            fail(Error('This project was removed. Select another saved project.'))
            return
          }
          ok({ slot: { id, version: meta.result.version }, project: file.result, view: view.result })
        }
      }
    },
  )
}
export function saveLocal(slot: Slot, p: Project | null) {
  const { id } = slot
  return transaction<number>('readwrite', (s, ok, fail) => {
    const previous = s.get('meta:' + id)
    previous.onsuccess = () => {
      if ((previous.result?.version ?? 0) !== slot.version) {
        fail(
          new LocalConflict(
            'A different tab changed this project. Save a file or keep this version as a new project.',
          ),
        )
        return
      }
      const version = slot.version + 1
      if (!p) {
        for (const prefix of ['project:', 'meta:', 'view:']) s.delete(prefix + id)
        const active = s.get('active')
        active.onsuccess = () => {
          if (active.result === id) s.delete('active')
        }
        ok(version)
        return
      }
      const meta: Summary = {
        id,
        version,
        name: p.sheets.at(-1)!.brief.name,
        updated: Date.now(),
        sheets: p.sheets.length,
        revision: p.revision,
        favourites: p.favourites.length,
      }
      s.put(meta, 'meta:' + id)
      s.put(p, 'project:' + id)
      s.put(id, 'active')
      if (id === 'legacy') s.delete('current')
      ok(version)
    }
  }).then((version) => {
    slot.version = version
  })
}
export function rememberView(slot: Slot, view: View) {
  return transaction<void>('readwrite', (s, ok) => {
    const m = s.get('meta:' + slot.id)
    m.onsuccess = () => {
      if (m.result?.version === slot.version) {
        s.put(view, 'view:' + slot.id)
        s.put(slot.id, 'active')
      }
      ok()
    }
  })
}
export function download(data: Blob | string, type: string, name: string) {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export const fileName = (name: string) =>
  name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 64) || 'wordmark'
