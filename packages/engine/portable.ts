import type { Recipe, Scene, Project } from '../contracts/index.ts'
import { Design, Frozen, Problem, hash, pins, requireThat, limits } from '../contracts/index.ts'
import { manifest } from '../catalogue/index.ts'
import { assets, addDesign, openProject, parseJson } from './project.ts'
import { freeze, thaw } from './frozen.ts'

const dependencies = (recipe: Recipe) =>
  assets.filter((a) => recipe.runs.some((run) => run.asset === a.asset))

export function designFile(recipe: Recipe, scene?: Scene): Design {
  requireThat(
    !scene || (scene.recipeId === recipe.id && scene.source === recipe.source),
    'LOCK_CONFLICT',
    'Wait for the current proof.',
  )
  return {
    kind: 'wordmark-design',
    schemaVersion: 1,
    manifest,
    versions: pins,
    assets: dependencies(recipe),
    recipe,
    ...(scene ? { proof: freeze(scene) } : {}),
  }
}
export function serialize(file: Project | Design) {
  const body = JSON.stringify(file)
  requireThat(
    new TextEncoder().encode(body).length <= limits.project,
    'LIMIT_EXCEEDED',
    'File exceeds 20 MiB. Save the editable project or export individual designs.',
  )
  return body
}

export type Portable =
  | { kind: 'editable'; project: Project; proofs: Scene[] }
  | { kind: 'proof'; reason: string; proofs: Scene[] }

export function readPortable(value: unknown): Portable {
  requireThat(
    value && typeof value === 'object' && !Array.isArray(value),
    'INVALID_INPUT',
    'Choose a LogoStub project or design.',
  )
  const isDesign = 'kind' in value && value.kind === 'wordmark-design'
  const future =
    'schemaVersion' in value &&
    Number.isSafeInteger(value.schemaVersion) &&
    Number(value.schemaVersion) > 1
  if (future) {
    const list = 'proof' in value ? [value.proof] : 'proofs' in value ? value.proofs : []
    requireThat(
      Array.isArray(list) && list.length > 0 && list.length <= 100,
      'INVALID_INPUT',
      'This file needs a newer engine and has no compatible proof.',
    )
    return {
      kind: 'proof',
      reason: 'This file needs a newer engine.',
      proofs: list.map((p) => thaw(Frozen.parse(p))),
    }
  }
  const proofs: Scene[] = []
  try {
    if (isDesign) {
      const d = Design.parse(value)
      if (d.proof) {
        const s = thaw(d.proof)
        requireThat(
          s.recipeId === d.recipe.id && s.source === d.recipe.source,
          'INVALID_GEOMETRY',
          'This proof belongs to another design.',
        )
        proofs.push(s)
      }
      requireThat(
        hash(d.versions) === hash(pins) &&
          d.manifest === manifest &&
          hash(d.assets) === hash(dependencies(d.recipe)),
        'ASSET_MISSING',
        'The design needs another version of the font pack or engine.',
      )
      const project = openProject(addDesign(undefined, d.recipe))
      return { kind: 'editable', project, proofs }
    }
    if ('proofs' in value) {
      requireThat(
        Array.isArray(value.proofs) && value.proofs.length <= 100,
        'LIMIT_EXCEEDED',
        'A file can include up to 100 proofs.',
      )
      proofs.push(...value.proofs.map((p) => thaw(Frozen.parse(p))))
    }
    return { kind: 'editable', project: openProject(value), proofs }
  } catch (e) {
    if (e instanceof Problem && e.code === 'ASSET_MISSING' && proofs.length)
      return { kind: 'proof', reason: e.message, proofs }
    throw e
  }
}

export function parsePortable(text: string) {
  return readPortable(parseJson(text))
}
