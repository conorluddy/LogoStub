import type { Recipe, Scene, Edit } from '../contracts/index.ts'
import { EM, requireThat, split } from '../contracts/index.ts'
import { measure, pairs } from '../geometry/contours.ts'
import { opportunities } from '../geometry/lettering.ts'
import { revise } from './compose.ts'

export function boundaries(scene: Scene) {
  const text = split(scene.source)
  return pairs(scene.glyphs).map((p) => ({
    ...p,
    label:
      text.slice(p.left[0].cluster, p.left[0].end).join('') +
      ' / ' +
      text.slice(p.right[0].cluster, p.right[0].end).join(''),
  }))
}
export function measureAt(scene: Scene, boundary: number) {
  const group = boundaries(scene)
  const i = group.findIndex((p) => p.boundary === boundary)
  requireThat(i >= 0, 'INVALID_GEOMETRY', 'Choose an existing gap between two visible clusters.')
  const sample = (n: number) => (group[n] ? measure(group[n].left, group[n].right) : null)
  return { ...sample(i)!, previous: sample(i - 1)?.median ?? null, next: sample(i + 1)?.median ?? null }
}
export function editAt(r: Recipe, s: Scene, op: Edit['op'], boundary: number, delta: number) {
  requireThat(r.id === s.recipeId, 'LOCK_CONFLICT', 'Wait for the current proof.')
  requireThat(r.edits.length < 256, 'LIMIT_EXCEEDED', 'A recipe supports at most 256 edits.')
  requireThat(
    Number.isSafeInteger(delta) && Math.abs(delta) <= EM / 2,
    'INVALID_INPUT',
    'Use a smaller adjustment.',
  )
  requireThat(
    boundaries(s).some((p) => p.boundary === boundary),
    'INVALID_GEOMETRY',
    'Choose a boundary between visible clusters.',
  )
  requireThat(
    !r.edits.some((e) => e.op === 'joinFT'),
    'LOCK_CONFLICT',
    'Undo the join before adjusting local spacing.',
  )
  requireThat(delta !== 0, 'INVALID_INPUT', 'Choose a non-zero adjustment.')
  const target =
    op === 'joinFT' || op === 'trimF'
      ? opportunities(r, s).find((o) => o.boundary === boundary)
      : undefined
  requireThat(
    target || op === 'pair' || op === 'move',
    'INVALID_GEOMETRY',
    'No compatible outline at this boundary.',
  )
  const edit: Edit = {
    op,
    boundary,
    version: 1,
    delta,
    fingerprint: s.fingerprint,
    ...(target ? { geometry: target.geometry } : {}),
  }
  return revise(r, { edits: [...r.edits, edit] })
}
export function aftersetSpacing(recipe: Recipe, s: Scene) {
  requireThat(recipe.id === s.recipeId, 'LOCK_CONFLICT', 'Wait for the current proof.')
  requireThat(
    recipe.source.toUpperCase() === 'AFTERSET' &&
      s.glyphs.length === 8 &&
      opportunities(recipe, s).length,
    'INVALID_GEOMETRY',
    'Open uppercase AFTERSET in Space Grotesk Bold.',
  )
  return revise(recipe, {
    tracking: 0,
    edits: [-33, -19, -38, -32, -31, -32, -19].map((n, i) => ({
      version: 1,
      op: 'pair',
      boundary: i + 1,
      delta: n * 100,
      fingerprint: s.fingerprint,
    })),
  })
}
export const undo = (r: Recipe) => revise(r, { edits: r.edits.slice(0, -1) })
export const nativeSpacing = (r: Recipe) => revise(r, { tracking: 0, edits: [] })
export function spacingOptions(count: 9 | 16) {
  return Array.from({ length: count }, (_, i) => (i - Math.floor(count / 2)) * 500)
}
