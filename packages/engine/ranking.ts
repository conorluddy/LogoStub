import type { Brief, Recipe, Scene } from '../contracts/index.ts'
import { lookup } from '../catalogue/index.ts'
import { moodAssets, suggestions } from './analyse.ts'
import { mask } from '../geometry/contours.ts'

export function evaluate(recipe: Recipe, scene: Scene, brief: Brief) {
  const family = lookup(recipe.runs[0].asset).family
  const aspect = scene.width / scene.height
  const mood = Object.hasOwn(moodAssets, brief.mood.toLowerCase())
    ? moodAssets[brief.mood.toLowerCase()]
    : undefined
  const target = brief.aspect === 'square' ? 1 : brief.aspect === 'wide' ? 6 : aspect
  const moodFit = mood ? Number(mood.some((id) => lookup(id).family === family)) : 0.7
  const balance = Math.max(0, 1 - Math.abs(recipe.tracking) / 65000)
  const legibility = Math.min(1, 8 / aspect, aspect * 2)
  const breaks = suggestions(recipe.source).suggested
  const awkward =
    recipe.treatment === 'grid' &&
    breaks.length &&
    breaks.some((i) => i % Math.sqrt(recipe.runs.length) !== 0)
  const suitability = awkward ? 0.12 : Math.min(1, aspect, 14 / aspect)
  const fit = 0.6 * moodFit + 0.4 * Math.min(target / aspect, aspect / target)
  const score = Math.round(
    ((30 * fit + 25 * balance + 20 * legibility + 15 * suitability) * 10000) / 90,
  )
  return {
    score,
    fit: Math.round(fit * 100),
    balance: Math.round(balance * 100),
    legibility: Math.round(legibility * 100),
    suitability: Math.round(suitability * 100),
  }
}
export function signature(recipe: Recipe, scene: Scene) {
  return {
    mask: mask(scene),
    ratio: scene.width / scene.height,
    family: lookup(recipe.runs[0].asset).family,
    treatment: recipe.treatment,
  }
}
export type Signature = ReturnType<typeof signature>
function bits(n: number) {
  n -= (n >>> 1) & 0x55555555
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}
export function similarity(a: Signature, b: Signature) {
  let shared = 0,
    all = 0
  for (let i = 0; i < a.mask.length; i++) {
    shared += bits(a.mask[i] & b.mask[i])
    all += bits(a.mask[i] | b.mask[i])
  }
  return (
    (0.4 * shared) / Math.max(1, all) +
    0.2 * Math.min(a.ratio / b.ratio, b.ratio / a.ratio) +
    0.2 * Number(a.family === b.family) +
    0.2 * Number(a.treatment === b.treatment)
  )
}
