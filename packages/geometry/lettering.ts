import type { Glyph, Recipe, Scene } from '../contracts/index.ts'
import { hash, requireThat } from '../contracts/index.ts'

// These are the reviewed cap contours of the pinned, static Space Grotesk Bold.
// Conditions are deliberately strict. A different path needs its own review.
const F = '5cc4e84b940204aaca1b5878272266d5a80958e02e4c1ac2b4f0949388eeeeec'
const T = '505dd434c49c7d6481cefe357922832d1dd76c9166cd405bb312302d4d68bc36'
export const spans = [31000, 32800, 35600]
function supports(r: Recipe) {
  return (
    r.runs.length === 1 &&
    r.runs[0].asset === 'space-bold' &&
    ['inline', 'capitals'].includes(r.treatment)
  )
}
export function opportunities(r: Recipe, s: Scene) {
  if (!supports(r)) return []
  return s.glyphs.flatMap((f, i) => {
    const t = s.glyphs[i + 1]
    if (
      !t ||
      f.gid !== 9 ||
      t.gid !== 23 ||
      f.end !== t.cluster ||
      hash(f.path) !== F ||
      hash(t.path) !== T
    )
      return []
    return [{ boundary: t.cluster, spans, geometry: hash([f.path, t.path]) }]
  })
}
// One closed contour. Traverse the F stem, continuous top, T stem, then
// the exposed underside of the shared bar and the F crossbar.
export function applyLettering(recipe: Recipe, line: Glyph[]) {
  let change = 0
  for (const edit of recipe.edits) {
    if (edit.op !== 'joinFT' && edit.op !== 'trimF') continue
    const i = line.findIndex((g) => g.cluster === edit.boundary)
    const f = line[i - 1],
      t = line[i]
    requireThat(
      supports(recipe) &&
        f &&
        t &&
        f.end === t.cluster &&
        f.y === t.y &&
        hash(f.path) === F &&
        hash(t.path) === T &&
        edit.geometry === hash([f.path, t.path]),
      'INVALID_GEOMETRY',
      'This operation needs the original Space Grotesk Bold FT contours.',
    )
    if (edit.op === 'trimF') {
      requireThat(
        edit.delta >= 500 && edit.delta <= 8000,
        'INVALID_GEOMETRY',
        'Use a crossbar trim between 0.005 and 0.08 em.',
      )
      f.path = f.path.replaceAll('L48200 ', 'L' + (48200 - edit.delta) + ' ')
      continue
    }
    const span = edit.delta
    requireThat(spans.includes(span), 'INVALID_GEOMETRY', 'Choose a reviewed FT width.')
    const shift = f.x + span - t.x
    const right = span + 56400
    const leftStem = span + 22800,
      rightStem = span + 36000
    requireThat(
      leftStem - 48200 >= 5000 && leftStem < rightStem && rightStem < right,
      'INVALID_GEOMETRY',
      'Insufficient FT clearance.',
    )
    f.path =
      'M6600 0L6600 -70000L' +
      right +
      ' -70000L' +
      right +
      ' -58000L' +
      rightStem +
      ' -58000L' +
      rightStem +
      ' 0L' +
      leftStem +
      ' 0L' +
      leftStem +
      ' -58000L19800 -58000L19800 -41100L48200 -41100L48200 -29100L19800 -29100L19800 0L6600 0Z'
    f.end = t.end
    f.right = right
    f.advance = span + t.advance
    line.splice(i, 1)
    for (const g of line.slice(i)) g.x += shift
    change += shift
  }
  return change
}
