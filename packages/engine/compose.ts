import { pairs } from '../geometry/contours.ts'
import { applyLettering } from '../geometry/lettering.ts'
import { EM, Composition, hash, pins, requireThat, split, validateName } from '../contracts/index.ts'
import type { Glyph, Recipe, Scene, Treatment, Run } from '../contracts/index.ts'
import { lookup, faces } from '../catalogue/index.ts'
import type { Shaper } from '../geometry/index.ts'

import {
  otherFace,
  labels,
  checkLayout,
  runBreaks,
  lineIndex,
  scaleFor,
  ineligible,
} from './registry.ts'
import { adjustLines } from './layout.ts'
export { labels, contrast } from './registry.ts'
export type Choice = {
  source: string
  asset: string
  treatment?: Treatment
  display?: Recipe['display']
  tracking?: number
  boundaries?: number[]
  align?: Recipe['align']
  weight?: number
  secondary?: string
}
export function compose({
  source,
  asset,
  treatment = 'inline',
  display,
  tracking,
  boundaries = [],
  align = 'center',
  weight,
  secondary,
}: Choice): Recipe {
  validateName(source)
  const chars = split(source)
  const reason = ineligible(treatment, source, asset, boundaries)
  requireThat(!reason, 'LOCK_CONFLICT', reason, 'treatment')
  const points = [0, ...runBreaks(treatment, chars, boundaries), chars.length]
  const runs: Run[] = points.slice(1).map((end, i) => {
    const start = points[i]
    let face = lookup(asset)
    if (['split', 'italic', 'pairing'].includes(treatment) && i % 2) {
      const other = secondary ? lookup(secondary) : otherFace(asset, treatment)
      requireThat(other, 'LOCK_CONFLICT', 'Missing second face.')
      face = other
    }
    return {
      start,
      end,
      asset: face.id,
      digest: face.digest,
      weight: face.id === asset ? (weight ?? face.weight) : face.weight,
      line: lineIndex(treatment, i, chars.length),
      scale: scaleFor(treatment, i, chars.slice(start, end).join('')),
      kern: true,
      liga: true,
    }
  })
  return identify({
    version: 1,
    source,
    treatment,
    runs,
    align,
    display: treatment === 'capitals' ? 'upper' : (display ?? 'original'),
    tracking: tracking ?? (treatment === 'capitals' ? 13500 : treatment === 'tight' ? -2500 : 0),
    edits: [],
  })
}
export function identify(value: Composition): Recipe {
  const c = Composition.parse(value)
  validateName(c.source)
  const chars = split(c.source)
  checkLayout(c)
  requireThat(
    c.treatment !== 'capitals' || c.display === 'upper',
    'LOCK_CONFLICT',
    'Spaced capitals require uppercase.',
  )
  let next = 0
  for (const [i, r] of c.runs.entries()) {
    const face = lookup(r.asset)
    requireThat(
      face.digest === r.digest,
      'ASSET_MISSING',
      'The saved face does not match the pinned asset.',
      'digest',
    )
    const axis = face.axes.wght
    requireThat(
      axis ? r.weight >= axis[0] && r.weight <= axis[2] : face.weight === r.weight,
      'LOCK_CONFLICT',
      'Unavailable font weight.',
    )
    requireThat(
      r.start === next &&
        r.end > r.start &&
        r.end <= chars.length &&
        chars.slice(r.start, r.end).join('').trim(),
      'INVALID_INPUT',
      'Runs must cover non-empty source groups in order.',
      'runs',
    )
    next = r.end
  }
  requireThat(next === chars.length, 'INVALID_INPUT', 'Incomplete source range.')
  return { ...c, id: hash({ pins, ...c }) }
}
export function revise({ id, ...c }: Recipe, change: Partial<Composition>) {
  return identify({ ...c, ...change })
}

