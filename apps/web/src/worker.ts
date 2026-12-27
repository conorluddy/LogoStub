import { evolve } from '../../../packages/engine/evolve.ts'
import type { Evolution, Project } from '../../../packages/contracts/index.ts'
import type { Brief, Recipe } from '../../../packages/contracts/index.ts'
import { Problem } from '../../../packages/contracts/index.ts'
import { generate } from '../../../packages/engine/generate.ts'
import { resolve } from '../../../packages/engine/compose.ts'
import { browserShape } from './runtime.ts'

export type Task = { project: Project; evolution: Evolution } | { brief: Brief } | { recipes: Recipe[] }
let ready: ReturnType<typeof browserShape> | undefined
self.onmessage = async ({ data: { task, id } }: MessageEvent<{ task: Task; id: number }>) => {
  try {
    const shape = await (ready ??= browserShape())
    const progress = (done: number, total: number) => self.postMessage({ id, progress: [done, total] })
    if ('evolution' in task) {
      self.postMessage({ id, result: await evolve(task.project, task.evolution, { shape, progress }) })
    } else if ('brief' in task) {
      const result = await generate(task.brief, { shape, progress })
      self.postMessage({ id, result })
    } else {
      const scenes = []
      for (const r of task.recipes) {
        scenes.push(await resolve(r, shape))
        if (scenes.length % 8 === 0) progress(scenes.length, task.recipes.length)
      }
      self.postMessage({ id, result: { scenes } })
    }
  } catch (e) {
    if (!(e instanceof Problem)) {
      console.error(e)
      ready = undefined
    }
    self.postMessage({
      id,
      error:
        e instanceof Problem ? e.message : 'Could not load the rendering engine. Reload and retry.',
    })
  }
}
