import { z } from 'zod'
import { EM, Recipe, Glyph, Edit, requireThat } from '../../packages/contracts/index.ts'
import type { Scene } from '../../packages/contracts/index.ts'
import { aftersetSpacing, editAt, nativeSpacing, undo } from '../../packages/engine/refine.ts'
import { revise } from '../../packages/engine/compose.ts'
const id = Recipe.shape.id,
  boundary = Edit.shape.boundary
const target = { projectId: id, recipeId: id }
const common = { ...target, manifest: id, revision: z.int().nonnegative(), fingerprint: id }
const value = z.int().nullable()
const operation = z.discriminatedUnion('op', [
  z.strictObject({ op: z.enum(['pair', 'move']), boundary, deltaEm: z.number().min(-0.15).max(0.15) }),
  z.strictObject({ op: z.literal('tracking'), deltaEm: z.number().min(-0.49).max(0.49) }),
  z.strictObject({ op: z.enum(['undo', 'native', 'aftersetSpacing']) }),
  z.strictObject({
    op: z.enum(['joinFT', 'trimF']),
    boundary,
    geometry: id,
    amountEm: z.number().min(0.005).max(0.4),
    experimental: z.literal(true),
  }),
])
export const refinement = {
  inspect_glyph: {
    description:
      'Get a glyph by zero-based visual index with its source grapheme range, metrics and available boundaries. Paths are opt-in. Coordinates are in 100,000 ticks per em.',
    input: z.strictObject({
      ...target,
      index: z.int().min(0).max(1023),
      outline: z.boolean().optional(),
    }),
    output: z.strictObject({
      ...common,
      index: z.int(),
      count: z.int(),
      glyph: Glyph.partial({ path: true }),
      contours: z.int(),
      boundaries: z.array(boundary),
    }),
  },
  measure_pair: {
    description:
      'Sample the facing contours at a source grapheme boundary. Gap values in ticks and area in square ticks. Null means no measurable shared ink.',
    input: z.strictObject({ ...target, boundary }),
    output: z.strictObject({
      ...common,
      boundary,
      minimum: value,
      median: value,
      lowerQuartile: value,
      upperQuartile: value,
      area: z.int(),
      samples: z.int(),
      overlap: z.boolean(),
      uncertain: z.boolean(),
      previous: value,
      next: value,
    }),
  },
  detect_opportunities: {
    description:
      'Find experimental FT joins and F crossbar trims in the pinned static Space Grotesk Bold. Spans are absolute F to T origins, in ticks. Keep the original as the zero-change option.',
    input: z.strictObject(target),
    output: z.strictObject({
      ...common,
      options: z.array(z.strictObject({ boundary, spans: z.array(z.int()), geometry: id })),
      warnings: z.array(z.string()),
    }),
  },
  modify_wordmark: {
    description:
      'Make a reversible variant against the current fingerprint. Pair shifts following text, move changes one cluster. Set preview=true to inspect without saving. For experimental lettering, pass the resulting preview recipe ID as previewId with a new requestId to commit.',
    input: z.strictObject({
      ...target,
      expectedRevision: z.int().nonnegative(),
      requestId: z.string().min(1).max(128),
      fingerprint: id,
      operation,
      preview: z.boolean().optional(),
      previewId: id.optional(),
    }),
    output: z.strictObject({
      ...common,
      preview: z.boolean(),
      width: z.int(),
      deltaWidth: z.int(),
      advance: z.int(),
      glyphCount: z.int(),
      parentId: id,
    }),
  },
  render_comparison: {
    description:
      'Compare 1–8 saved designs as a PNG. Choose widths in pixels, or fit all designs to the same ink height. Both positive and reverse are included.',
    input: z.strictObject({
      projectId: id,
      recipeIds: z.array(id).min(1).max(8),
      widths: z.array(z.int().min(32).max(480)).min(1).max(4).optional(),
      equalHeight: z.boolean().optional(),
    }),
    output: z.strictObject({
      projectId: id,
      revision: z.int(),
      manifest: id,
      widths: z.array(z.int()),
      designs: z.array(z.strictObject({ recipeId: id, width: z.int(), height: z.int() })),
    }),
  },
}
type Modification = z.infer<typeof refinement.modify_wordmark.input>
export function modify(
  r: Recipe,
  s: Scene,
  { fingerprint, operation: a, preview, previewId }: Modification,
) {
  requireThat(
    fingerprint === s.fingerprint,
    'LOCK_CONFLICT',
    'Inspect the current shaped run before editing.',
    'fingerprint',
  )
  switch (a.op) {
    case 'undo':
      return undo(r)
    case 'native':
      return nativeSpacing(r)
    case 'aftersetSpacing':
      return aftersetSpacing(r, s)
    case 'tracking':
      requireThat(
        !r.edits.some((e) => e.op === 'joinFT'),
        'LOCK_CONFLICT',
        'Undo the join before adjusting tracking.',
      )
      return revise(r, { tracking: r.tracking + Math.round(a.deltaEm * EM) })
    case 'pair':
    case 'move':
      return editAt(r, s, a.op, a.boundary, Math.round(a.deltaEm * EM))
    case 'joinFT':
    case 'trimF': {
      const candidate = editAt(r, s, a.op, a.boundary, Math.round(a.amountEm * EM))
      requireThat(
        candidate.edits.at(-1)?.geometry === a.geometry,
        'INVALID_GEOMETRY',
        'Check the reference outlines using detect_opportunities.',
        'geometry',
      )
      requireThat(
        preview || candidate.id === previewId,
        'INVALID_GEOMETRY',
        'Preview this option first, then supply the preview recipe ID.',
        'previewId',
      )
      return candidate
    }
  }
}