export function ink(glyphs: Glyph[]) {
  const visible = glyphs.filter((g) => g.path)
  requireThat(visible.length, 'INVALID_GEOMETRY', 'No visible outlines.')
  const left = Math.min(...visible.map((g) => g.x + g.left))
  const top = Math.min(...visible.map((g) => g.y + g.top))
  const width = Math.max(...visible.map((g) => g.x + g.right)) - left
  const height = Math.max(...visible.map((g) => g.y + g.bottom)) - top
  requireThat(width > 0 && height > 0, 'INVALID_GEOMETRY', 'Invalid ink bounds.')
  return { left, top, width, height }
}
export async function resolve(recipe: Recipe, shape: Shaper): Promise<Scene> {
  const { source, runs, display, tracking, edits, id } = recipe
  const chars = split(source)
  const raw = (
    await Promise.all(
      runs.map((run) => shape({ ...run, text: chars.slice(run.start, run.end).join(''), display })),
    )
  ).flat()
  const fingerprint = hash({
    source,
    runs,
    display,
    clusters: raw.map((g) => [g.gid, g.cluster, g.end]),
  })
  const lines: Glyph[][] = []
  for (const glyph of raw) (lines[glyph.line] ??= []).push({ ...glyph })
  requireThat(
    !edits.length || !['grid', 'fit', 'inclined', 'tight'].includes(recipe.treatment),
    'LOCK_CONFLICT',
    'Switch to a fixed baseline for local adjustments.',
  )
  const safe = edits.length ? pairs(raw).map((p) => p.boundary) : []
  for (const [index, edit] of edits.entries()) {
    requireThat(
      edit.op !== 'joinFT' || index === edits.length - 1,
      'LOCK_CONFLICT',
      'Undo the join before adding further edits.',
    )
    requireThat(
      !!edit.geometry === (edit.op === 'trimF' || edit.op === 'joinFT'),
      'INVALID_GEOMETRY',
      'Check the geometry reference for this operation.',
    )
    requireThat(
      edit.fingerprint === fingerprint,
      'LOCK_CONFLICT',
      'The shaped run changed. Remove or remap earlier edits.',
    )
    requireThat(
      safe.includes(edit.boundary),
      'INVALID_GEOMETRY',
      'Choose a safe boundary between clusters.',
    )
  }
  let advance = 0,
    y = 0
  for (const [n, line] of lines.entries()) {
    let pen = 0
    for (const [i, g] of line.entries()) {
      const local = edits.filter((e) => e.boundary === g.cluster)
      if (i && line[i - 1].cluster !== g.cluster) {
        const delta = tracking + local.reduce((sum, e) => sum + (e.op === 'pair' ? e.delta : 0), 0)
        requireThat(
          delta >= -10000 && delta <= 50000,
          'INVALID_GEOMETRY',
          'Spacing exceeds safe limits.',
        )
        pen += delta
      }
      const shift = local.reduce((sum, e) => sum + (e.op === 'move' ? e.delta : 0), 0)
      requireThat(Math.abs(shift) <= 15000, 'INVALID_GEOMETRY', 'Keep local moves within 0.15 em.')
      g.x = pen + g.dx + shift
      g.y = g.dy
      pen += g.advance
    }
    advance = Math.max(advance, pen)
  }
  if (edits.some((e) => e.op === 'joinFT' || e.op === 'trimF'))
    advance += applyLettering(recipe, lines[0])
  adjustLines(lines, recipe)
  for (const [n, line] of lines.entries()) {
    const bounds = ink(line)
    const offset =
      recipe.align === 'center'
        ? Math.round(bounds.width / 2)
        : recipe.align === 'right'
          ? bounds.width
          : 0
    for (const g of line) {
      if (recipe.treatment === 'grid') {
        const step = Math.max(EM * 0.8, ...raw.map((g) => g.top * -1 + g.bottom)) + 13000
        g.y = n * step - Math.round((g.top + g.bottom) / 2)
        continue
      }
      g.x -= bounds.left + offset
      if (recipe.treatment === 'stepped') g.x += n * 65000
      g.y += y - bounds.top
    }
    y += bounds.height + Math.round(0.13 * EM)
  }
  const glyphs = lines.flat()
  return { source, recipeId: id, fingerprint, glyphs, advance, ...ink(glyphs) }
}
