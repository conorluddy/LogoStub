import {
  Brief,
  Project,
  hash,
  pins,
  requireThat,
  split,
  validateName,
  limits,
} from '../contracts/index.ts'
import type { Sheet, Recipe } from '../contracts/index.ts'
import { manifest, faces } from '../catalogue/index.ts'
import { learn, validateVotes, verifyLocks } from './feedback.ts'
import { thaw } from './frozen.ts'
import { identify } from './compose.ts'
export const assets = faces.map(({ id: asset, digest, family, source, licence, noticeDigest }) => ({
  asset,
  digest,
  family,
  source,
  licence,
  noticeDigest,
}))
export function validateBrief(input: Brief) {
  const b = Brief.parse(input)
  validateName(b.name)
  const chars = split(b.name)
  let start = 0
  for (const end of [...b.boundaries, chars.length]) {
    requireThat(
      end > start && end <= chars.length && chars.slice(start, end).join('').trim(),
      'INVALID_INPUT',
      'Each group needs at least one visible character.',
      'boundaries',
    )
    start = end
  }
  return b
}
export function sheetId(s: Omit<Sheet, 'id'>) {
  return hash({
    manifest,
    brief: s.brief,
    rows: s.rows,
    warnings: s.warnings,
    ...(s.round ? { round: s.round } : {}),
  })
}
// A small JSON recipe can expand into hundreds of outlines. Bound replay
// independently of the size limit on a file, including for browser autosaves.
function withinBudget(p: Project) {
  requireThat(
    p.sheets.length <= limits.sheets &&
      p.recipes.length <= limits.recipes &&
      p.variants.length <= limits.variants &&
      p.recipes.reduce((n, r) => n + r.source.length + r.edits.length, 0) <= limits.replayUnits,
    'LIMIT_EXCEEDED',
    'Project is too large to replay. Start a new project or import individual designs.',
  )
  return p
}

