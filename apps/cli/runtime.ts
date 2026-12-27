import { readFile } from 'node:fs/promises'
import hb from 'harfbuzzjs'
import { createShaper } from '../../packages/geometry/index.ts'
export const nodeShape = createShaper(await hb, (face) =>
  readFile(new URL('../../fixtures/v1/fonts/' + face.id + '.ttf', import.meta.url)),
)
