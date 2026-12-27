import factory from 'harfbuzzjs/hb.js'
import bind from 'harfbuzzjs/hbjs.js'
import wasm from 'harfbuzzjs/hb.wasm?url'
import { createShaper } from '../../../packages/geometry/index.ts'
async function bytes(url: string) {
  const inline = (globalThis as typeof globalThis & { logoStubAssets?: Record<string, string> })
    .logoStubAssets?.[url]
  if (inline) return Uint8Array.from(atob(inline), (c) => c.charCodeAt(0))
  const response = await fetch(url)
  if (!response.ok) throw Error('Asset unavailable')
  return new Uint8Array(await response.arrayBuffer())
}
export async function browserShape() {
  const hb = bind(await factory({ wasmBinary: await bytes(wasm) }))
  return createShaper(hb, (face) => bytes(import.meta.env.BASE_URL + 'fonts/' + face.id + '.ttf'))
}