// Use a topological traversal so even a long chain of edits does not recurse.
// Each root must be a numbered design. Multiple parents can refer to one child.
function acyclic(p: Project, ids: Map<string, Recipe>) {
  const children = new Map<string, Set<string>>()
  const incoming = new Map<string, number>()
  for (const { parent, child } of p.variants) {
    const list = children.get(parent) ?? new Set<string>()
    requireThat(
      ids.has(parent) && ids.get(parent)?.source === ids.get(child)?.source && !list.has(child),
      'INVALID_INPUT',
      'Invalid or duplicate variant link.',
    )
    list.add(child)
    children.set(parent, list)
    incoming.set(child, (incoming.get(child) ?? 0) + 1)
  }
  const roots = new Set(p.sheets.flatMap((s) => s.rows.map((row) => row.recipeId)))
  const ready = [...ids.keys()].filter((id) => !incoming.has(id))
  requireThat(
    ready.every((id) => roots.has(id)),
    'INVALID_INPUT',
    'Unreachable design in this project.',
  )
  for (const id of ready) {
    for (const child of children.get(id) ?? []) {
      const count = incoming.get(child)! - 1
      incoming.set(child, count)
      if (count === 0) ready.push(child)
    }
  }
  return ready.length === ids.size
}
export function appendSheet(p: Project | undefined, sheet: Sheet, recipes: Recipe[]): Project {
  const base = p ?? {
    schemaVersion: 1,
    projectId: hash({ first: sheet.id }),
    versions: pins,
    assets,
    manifest,
    revision: 0,
    recipes: [],
    sheets: [],
    favourites: [],
    variants: [],
  }
  const byId = new Map(base.recipes.map((r) => [r.id, r]))
  for (const recipe of recipes) byId.set(recipe.id, recipe)
  return withinBudget({
    ...base,
    revision: base.revision + 1,
    recipes: [...byId.values()],
    sheets: base.sheets.some((s) => s.id === sheet.id) ? base.sheets : [...base.sheets, sheet],
  })
}
export function addVariant(p: Project, parent: string, recipe: Recipe): Project {
  requireThat(
    p.recipes.some((r) => r.id === parent && r.source === recipe.source),
    'NOT_FOUND',
    'Select an existing parent.',
  )
  requireThat(parent !== recipe.id, 'INVALID_INPUT', 'Change a setting before saving a variant.')
  const child = recipe.id
  const known = p.recipes.some((r) => r.id === child)
  const next = withinBudget({
    ...p,
    revision: p.revision + 1,
    recipes: known ? p.recipes : [...p.recipes, recipe],
    variants: p.variants.some((v) => v.child === child && v.parent === parent)
      ? p.variants
      : [...p.variants, { parent, child }],
  })
  // Undo can revisit an existing ancestor. Reuse its identity without adding
  // an edge from the descendant back to that ancestor.
  if (known && !acyclic(next, new Map(next.recipes.map((r) => [r.id, r]))))
    return { ...p, revision: next.revision }
  return next
}
export function favourite(p: Project, id: string): Project {
  requireThat(
    p.recipes.some((r) => r.id === id),
    'NOT_FOUND',
    'Select an existing design.',
  )
  const list = new Set(p.favourites)
  if (list.has(id)) list.delete(id)
  else list.add(id)
  return { ...p, revision: p.revision + 1, favourites: [...list] }
}
export function openProject(value: unknown) {
  const p = withinBudget(Project.parse(value))
  requireThat(
    p.manifest === manifest && hash(p.versions) === hash(pins) && hash(p.assets) === hash(assets),
    'ASSET_MISSING',
    'The project needs another version of the font pack or engine.',
  )
  const ids = new Map<string, Recipe>()
  for (const { id, ...c } of p.recipes) {
    const r = identify(c)
    requireThat(!ids.has(id) && id === r.id, 'INVALID_INPUT', 'Invalid recipe identity.')
    ids.set(id, r)
  }
  const proofIds = new Set()
  for (const proof of p.proofs ?? []) {
    const scene = thaw(proof)
    requireThat(
      ids.get(scene.recipeId)?.source === scene.source && !proofIds.has(scene.recipeId),
      'INVALID_INPUT',
      'Missing or duplicate reference for a frozen scene.',
    )
    proofIds.add(scene.recipeId)
  }
  const sheets = new Set<string>()
  for (const sheet of p.sheets) {
    validateBrief(sheet.brief)
    requireThat(
      sheet.id === sheetId(sheet) && !sheets.has(sheet.id) && sheet.rows.length <= sheet.brief.count,
      'INVALID_INPUT',
      'Invalid sheet.',
    )
    if (sheet.round) {
      const { votes, locks, lineage } = sheet.round
      requireThat(
        sheets.has(votes.sheetId) && lineage.length === sheet.rows.length,
        'INVALID_INPUT',
        'Broken round history.',
      )
      const source = validateVotes(p, votes)
      requireThat(
        sheet.brief.name === source.brief.name &&
          sheet.brief.seed === sheet.round.seed &&
          sheet.brief.count === sheet.round.count &&
          new Set(locks.map((l) => l.field)).size === locks.length &&
          hash(sheet.round.weights) === hash(learn(source, votes, ids)),
        'INVALID_INPUT',
        'The recorded round does not match its parent or feedback.',
      )
      for (const [i, entry] of lineage.entries()) {
        requireThat(
          entry.parents.every((id) => votes.selected.includes(id)) &&
            entry.parents.length === (entry.strategy === 'crossover' ? 2 : 1) &&
            new Set(entry.parents).size === entry.parents.length &&
            !source.rows.some((row) => row.recipeId === sheet.rows[i].recipeId),
          'INVALID_INPUT',
          'Unknown parent.',
        )
        const child = ids.get(sheet.rows[i].recipeId)
        requireThat(
          child && verifyLocks(child, locks, ids, votes.selected),
          'LOCK_CONFLICT',
          'Invalid lock history.',
        )
      }
    }
    sheets.add(sheet.id)
    const used = new Set()
    for (const [i, row] of sheet.rows.entries()) {
      const r = ids.get(row.recipeId)
      requireThat(
        r && r.source === sheet.brief.name && row.number === i + 1 && !used.has(row.recipeId),
        'INVALID_INPUT',
        'Invalid sheet reference.',
      )
      used.add(row.recipeId)
    }
  }
  requireThat(
    new Set(p.favourites).size === p.favourites.length && p.favourites.every((id) => ids.has(id)),
    'INVALID_INPUT',
    'Missing or duplicate favourite.',
  )
  requireThat(acyclic(p, ids), 'INVALID_INPUT', 'Cyclic variant history.')
  const voters = new Set<string>()
  for (const votes of p.feedback ?? []) {
    const key = votes.sheetId + votes.actor
    requireThat(!voters.has(key), 'INVALID_INPUT', 'Duplicate feedback for this sheet and actor.')
    voters.add(key)
    validateVotes(p, votes)
  }
  return p
}
export function parseJson(text: string) {
  requireThat(
    new TextEncoder().encode(text).length <= limits.project,
    'LIMIT_EXCEEDED',
    'Projects must be under 20 MiB.',
  )
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch {
    requireThat(false, 'INVALID_INPUT', 'Choose a valid LogoStub project JSON file.')
  }
  return input
}
export function parseFile(text: string) {
  return openProject(parseJson(text))
}

export function addDesign(p: Project | undefined, recipe: Recipe) {
  const brief: Brief = {
    name: recipe.source,
    seed: 0,
    count: 1,
    boundaries: recipe.runs
      .slice(1)
      .map((r) => r.start)
      .slice(0, 8),
    mood: '',
    verbatim: false,
    algorithm: 2,
  }
  const data = { brief, rows: [{ number: 1, recipeId: recipe.id, score: 0 }], warnings: [] }
  return appendSheet(p, { ...data, id: sheetId(data) }, [recipe])
}
