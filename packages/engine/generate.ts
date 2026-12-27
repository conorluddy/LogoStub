import { ineligible, labels, runBreaks } from './registry.ts'
import { split } from '../contracts/index.ts'
import { evaluate, signature, similarity } from './ranking.ts'
import type { Signature } from './ranking.ts'
import type { Brief, Recipe, Scene, Sheet, Treatment } from '../contracts/index.ts'
import { hash, Problem, requireThat } from '../contracts/index.ts'
import type { Shaper } from '../geometry/index.ts'
import { faces, lookup } from '../catalogue/index.ts'
import { compose, contrast, resolve } from './compose.ts'
import { validateBrief, sheetId } from './project.ts'
import { moodAssets } from './analyse.ts'

export interface Context {
  shape: Shaper
  signal?: AbortSignal
  progress?: (done: number, total: number) => void
  yieldTask?: () => Promise<void>
}

export function randomStream(seed: number, namespace: string) {
  let state = parseInt(hash({ seed, namespace }).slice(0, 8), 16)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type Direction = [string, Treatment, Recipe['display'], number?, Recipe['align']?]
// Anchor the first round in distinct typographic directions. Subsequent
// proposals explore the rest of the eligible catalogue with independent seeds.
const directions: Direction[] = [
  ['space-bold', 'inline', 'original'],
  ['barlow', 'stack', 'upper', 0, 'left'],
  ['fraunces', 'inline', 'original'],
  ['dm', 'capitals', 'upper', 15500],
  ['script', 'inline', 'original'],
  ['albert', 'split', 'lower'],
  ['bebas', 'inline', 'upper'],
  ['cormorant', 'inline', 'original'],
  ['orbit', 'inline', 'upper'],
  ['zilla', 'inline', 'original'],
  ['barlow-italic', 'inline', 'upper'],
  ['cinzel', 'capitals', 'upper', 10000],
  ['museo', 'inline', 'lower'],
  ['caveat', 'inline', 'original'],
  ['sans', 'split', 'original'],
  ['barlow-light', 'capitals', 'upper', 16000],
  ['albert', 'inline', 'lower'],
  ['space-bold', 'stack', 'upper', 0, 'right'],
  ['dm', 'inline', 'original'],
  ['sans', 'inline', 'lower'],
]
export function proposals(b: Brief) {
  const items = new Map<string, { recipe: Recipe; prior: number }>()
  const jitter = randomStream(b.seed, 'priority')
  function add([asset, treatment, display, tracking, align]: Direction, base: number) {
    if (b.verbatim && (display !== 'original' || treatment !== 'inline')) return
    const family = lookup(asset).family
    if (
      (b.family && b.family !== family) ||
      b.exclude?.includes(family) ||
      (b.treatment && b.treatment !== treatment)
    )
      return
    if (ineligible(treatment, b.name, asset, b.boundaries)) return
    const chars = split(b.name)
    const points = [0, ...runBreaks(treatment, chars, b.boundaries), chars.length]
    if (
      points.length > 17 ||
      points.slice(1).some((end, i) => !chars.slice(points[i], end).join('').trim())
    )
      return
    const recipe = compose({
      source: b.name,
      asset,
      treatment,
      display,
      tracking,
      boundaries: b.boundaries,
      align,
    })
    if (
      items.has(recipe.id) ||
      recipe.runs.some(
        (r) =>
          b.exclude?.includes(lookup(r.asset).family) ||
          (b.family && lookup(r.asset).family !== b.family),
      )
    )
      return
    const mood = Object.hasOwn(moodAssets, b.mood.toLowerCase())
      ? moodAssets[b.mood.toLowerCase()]
      : undefined
    const match = mood?.includes(asset) ? 1 : 0
    const prior = base + jitter() * 0.18 + match * 0.36
    items.set(recipe.id, { recipe, prior })
  }
  directions.forEach((d, i) => add(d, 1 - i * 0.012))
  for (const f of faces) {
    if (f.axes.wght) continue
    const rand = randomStream(b.seed, 'face:' + f.id)
    add([f.id, 'inline', 'original'], 0.7)
    if (['script', 'caveat'].includes(f.id)) continue
    add([f.id, 'inline', 'lower'], 0.62)
    add([f.id, 'inline', 'upper'], 0.68)
    add([f.id, 'capitals', 'upper', 8000 + Math.floor(rand() * 10) * 1000], 0.68)
    if (contrast(f.id)) add([f.id, 'split', 'original'], 0.75)
    if (b.boundaries.length) {
      add([f.id, 'stack', 'upper', 0, rand() < 0.5 ? 'left' : 'center'], 0.7)
      add([f.id, 'stack', 'original', 0, 'center'], 0.66)
    }
  }
  if (b.algorithm === 2 || b.treatment) {
    for (const f of faces) {
      if (f.axes.wght) continue
      const rand = randomStream(b.seed, 'registry:' + f.id)
      for (const t of Object.keys(labels) as Treatment[]) {
        if (['script', 'caveat'].includes(f.id) && !['inline', 'inclined', 'dominant'].includes(t))
          continue
        const emphasis = [
          'grid',
          'numeric',
          'punctuation',
          'italic',
          'inclined',
          'stepped',
          'fit',
          'pairing',
        ].includes(t)
        add(
          [
            f.id,
            t,
            t === 'grid' ? 'upper' : 'original',
            undefined,
            t === 'stepped' ? 'left' : 'center',
          ],
          0.55 + rand() * 0.32 + (emphasis ? 0.14 : 0),
        )
        if (['tight', 'initial', 'inclined', 'fit', 'stepped'].includes(t))
          add([f.id, t, 'upper'], 0.62 + rand() * 0.25)
      }
    }
  }
  return [...items.values()].sort((a, b) => b.prior - a.prior || compareIds(a.recipe, b.recipe))
}
export function compareIds(a: Recipe, b: Recipe) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}
export function checkCancelled(ctx: Context) {
  if (ctx.signal?.aborted)
    throw new Problem('CANCELLED', 'Generation cancelled. The previous sheet is unchanged.')
}
export type Generation = { sheet: Sheet; recipes: Recipe[]; scenes: Scene[] }
export async function generate(input: Brief, ctx: Context): Promise<Generation> {
  const brief = validateBrief(input)
  checkCancelled(ctx)
  const pool = proposals(brief)
  requireThat(
    pool.length,
    'LOCK_CONFLICT',
    'No layout fits these settings. Check the word breaks, family and letter case.',
  )
  const limit = Math.min(pool.length, Math.max(32, brief.count * 3))
  const unique = new Set<string>()
  const candidates: {
    recipe: Recipe
    scene: Scene
    score: number
    family: string
    visual?: Signature
    penalty: number
  }[] = []
  let unsupported = 0,
    rejected = 0
  for (let i = 0; i < pool.length; i++) {
    if (i >= limit && candidates.length >= brief.count) break
    if (i % 6 === 0) {
      ctx.progress?.(i, pool.length)
      await ctx.yieldTask?.()
      checkCancelled(ctx)
    }
    const { recipe, prior } = pool[i]
    let scene: Scene
    try {
      scene = await resolve(recipe, ctx.shape)
    } catch (e) {
      if (e instanceof Problem && e.code === 'UNSUPPORTED_TEXT') {
        unsupported++
        continue
      }
      if (e instanceof Problem && e.code === 'INVALID_GEOMETRY') {
        rejected++
        continue
      }
      throw e
    }
    const fingerprint = hash(
      scene.glyphs.filter((g) => g.path).map((g) => [g.x - scene.left, g.y - scene.top, g.path]),
    )
    if (unique.has(fingerprint)) continue
    unique.add(fingerprint)
    const ratio = scene.width / scene.height
    const legibility = Math.min(1, 9 / ratio)
    const fit = Math.min(1, ratio / 2, 10 / ratio)
    const score = Math.round((prior * 0.72 + fit * 0.08 + legibility * 0.1) * 9000)
    const ranked = brief.algorithm === 2
    candidates.push({
      recipe,
      scene,
      score: ranked ? Math.round(0.8 * evaluate(recipe, scene, brief).score + 0.2 * score) : score,
      family: lookup(recipe.runs[0].asset).family,
      visual: ranked ? signature(recipe, scene) : undefined,
      penalty: 0,
    })
  }
  checkCancelled(ctx)
  requireThat(
    candidates.length,
    'UNSUPPORTED_TEXT',
    'No pinned font covers this name with the selected settings.',
    'name',
  )
  const picked: typeof candidates = []
  const families = new Map<string, number>(),
    layouts = new Map<string, number>()
  while (picked.length < brief.count && candidates.length) {
    const rank = (c: (typeof candidates)[number]) =>
      c.score -
      c.penalty -
      1400 * (families.get(c.family) ?? 0) -
      250 * (layouts.get(c.recipe.treatment) ?? 0)
    candidates.sort((a, b) => rank(b) - rank(a) || compareIds(a.recipe, b.recipe))
    const next = candidates.shift()!
    picked.push(next)
    if (next.visual)
      for (const other of candidates)
        other.penalty = Math.max(
          other.penalty,
          Math.round(2500 * similarity(next.visual, other.visual!)),
        )
    families.set(next.family, 1 + (families.get(next.family) ?? 0))
    layouts.set(next.recipe.treatment, 1 + (layouts.get(next.recipe.treatment) ?? 0))
  }
  const warnings: string[] = []
  if (picked.length < brief.count)
    warnings.push(
      'Found ' +
        picked.length +
        ' of ' +
        brief.count +
        ' distinct designs. ' +
        unsupported +
        ' candidates lacked glyph coverage. ' +
        rejected +
        ' failed layout checks. Try fewer constraints.',
    )
  if (brief.mood && !Object.hasOwn(moodAssets, brief.mood.toLowerCase()))
    warnings.push('Unknown style. Sampling all families.')
  const rows = picked.map(({ recipe, score }, i) => ({
    number: i + 1,
    recipeId: recipe.id,
    score: Math.min(10000, score),
  }))
  const content = { brief, rows, warnings }
  ctx.progress?.(pool.length, pool.length)
  return {
    sheet: { ...content, id: sheetId(content) },
    recipes: picked.map((c) => c.recipe),
    scenes: picked.map((c) => c.scene),
  }
}
export const example: Brief = {
  name: 'Afterset',
  boundaries: [5],
  count: 16,
  mood: '',
  seed: 48291,
  verbatim: false,
}
