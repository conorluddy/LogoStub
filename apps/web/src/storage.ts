import type { Project } from '../../../packages/contracts/index.ts'

function database() {
  return new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open('wordmark-engine', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('workspace')
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
  })
}
export async function localProject(value?: Project | null) {
  const db = await database()
  try {
    return await new Promise<Project | undefined>((ok, fail) => {
      const tx = db.transaction('workspace', value === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('workspace')
      const req =
        value === undefined
          ? store.get('current')
          : value
            ? store.put(value, 'current')
            : store.delete('current')
      tx.oncomplete = () => ok(value === undefined ? req.result : undefined)
      tx.onabort = () => fail(tx.error)
    })
  } finally {
    db.close()
  }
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
