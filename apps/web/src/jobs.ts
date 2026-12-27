import type { Task } from './worker.ts'
import type { Generation } from '../../../packages/engine/generate.ts'
import type { Scene } from '../../../packages/contracts/index.ts'
type Pending = {
  done: (output: Generation) => void
  fail: (reason: Error) => void
  progress?: (count: number, total: number) => void
}
let worker: Worker | undefined,
  serial = 0
const waiting = new Map<number, Pending>()
export function cancel() {
  worker?.terminate()
  worker = undefined
  waiting.forEach((job) => job.fail(new Error('Cancelled. Your previous sheet is unchanged.')))
  waiting.clear()
}
export function run(task: Task, progress?: Pending['progress']) {
  if (!worker) {
    const inline = (globalThis as typeof globalThis & { inlineWorker?: string }).inlineWorker
    worker = inline
      ? new Worker(inline)
      : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      const job = waiting.get(data.id)
      if (!job) return
      if (data.progress) {
        job.progress?.(data.progress[0], data.progress[1])
        return
      }
      waiting.delete(data.id)
      if (data.error) job.fail(new Error(data.error))
      else job.done(data.result)
    }
    worker.onerror = (e) => {
      console.error(e.message, e.filename, e.lineno)
      waiting.forEach((job) => job.fail(new Error('Rendering worker failed. Please retry.')))
      cancel()
    }
  }
  const id = ++serial
  return new Promise<Generation>((done, fail) => {
    waiting.set(id, { done, fail, progress })
    worker!.postMessage({ id, task })
  })
}
export const generateSheet = (
  brief: import('../../../packages/contracts/index.ts').Brief,
  progress: Pending['progress'],
) => run({ brief }, progress)
export async function resolveRecipes(
  recipes: import('../../../packages/contracts/index.ts').Recipe[],
  progress?: Pending['progress'],
): Promise<Scene[]> {
  return (await run({ recipes }, progress)).scenes
}
