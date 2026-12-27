import { z } from 'zod'
import { Brief, Composition, split, validateName } from '../../packages/contracts/index.ts'
import { suggestions, moods } from '../../packages/engine/analyse.ts'
import { lookup } from '../../packages/catalogue/index.ts'
import { profile, searchFonts } from '../../packages/catalogue/search.ts'
import { ineligible, labels } from '../../packages/engine/registry.ts'
import type { Treatment } from '../../packages/contracts/index.ts'

const name = Brief.shape.name,
  asset = z.string().max(60),
  numeric = z.number()
function query<I extends z.ZodObject, O extends z.ZodObject>(
  description: string,
  input: I,
  output: O,
  run: (input: z.infer<I>) => z.input<O>,
) {
  return { description, input, output, execute: (args: unknown) => run(input.parse(args)) }
}
export const discovery = {
  analyse_brand: query(
    'Identify graphemes and proposed source boundaries. Suggestions are never automatically confirmed.',
    z.strictObject({ name }),
    z.strictObject({
      name,
      graphemes: z.array(z.string()),
      explicit: z.array(numeric),
      suggested: z.array(numeric),
      styles: z.array(z.string()),
    }),
    ({ name }) => {
      validateName(name)
      return { name, graphemes: split(name), ...suggestions(name), styles: [...moods] }
    },
  ),
  list_treatments: query(
    'Check eligibility and reasons for a particular text, asset and confirmed breaks.',
    z.strictObject({ name, asset, boundaries: Brief.shape.boundaries.optional() }),
    z.strictObject({
      treatments: z.array(
        z.strictObject({
          id: Composition.shape.treatment,
          version: z.literal(1),
          title: z.string(),
          reason: z.string(),
        }),
      ),
    }),
    ({ name, asset, boundaries }) => {
      validateName(name)
      lookup(asset)
      return {
        treatments: (Object.keys(labels) as Treatment[]).map((id) => ({
          id,
          version: 1 as const,
          title: labels[id],
          reason: ineligible(id, name, asset, boundaries ?? []),
        })),
      }
    },
  ),
  search_fonts: query(
    'Search the local inventory. Only available families have verified rendering assets.',
    z.strictObject({
      query: z.string().max(100).optional(),
      text: name.optional(),
      available: z.boolean().optional(),
      cursor: z.int().nonnegative().optional(),
      limit: z.int().min(1).max(64).optional(),
    }),
    z.strictObject({
      items: z.array(
        z.strictObject({ family: z.string(), assets: z.array(asset), status: z.string() }),
      ),
      next: numeric.nullable(),
      total: numeric,
    }),
    (a) => searchFonts(a.query, a.cursor, a.limit, a.available ?? true, a.text),
  ),
  inspect_font: query(
    'Read pinned file provenance, metrics, features and coverage ranges.',
    z.strictObject({ asset }),
    z.strictObject({
      asset,
      family: z.string(),
      weight: numeric,
      italic: z.boolean(),
      source: z.string(),
      digest: z.string(),
      licence: z.string(),
      units: numeric,
      weightAxis: z.array(numeric).nullable(),
      metrics: z.strictObject({
        version: numeric,
        capHeight: numeric,
        xHeight: numeric,
        medianWidth: numeric,
        designer: z.string().nullable(),
        coverage: z.array(z.array(numeric)),
        features: z.array(z.string()),
      }),
    }),
    ({ asset }) => {
      const face = lookup(asset)
      const { family, weight, italic, source, digest, licence, units } = face
      return {
        asset,
        family,
        weight,
        italic,
        source,
        digest,
        licence,
        units,
        weightAxis: face.axes.wght ?? null,
        metrics: profile(face),
      }
    },
  ),
}
