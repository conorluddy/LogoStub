import { z } from 'zod'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils'
import Graphemer from 'graphemer'

const Splitter = (Graphemer as unknown as { default: typeof Graphemer }).default ?? Graphemer
const splitter = new Splitter()
export const split = (name: string) => splitter.splitGraphemes(name)
export const EM = 100000
export const limits = {
  name: 128,
  bytes: 1024,
  cells: 100,
  edits: 256,
  project: 20 * 1024 * 1024,
  sheets: 500,
  recipes: 10000,
  variants: 10000,
  replayUnits: 128000,
  pixels: 16000000,
}
export const pins = {
  engine: 1,
  renderer: 1,
  unicode: 'graphemer-1.4.0',
  shaper: 'harfbuzzjs-0.10.0',
  units: EM,
} as const
export const digest = (data: Uint8Array) => bytesToHex(sha256(data))
export function canonical(value: unknown): string {
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'string' ||
    Number.isSafeInteger(value)
  )
    return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonical(Reflect.get(value, key)))
        .join(',') +
      '}'
    )
  throw new Error('Expected fixed-point JSON')
}
export const hash = (value: unknown) => digest(utf8ToBytes(canonical(value)))
export type Code =
  | 'ASSET_MISSING'
  | 'UNSUPPORTED_TEXT'
  | 'INVALID_GEOMETRY'
  | 'INVALID_INPUT'
  | 'LOCK_CONFLICT'
  | 'STALE_REVISION'
  | 'CANCELLED'
  | 'REQUEST_CONFLICT'
  | 'NOT_FOUND'
  | 'LIMIT_EXCEEDED'
