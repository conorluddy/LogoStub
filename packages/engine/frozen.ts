import type { Frozen, Scene } from '../contracts/index.ts'
import { hash, requireThat, split, validateName } from '../contracts/index.ts'
import { commands } from '../geometry/contours.ts'
import { ink } from './compose.ts'

export function freeze(scene: Scene): Frozen {
  return { version: 1, digest: hash(scene), scene }
}

// All file content is data, including the path strings. Accept only the
// canonical subset produced by our shaper. Never pass arbitrary markup to SVG.
export function thaw(proof: Frozen) {
  const { scene: s } = proof
  validateName(s.source)
  const n = split(s.source).length
  const supported: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6, Z: 0 }
  let budget = 120000
  for (const g of s.glyphs) {
    requireThat(
      g.cluster < g.end &&
        g.end <= n &&
        [g.x, g.y, g.left, g.top, g.right, g.bottom, g.advance, g.dx, g.dy].every(
          (v) => Math.abs(v) <= 50000000,
        ),
      'INVALID_GEOMETRY',
      'Invalid frozen glyph or position.',
    )
    if (!g.path) continue
    requireThat(
      g.path.startsWith('M') && g.path.endsWith('Z') && /^[MLQCZ0-9 -]+$/.test(g.path),
      'INVALID_GEOMETRY',
      'Invalid frozen path data.',
    )
    let open = false
    const path = commands(g.path)
      .map(({ op, args }) => {
        requireThat(--budget >= 0, 'LIMIT_EXCEEDED', 'Proof has too many path commands.')
        requireThat(
          (op === 'M' ? !open : open) &&
            args.length === supported[op] &&
            args.every((v) => Number.isSafeInteger(v) && Math.abs(v) <= 5000000),
          'INVALID_GEOMETRY',
          'Invalid frozen contour.',
        )
        open = op !== 'Z'
        return op + args.join(' ')
      })
      .join('')
    requireThat(path === g.path, 'INVALID_GEOMETRY', 'Only canonical paths can be opened.')
  }
  const bounds = ink(s.glyphs)
  requireThat(
    s.width === bounds.width &&
      s.height === bounds.height &&
      s.left === bounds.left &&
      s.top === bounds.top &&
      Math.max(s.width / s.height, s.height / s.width) <= 2000 &&
      s.width <= 50000000 &&
      s.height <= 50000000,
    'INVALID_GEOMETRY',
    'Invalid frozen design bounds.',
  )
  requireThat(
    hash(s) === proof.digest,
    'INVALID_GEOMETRY',
    'The proof has changed. Open the original file.',
  )
  return s
}
