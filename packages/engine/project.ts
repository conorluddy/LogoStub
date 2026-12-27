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
import { validateVotes, verifyLocks } from './feedback.ts'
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
  return {
    ...base,
    revision: base.revision + 1,
    recipes: [...byId.values()],
    sheets: base.sheets.some((s) => s.id === sheet.id) ? base.sheets : [...base.sheets, sheet],
  }
}
export function addVariant(p: Project, parent: string, recipe: Recipe): Project {
  requireThat(
    p.recipes.some((r) => r.id === parent),
    'NOT_FOUND',
    'Select an existing parent.',
  )
  requireThat(parent !== recipe.id, 'INVALID_INPUT', 'Change a setting before saving a variant.')
  const child = recipe.id
  const known = p.recipes.some((r) => r.id === child)
  return {
    ...p,
    revision: p.revision + 1,
    recipes: known ? p.recipes : [...p.recipes, recipe],
    variants: p.variants.some((v) => v.child === child && v.parent === parent)
      ? p.variants
      : [...p.variants, { parent, child }],
  }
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
  const p = Project.parse(value)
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
      validateVotes(p, votes)
      for (const [i, entry] of lineage.entries()) {
        requireThat(
          entry.parents.every((id) => votes.selected.includes(id)),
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
    [...p.favourites, ...p.variants.flatMap((v) => [v.parent, v.child])].every((id) => ids.has(id)),
    'INVALID_INPUT',
    'Missing design reference.',
  )
  for (const votes of p.feedback ?? []) validateVotes(p, votes)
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
