import { browserShape } from './runtime.ts'
import type { ShapeInput } from '../../../packages/geometry/index.ts'
const ready = browserShape()
self.onmessage = async (e: MessageEvent<ShapeInput[]>) => {
  try {
    const shape = await ready
    self.postMessage(await Promise.all(e.data.map(shape)))
  } catch (error) {
    self.postMessage(String(error))
  }
}
