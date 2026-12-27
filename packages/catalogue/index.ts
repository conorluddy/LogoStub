import data from '../../fixtures/v1/manifest.json' with { type: 'json' }
import { digest, hash, pins, Problem, requireThat } from '../contracts/index.ts'
export const faces = data
export type Face = (typeof data)[number]
export const manifest = hash({ pins, assets: faces.map(({ id, digest }) => ({ id, digest })) })
export function lookup(id: string) {
  const face = faces.find((f) => f.id === id)
  requireThat(face, 'ASSET_MISSING', 'Unknown asset. Restore the original fixture pack.', 'asset')
  return face
}
export type Resolver = (face: Face) => Promise<Uint8Array>
export function verified(load: Resolver): Resolver {
  const cache = new Map<string, Promise<Uint8Array>>()
  return (face) => {
    let pending = cache.get(face.digest)
    if (!pending) {
      pending = load(face)
        .then((bytes) => {
          requireThat(
            bytes.length === face.length && digest(bytes) === face.digest,
            'ASSET_MISSING',
            'Font checksum failed. Restore ' + face.id + '.',
            'asset',
          )
          return bytes
        })
        .catch((error) => {
          cache.delete(face.digest)
          if (error instanceof Problem) throw error
          throw new Problem(
            'ASSET_MISSING',
            'Unable to load ' + face.id + '. Restore the pinned font.',
            'asset',
          )
        })
      cache.set(face.digest, pending)
    }
    return pending
  }
}
