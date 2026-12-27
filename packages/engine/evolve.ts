import type { Project, Recipe, Strategy, Scene } from '../contracts/index.ts'
import { Evolution, Problem, requireThat, hash } from '../contracts/index.ts'
import { lookup } from '../catalogue/index.ts'
import { profile } from '../catalogue/search.ts'
import { validateVotes, verifyLocks, learn, traits } from './feedback.ts'
import { checkCancelled, proposals, randomStream, compareIds } from './generate.ts'
import type { Context, Generation } from './generate.ts'
import { resolve, revise, compose } from './compose.ts'
import { sheetId } from './project.ts'
import { evaluate } from './ranking.ts'
const strategies: Strategy[] = ['mutation', 'crossover', 'neighbour', 'layout', 'wildcard']
const quota = [22, 16, 13, 7, 6]
export function allocate(count: number, enabled: boolean[]) {
  const targets = quota.map((n, i) => (enabled[i] ? n : 0))
  const total = targets.reduce((a, b) => a + b, 0)
  if (!total) return targets
  const result = targets.map((n) => Math.floor((count * n) / total))
  const order = targets
    .map((n, i) => ({ i, f: (n * count) % total }))
    .sort((a, b) => b.f - a.f || a.i - b.i)
  const remaining = count - result.reduce((a, b) => a + b, 0)
  for (let i = 0; i < remaining; i++) result[order[i].i]++
  return result
}
function distance(a: Recipe, b: Recipe) {
  const fa = lookup(a.runs[0].asset),
    fb = lookup(b.runs[0].asset)
  const pa = profile(fa),
    pb = profile(fb)
  return (
    Math.abs(fa.weight - fb.weight) / 1000 +
    Math.abs(pa.medianWidth / fa.units - pb.medianWidth / fb.units) +
    Math.abs(pa.xHeight / fa.units - pb.xHeight / fb.units) +
    Number(fa.italic !== fb.italic) * 0.25
  )
}
export async function evolve(project: Project, input: Evolution, ctx: Context): Promise<Generation> {
  const data = Evolution.parse(input)
  const { votes, locks, seed, count } = data
  const source = validateVotes(project, votes)
  const records = new Map(project.recipes.map((r) => [r.id, r]))
  const parents = votes.selected.map((id) => records.get(id)!)
  requireThat(parents.length, 'INVALID_INPUT', 'Select one or more parents to evolve.')
  requireThat(
    new Set(locks.map((l) => l.field)).size === locks.length &&
      locks.every((l) => votes.selected.includes(l.reference)),
    'LOCK_CONFLICT',
    'Choose one selected parent per lock.',
  )
  const weights = learn(source, votes, records)
  const brief = { ...source.brief, count, seed, algorithm: 2 as const }
  const rand = randomStream(seed, 'evolution')
  type Candidate = { recipe: Recipe; parents: string[]; priority: number }
  const pools: Candidate[][] = strategies.map(() => [])
  const seen = new Set(source.rows.map((row) => row.recipeId))
  const add = (i: number, recipe: Recipe, refs: Recipe[], quality = 0) => {
    if (seen.has(recipe.id) || !verifyLocks(recipe, locks, records, votes.selected)) return
    if (brief.family && recipe.runs.some((run) => lookup(run.asset).family !== brief.family)) return
    if (brief.exclude?.some((name) => recipe.runs.some((run) => lookup(run.asset).family === name)))
      return
    if (brief.verbatim && (recipe.display !== 'original' || recipe.treatment !== 'inline')) return
    if (brief.treatment && recipe.treatment !== brief.treatment) return
    const preference = traits(recipe).reduce((sum, t, i) => sum + (t * weights[i]) / 10000, 0)
    pools[i].push({
      recipe,
      parents: refs.map((r) => r.id),
      priority: quality + preference + 0.3 * rand(),
    })
  }
  checkCancelled(ctx)
  for (const a of parents) {
    for (const delta of [-1000, 1000, 2000, -2000, 3000, 5000, 7500, 10000, 15000, -3000, 500, -500]) {
      const tracking = a.tracking + delta
      if (tracking >= -9000 && tracking <= 40000)
        add(0, revise(a, { tracking }), [a], 1 - Math.abs(delta) / 20000)
    }
    if (a.edits.length) continue
    if (a.treatment !== 'capitals')
      for (const display of ['upper', 'original', 'lower'] as const)
        add(0, revise(a, { display }), [a], 0.85)
    for (const b of parents) {
      if (b === a || b.edits.length) continue
      try {
        const child = compose({
          source: a.source,
          asset: a.runs[0].asset,
          weight: a.runs[0].weight,
          treatment: b.treatment,
          display: b.display,
          align: b.align,
          boundaries: brief.boundaries,
          tracking: b.tracking,
        })
        for (const delta of [0, 500, 1500, -500, 3000, -1500, 5000, 7000]) {
          if (child.tracking + delta >= -9000 && child.tracking + delta <= 40000)
            add(1, revise(child, { tracking: child.tracking + delta }), [a, b], delta === 0 ? 2 : 1)
        }
      } catch (e) {
        if (!(e instanceof Problem)) throw e
      }
      if (pools[1].length >= 512) break
    }
  }
  for (const { recipe } of proposals(brief)) {
    const nearest = parents.map((p) => ({ p, d: distance(p, recipe) })).sort((a, b) => a.d - b.d)[0]
    const same = parents.find(
      (p) => p.runs[0].asset === recipe.runs[0].asset && p.treatment !== recipe.treatment,
    )
    if (same) add(3, recipe, [same], 0.7)
    if (!parents.some((p) => p.runs[0].asset === recipe.runs[0].asset))
      add(2, recipe, [nearest.p], 1 - nearest.d)
    add(4, recipe, [nearest.p], nearest.d)
  }
  pools.forEach((pool) =>
    pool.sort((a, b) => b.priority - a.priority || compareIds(a.recipe, b.recipe)),
  )
  const plans = allocate(
    count,
    pools.map((p) => p.length > 0),
  )
  const todo: number[] = []
  while (plans.some((n) => n > 0))
    plans.forEach((v, i) => {
      if (v > 0) {
        todo.push(i)
        plans[i]--
      }
    })
  const recipes: Recipe[] = [],
    scenes: Scene[] = [],
    lineage: { parents: string[]; strategy: Strategy }[] = []
  const visuals = new Set<string>()
  let work = 0
  while (
    recipes.length < count &&
    pools.some((pool) => pool.length) &&
    work < Math.max(256, count * 10)
  ) {
    let i = todo.shift() ?? 0
    while (!pools[i].length) i = (i + 1) % pools.length
    const row = pools[i].shift()!
    const { recipe } = row
    if (seen.has(recipe.id)) {
      todo.unshift(i)
      continue
    }
    seen.add(recipe.id)
    if (work++ % 6 === 0) {
      ctx.progress?.(recipes.length, count)
      await ctx.yieldTask?.()
      checkCancelled(ctx)
    }
    try {
      const scene = await resolve(recipe, ctx.shape)
      const key = hash(scene.glyphs.map((g) => [g.x - scene.left, g.y - scene.top, g.path]))
      if (visuals.has(key)) {
        todo.unshift(i)
        continue
      }
      visuals.add(key)
      recipes.push(recipe)
      scenes.push(scene)
      lineage.push({ parents: row.parents, strategy: strategies[i] })
    } catch (e) {
      if (!(e instanceof Problem && ['INVALID_GEOMETRY', 'UNSUPPORTED_TEXT'].includes(e.code))) throw e
      todo.unshift(i)
    }
  }
  checkCancelled(ctx)
  requireThat(
    recipes.length,
    'LOCK_CONFLICT',
    'No distinct child satisfies these settings. Remove a lock or select another parent.',
  )
  const rows = recipes.map((r, i) => ({
    number: i + 1,
    recipeId: r.id,
    score: evaluate(r, scenes[i], brief).score,
  }))
  const warnings =
    recipes.length < count
      ? ['Found ' + recipes.length + ' distinct children. Loosen locks to explore more.']
      : []
  const result = { brief, rows, warnings, round: { ...data, weights, lineage } }
  return { recipes, scenes, sheet: { ...result, id: sheetId(result) } }
}