export class Problem extends Error {
  code: Code
  field: string
  constructor(code: Code, message: string, field = 'input') {
    super(message)
    this.code = code
    this.field = field
  }
}
export function requireThat(ok: unknown, code: Code, message: string, field?: string): asserts ok {
  if (!ok) throw new Problem(code, message, field)
}
export function validateName(name: string) {
  requireThat(name.trim(), 'INVALID_INPUT', 'Enter a brand name.', 'name')
  requireThat(
    name.length <= limits.bytes &&
      utf8ToBytes(name).length <= limits.bytes &&
      split(name).length <= limits.name,
    'LIMIT_EXCEEDED',
    'Use up to 128 characters and 1,024 bytes.',
    'name',
  )
  requireThat(
    /^[\p{Script=Latin}\p{M}0-9\p{P}\p{Sc}+<=>|~^\u0020]+$/u.test(name) && !/^\p{M}/u.test(name),
    'UNSUPPORTED_TEXT',
    'This pack supports Latin letters, digits and ordinary punctuation. Your text is unchanged.',
    'name',
  )
}
const id = z.string().regex(/^[0-9a-f]{64}$/)
const asset = z.string().regex(/^[a-z0-9-]{1,60}$/)
const int = z.int()
const index = int.min(0).max(limits.name)
const name = z.string().min(1).max(limits.bytes)
export const Treatment = z.enum([
  'inline',
  'capitals',
  'tight',
  'split',
  'italic',
  'initial',
  'fit',
  'stack',
  'stepped',
  'grid',
  'pairing',
  'dominant',
  'punctuation',
  'numeric',
  'inclined',
])
export const Brief = z.strictObject({
  name,
  seed: int.min(0).max(0xffffffff),
  count: int.min(1).max(limits.cells),
  boundaries: z.array(index).max(8),
  mood: z.string().max(80),
  verbatim: z.boolean(),
  algorithm: z.literal(2).optional(),
  treatment: Treatment.optional(),
  family: z.string().min(1).max(64).optional(),
  aspect: z.enum(['wide', 'square', 'any']).optional(),
  exclude: z.array(z.string().max(64)).max(32).optional(),
})
export const Run = z.strictObject({
  start: index,
  end: index,
  asset,
  digest: id,
  weight: int.min(1).max(1000),
  line: index,
  scale: int.min(10000).max(300000),
  kern: z.boolean(),
  liga: z.boolean(),
})
export const Edit = z.strictObject({
  op: z.enum(['pair', 'move', 'joinFT', 'trimF']),
  geometry: id.optional(),
  version: z.literal(1),
  boundary: index,
  delta: int.min(-50000).max(50000),
  fingerprint: id,
})
export const Composition = z.strictObject({
  source: name,
  display: z.enum(['original', 'upper', 'lower']),
  treatment: Treatment,
  version: z.literal(1),
  runs: z.array(Run).min(1).max(16),
  tracking: int.min(-9000).max(40000),
  align: z.enum(['left', 'center', 'right']),
  edits: z.array(Edit).max(limits.edits),
})
export const Recipe = Composition.extend({ id })
export const Row = z.strictObject({
  number: int.min(1).max(limits.cells),
  recipeId: id,
  score: int.min(0).max(10000),
})
export const Feedback = z.strictObject({
  sheetId: id,
  actor: z.enum(['human', 'agent']),
  viewed: z.array(id).max(100),
  selected: z.array(id).max(100),
  rejected: z.array(id).max(100),
  reset: z.boolean(),
})
export const Lock = z.strictObject({
  field: z.enum(['family', 'face', 'case', 'layout', 'segmentation', 'alignment', 'spacing']),
  reference: id,
})
export const Evolution = z.strictObject({
  votes: Feedback,
  locks: z.array(Lock).max(7),
  seed: Brief.shape.seed,
  count: Brief.shape.count,
})
export const Strategy = z.enum(['mutation', 'crossover', 'neighbour', 'layout', 'wildcard'])
const Round = Evolution.extend({
  weights: z.array(int.min(-10000).max(10000)).length(5),
  lineage: z.array(z.strictObject({ parents: z.array(id).min(1).max(2), strategy: Strategy })).max(100),
})
export type Feedback = z.infer<typeof Feedback>
export type Lock = z.infer<typeof Lock>
export type Evolution = z.infer<typeof Evolution>
export type Strategy = z.infer<typeof Strategy>
export const Sheet = z.strictObject({
  id,
  brief: Brief,
  round: Round.optional(),
  rows: z.array(Row).min(1).max(limits.cells),
  warnings: z.array(z.string().max(300)).max(32),
})
export const Glyph = z.strictObject({
  gid: int.nonnegative(),
  cluster: index,
  end: index,
  line: index,
  x: int,
  y: int,
  dx: int,
  dy: int,
  advance: int,
  path: z.string().max(100000),
  left: int,
  top: int,
  right: int,
  bottom: int,
})
export const Scene = z.strictObject({
  recipeId: id,
  source: name,
  glyphs: z.array(Glyph).max(1024),
  advance: int,
  width: int.positive(),
  height: int.positive(),
  left: int,
  top: int,
  fingerprint: id,
})
export const Frozen = z.strictObject({ version: z.literal(1), digest: id, scene: Scene })
export type Frozen = z.infer<typeof Frozen>
export const Project = z.strictObject({
  schemaVersion: z.literal(1),
  manifest: id,
  versions: z.strictObject({
    engine: int,
    renderer: int,
    unicode: z.string(),
    shaper: z.string(),
    units: int,
  }),
  assets: z
    .array(
      z.strictObject({
        asset,
        digest: id,
        family: z.string(),
        source: z.string(),
        licence: z.string(),
        noticeDigest: id,
      }),
    )
    .max(500),
  projectId: id,
  revision: int.nonnegative(),
  sheets: z.array(Sheet).min(1).max(limits.sheets),
  recipes: z.array(Recipe).min(1).max(limits.recipes),
  favourites: z.array(id).max(limits.recipes),
  proofs: z.array(Frozen).min(1).max(100).optional(),
  feedback: z.array(Feedback).max(1000).optional(),
  variants: z.array(z.strictObject({ parent: id, child: id })).max(limits.variants),
})
export const Design = z.strictObject({
  kind: z.literal('wordmark-design'),
  schemaVersion: z.literal(1),
  manifest: id,
  versions: Project.shape.versions,
  assets: Project.shape.assets,
  recipe: Recipe,
  proof: Frozen.optional(),
})
export type Design = z.infer<typeof Design>
export const schemas = { Brief, Recipe, Scene, Sheet, Project, Design, Evolution }
export type Brief = z.infer<typeof Brief>
export type Run = z.infer<typeof Run>
export type Composition = z.infer<typeof Composition>
export type Recipe = z.infer<typeof Recipe>
export type Scene = z.infer<typeof Scene>
export type Glyph = z.infer<typeof Glyph>
export type Sheet = z.infer<typeof Sheet>
export type Project = z.infer<typeof Project>
export type Treatment = z.infer<typeof Treatment>
export type Edit = z.infer<typeof Edit>
