import { designFile, parsePortable, readPortable, serialize } from '../../packages/engine/portable.ts'
import { freeze } from '../../packages/engine/frozen.ts'
import { sheetPdf } from '../../packages/render/pdf.ts'
import { labels } from '../../packages/engine/registry.ts'
import type { Scene } from '../../packages/contracts/index.ts'
import { refinement, modify } from './refinement.ts'
import { comparison } from '../../packages/render/comparison.ts'
import { boundaries, measureAt } from '../../packages/engine/refine.ts'
import { opportunities } from '../../packages/geometry/lettering.ts'
import { Feedback, Evolution } from '../../packages/contracts/index.ts'
import { recordFeedback } from '../../packages/engine/feedback.ts'
import { evolve } from '../../packages/engine/evolve.ts'
import { discovery } from './discover.ts'
import { evaluate } from '../../packages/engine/ranking.ts'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { Resvg } from '@resvg/resvg-js'
import { fileURLToPath } from 'node:url'
import { setImmediate as yieldTask } from 'node:timers/promises'
import {
  Brief,
  Design,
  Composition,
  Project,
  Recipe,
  Row,
  Problem,
  hash,
  limits,
  requireThat,
} from '../../packages/contracts/index.ts'
import { lookup, manifest } from '../../packages/catalogue/index.ts'
import { compose, resolve, revise } from '../../packages/engine/compose.ts'
import { generate, checkCancelled } from '../../packages/engine/generate.ts'
import { addDesign, appendSheet, addVariant } from '../../packages/engine/project.ts'
import { dimensions, proof, render } from '../../packages/render/index.ts'
import { nodeShape } from '../cli/runtime.ts'
import { readProject, writeProject } from './files.ts'

const id = Recipe.shape.id,
  filename = z.string().max(120),
  revision = z.int().nonnegative()
const mutation = { expectedRevision: revision, requestId: z.string().min(1).max(128) }
const common = { projectId: id, revision, manifest: id }
const sheetResult = {
  ...common,
  sheetId: id,
  seed: Brief.shape.seed,
  rows: z.array(Row),
  warnings: z.array(z.string()),
}
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const tools = {
  ...discovery,
  ...refinement,
  record_feedback: {
    description:
      'Record only reviewed IDs from a single sheet as agent feedback. Favourites are independent.',
    input: z.strictObject({ ...mutation, projectId: id, votes: Feedback.omit({ actor: true }) }),
    output: z.strictObject({ ...common, selected: z.int(), rejected: z.int() }),
  },
  evolve_sheet: {
    description:
      'Generate descendants using recorded agent votes. Lock fields to a selected recipe. The parent sheet is unchanged.',
    input: z.strictObject({
      ...mutation,
      projectId: id,
      sheetId: id,
      ...Evolution.omit({ votes: true }).shape,
    }),
    output: z.strictObject(sheetResult),
  },
  evaluate_wordmark: {
    description:
      'Return dimensions in ticks and the design score before seed and diversity adjustments.',
    input: z.strictObject({ projectId: id, recipeId: id, sheetId: id.optional() }),
    output: z.strictObject({
      ...common,
      recipeId: id,
      width: z.int(),
      height: z.int(),
      score: z.int(),
      fit: z.int(),
      balance: z.int(),
      legibility: z.int(),
      suitability: z.int(),
    }),
  },
  open_project: {
    description:
      'Open a project, a design or an authorised JSON filename. Omit all to start empty. A missing pack with frozen proofs opens read-only.',
    input: z.strictObject({
      project: Project.optional(),
      design: Design.optional(),
      filename: filename.optional(),
    }),
    output: z.strictObject({
      ...common,
      sheets: z.array(id),
      readOnly: z.boolean(),
      proofIds: z.array(id),
      favourites: z.array(id),
      capabilities: z.array(z.string()),
      warnings: z.array(z.string()),
    }),
  },
  save_project: {
    description:
      'Download the current project inline, or create a new filename under the configured root. Never overwrites.',
    input: z.strictObject({
      ...mutation,
      projectId: id,
      filename: filename.optional(),
      proofSheetId: id.optional(),
    }),
    output: z.strictObject({ ...common, project: Project.optional(), filename: filename.optional() }),
  },
  generate_contact_sheet: {
    description:
      'Create a numbered sheet. Set brief.algorithm to 2 for the full treatment registry. Approve source grapheme breaks explicitly using boundaries. Use a new requestId per mutation.',
    input: z.strictObject({
      ...mutation,
      projectId: id,
      brief: Brief.omit({ seed: true, count: true }).partial({
        mood: true,
        verbatim: true,
        boundaries: true,
      }),
      seed: Brief.shape.seed,
      count: Brief.shape.count,
    }),
    output: z.strictObject(sheetResult),
  },
  compose_wordmark: {
    description:
      'Add a child of parentId using trackingDeltaEm, or supply source and asset for an explicit design. The parent stays unchanged.',
    input: z.strictObject({
      ...mutation,
      projectId: id,
      parentId: id.optional(),
      trackingDeltaEm: z.number().min(-0.09).max(0.4).optional(),
      source: Brief.shape.name.optional(),
      asset: z.string().max(60).optional(),
      treatment: Composition.shape.treatment.optional(),
      display: Composition.shape.display.optional(),
      boundaries: Brief.shape.boundaries.optional(),
      weight: z.int().min(1).max(1000).optional(),
      secondary: z.string().max(60).optional(),
      align: Composition.shape.align.optional(),
    }),
    output: z.strictObject({
      ...common,
      recipeId: id,
      trackingTicks: z.int(),
      family: z.string(),
      width: z.int(),
    }),
  },
  render_preview: {
    description:
      'Render a numbered PNG and ID map for a saved sheet, or a single recipeId with measurements.',
    input: z.strictObject({ projectId: id, sheetId: id.optional(), recipeId: id.optional() }),
    output: z.strictObject({
      ...common,
      sheetId: id.optional(),
      rows: z.array(Row).optional(),
      recipe: Recipe.optional(),
      width: z.int().optional(),
      height: z.int().optional(),
    }),
  },
  export_wordmark: {
    description:
      'Return editable svg, optimised SVG, png image block, or design JSON with a frozen proof by recipeId. For a numbered vector pdf, specify sheetId instead. Padding is a fraction of ink height. Omit paper for transparency.',
    input: z.strictObject({
      projectId: id,
      recipeId: id.optional(),
      sheetId: id.optional(),
      format: z.enum(['svg', 'optimised', 'png', 'design', 'pdf']).optional(),
      width: z.int().min(1).max(16000).optional(),
      ink: colour.optional(),
      paper: colour.optional(),
      padding: z.number().min(0).max(1).optional(),
      captions: z.boolean().optional(),
    }),
    output: z.strictObject({
      ...common,
      recipeId: id.optional(),
      sheetId: id.optional(),
      svg: z.string().optional(),
      width: z.int().optional(),
      height: z.int().optional(),
      design: Design.optional(),
      pdfBase64: z.string().optional(),
    }),
  },
}
type Name = keyof typeof tools
type Args<K extends Name> = z.infer<(typeof tools)[K]['input']>
const server = new Server(
  { name: 'logostub', version: '1.0.0' },
  { capabilities: { tools: {} } },
)
const schema = (s: z.ZodObject) => z.toJSONSchema(s, { target: 'draft-7' }) as { type: 'object' }
server.setRequestHandler(ListToolsRequestSchema, () => ({
  tools: Object.entries(tools).map(([name, t]) => ({
    name,
    description: t.description,
    inputSchema: schema(t.input),
    outputSchema: schema(t.output),
  })),
}))
type Session = {
  head?: Project
  frozen?: Scene[]
  receipts: Map<string, { key: string; result: CallToolResult }>
}
const sessions = new Map<string, Session>()
const png = (svg: string) =>
  new Resvg(svg, {
    font: {
      loadSystemFonts: false,
      fontFiles: [fileURLToPath(new URL('../../fixtures/v1/fonts/dm.ttf', import.meta.url))],
      defaultFontFamily: 'DM Mono',
    },
  })
    .render()
    .asPng()
    .toString('base64')
const getRecipe = (p: Project, id: string) => {
  const r = p.recipes.find((r) => r.id === id)
  requireThat(r, 'NOT_FOUND', 'Choose a recipe ID in the current project.', 'recipeId')
  return r
}
async function call(name: Name, raw: unknown, signal: AbortSignal): Promise<CallToolResult> {
  const args = tools[name].input.parse(raw)
  const ctx = { shape: nodeShape, signal, yieldTask }
  const result = (data: Record<string, unknown>, image?: string): CallToolResult => {
    const structuredContent = tools[name].output.parse(data)
    const content: CallToolResult['content'] = [
      { type: 'text', text: JSON.stringify(structuredContent) },
    ]
    if (image) content.push({ type: 'image', mimeType: 'image/png', data: image })
    return { content, structuredContent }
  }
  checkCancelled(ctx)
  if (Object.hasOwn(discovery, name))
    return result(discovery[name as keyof typeof discovery].execute(args))
  if (name === 'open_project') {
    const { project, design, filename } = args as Args<'open_project'>
    requireThat(
      [project, design, filename].filter((v) => v !== undefined).length <= 1,
      'INVALID_INPUT',
      'Provide only a project, design or filename.',
    )
    const file =
      filename !== undefined
        ? parsePortable(readProject(filename))
        : project || design
          ? readPortable(project ?? design)
          : undefined
    let p = file?.kind === 'editable' ? file.project : undefined
    let reason = file?.kind === 'proof' ? file.reason : undefined
    if (p) {
      const proofs = new Map(file!.proofs.map((s) => [s.recipeId, s]))
      try {
        for (const [index, r] of p.recipes.entries()) {
          if (index % 16 === 0) {
            await yieldTask()
            checkCancelled(ctx)
          }
          const s = await resolve(r, nodeShape)
          if (proofs.has(r.id))
            requireThat(
              hash(s) === hash(proofs.get(r.id)),
              'INVALID_GEOMETRY',
              'The frozen proof differs from its editable design.',
            )
        }
      } catch (e) {
        if (!(e instanceof Problem) || e.code !== 'ASSET_MISSING' || !proofs.size) throw e
        p = undefined
        reason = e.message
      }
    }
    if (p)
      requireThat(
        Buffer.byteLength(JSON.stringify(p)) <= limits.project,
        'LIMIT_EXCEEDED',
        'Project too large.',
      )
    const projectId = hash({ id: p?.projectId ?? 'empty', session: sessions.size })
    requireThat(
      sessions.size < 32,
      'LIMIT_EXCEEDED',
      'Open project limit reached. Restart the session.',
    )
    sessions.set(projectId, { head: p, frozen: reason ? file?.proofs : undefined, receipts: new Map() })
    return result({
      projectId,
      manifest,
      revision: p?.revision ?? 0,
      sheets: p?.sheets.map((s) => s.id) ?? [],
      favourites: p?.favourites ?? [],
      readOnly: !!reason,
      proofIds: file?.proofs.map((s) => s.recipeId) ?? [],
      capabilities: reason ? ['render_preview', 'export_wordmark'] : Object.keys(tools),
      warnings: reason
        ? [reason + ' Read-only. Specify one of the returned proofIds as recipeId.']
        : [],
    })
  }
  requireThat('projectId' in args, 'INVALID_INPUT', 'Open a project first.')
  const { projectId } = args
  const session = sessions.get(projectId)
  requireThat(session, 'NOT_FOUND', 'Open the project in this session first.')
  const p = session.head
  const base = { projectId, manifest, revision: p?.revision ?? 0 }
  async function resolveSheet(p: Project, id?: string) {
    const sheet = id ? p.sheets.find((s) => s.id === id) : p.sheets.at(-1)
    requireThat(sheet, 'NOT_FOUND', 'Choose an existing sheet.')
    const scenes: Scene[] = [],
      captions: string[] = []
    for (const [index, row] of sheet.rows.entries()) {
      if (index % 8 === 0) {
        await yieldTask()
        checkCancelled(ctx)
      }
      const r = getRecipe(p, row.recipeId)
      scenes.push(await resolve(r, nodeShape))
      captions.push(lookup(r.runs[0].asset).family + '  /  ' + labels[r.treatment])
    }
    return { sheet, scenes, captions }
  }
  if (name === 'export_wordmark') {
    const a = args as Args<'export_wordmark'>
    if (a.format === 'pdf') {
      requireThat(
        p && a.sheetId && !a.recipeId,
        'INVALID_INPUT',
        'Supply an editable project and a single sheetId.',
      )
      const { sheet, scenes, captions } = await resolveSheet(p, a.sheetId)
      const pdf = sheetPdf(sheet, scenes, a.captions === false ? undefined : captions)
      requireThat(
        pdf.length <= limits.project,
        'LIMIT_EXCEEDED',
        'Choose a smaller sheet for inline export.',
      )
      return result({ ...base, sheetId: sheet.id, pdfBase64: Buffer.from(pdf).toString('base64') })
    }
    requireThat(a.recipeId && !a.sheetId, 'INVALID_INPUT', 'Supply a single recipeId.')
    const recipe = p ? getRecipe(p, a.recipeId) : undefined
    const s = recipe
      ? await resolve(recipe, nodeShape)
      : session.frozen?.find((o) => o.recipeId === a.recipeId)
    requireThat(s, 'NOT_FOUND', 'Choose a saved design or frozen proof.')
    const meta = { ...base, recipeId: s.recipeId }
    if (a.format === 'design') {
      requireThat(recipe, 'ASSET_MISSING', 'A frozen proof cannot be edited.')
      return result({ ...meta, design: designFile(recipe, s) })
    }
    const settings = {
      ink: a.ink,
      paper: a.paper,
      width: a.width,
      padding: a.padding,
      optimised: a.format === 'optimised',
    }
    const { width, height } = dimensions(s, settings, a.format === 'png')
    const svg = render(s, settings)
    if (a.format === 'png') return result({ ...meta, width, height }, png(svg))
    return result({ ...meta, svg })
  }
  if (session.frozen) {
    requireThat(
      name === 'render_preview',
      'ASSET_MISSING',
      'Read-only proof. Restore the original pack to resume editing.',
    )
    const { recipeId } = args as Args<'render_preview'>
    const s = session.frozen.find((scene) => scene.recipeId === recipeId)
    requireThat(s, 'NOT_FOUND', 'Use a proof ID from open_project.')
    return result(
      { ...base, width: s.width, height: s.height },
      png(render(s, { width: 480, padding: 0.15, paper: '#ffffff' })),
    )
  }
  if ('requestId' in args) {
    const key = hash(JSON.stringify([name, args]))
    const previous = session.receipts.get(args.requestId)
    if (previous) {
      requireThat(
        key === previous.key,
        'REQUEST_CONFLICT',
        'Reuse a request ID only for the identical request.',
        'requestId',
      )
      return previous.result
    }
    requireThat(
      args.expectedRevision === base.revision,
      'STALE_REVISION',
      'Current revision is ' + base.revision + '. Reload or branch before writing.',
      'expectedRevision',
    )
    requireThat(session.receipts.size < 1024, 'LIMIT_EXCEEDED', 'Save and reopen this session.')
    let next = p
    let data: Record<string, unknown>
    let write: undefined | (() => void)
    let previewImage: string | undefined
    if (name === 'modify_wordmark') {
      requireThat(p, 'NOT_FOUND', 'Open a design to modify first.')
      const a = args as Args<'modify_wordmark'>
      const parent = getRecipe(p, a.recipeId)
      const before = await resolve(parent, nodeShape)
      const recipe = modify(parent, before, a)
      const scene = await resolve(recipe, nodeShape)
      if (!a.preview) next = addVariant(p, parent.id, recipe)
      else previewImage = png(comparison([before, scene]))
      data = {
        parentId: parent.id,
        recipeId: recipe.id,
        preview: !!a.preview,
        fingerprint: scene.fingerprint,
        width: scene.width,
        deltaWidth: scene.width - before.width,
        advance: scene.advance,
        glyphCount: scene.glyphs.length,
      }
    } else if (name === 'record_feedback') {
      requireThat(p, 'NOT_FOUND', 'Generate a sheet first.')
      const { votes } = args as Args<'record_feedback'>
      next = recordFeedback(p, { ...votes, actor: 'agent' })
      data = { selected: votes.selected.length, rejected: votes.rejected.length }
    } else if (name === 'evolve_sheet') {
      requireThat(p, 'NOT_FOUND', 'Generate a sheet first.')
      const { sheetId: source, locks, seed, count } = args as Args<'evolve_sheet'>
      const votes = p.feedback?.find((f) => f.sheetId === source && f.actor === 'agent')
      requireThat(votes, 'INVALID_INPUT', 'Review and record choices on this sheet first.')
      const g = await evolve(p, { votes, locks, seed, count }, ctx)
      next = appendSheet(p, g.sheet, g.recipes)
      data = { sheetId: g.sheet.id, seed, rows: g.sheet.rows, warnings: g.sheet.warnings }
    } else if (name === 'generate_contact_sheet') {
      const a = args as Args<'generate_contact_sheet'>
      const generated = await generate(
        { mood: '', boundaries: [], verbatim: false, ...a.brief, seed: a.seed, count: a.count },
        ctx,
      )
      next = appendSheet(p, generated.sheet, generated.recipes)
      const { id: sheetId, rows, warnings } = generated.sheet
      data = { sheetId, seed: a.seed, rows, warnings }
    } else if (name === 'compose_wordmark') {
      const a = args as Args<'compose_wordmark'>
      const delta = Math.round((a.trackingDeltaEm ?? 0) * 100000)
      let r: Recipe
      if (a.parentId) {
        requireThat(p, 'NOT_FOUND', 'Open the parent project first.')
        requireThat(
          !a.source &&
            !a.asset &&
            !a.display &&
            !a.treatment &&
            !a.boundaries &&
            !a.weight &&
            !a.secondary &&
            !a.align,
          'LOCK_CONFLICT',
          'Only tracking can change on a pinned revision.',
        )
        const original = getRecipe(p, a.parentId)
        requireThat(
          !original.edits.some((e) => e.op === 'joinFT'),
          'LOCK_CONFLICT',
          'Undo the join before adjusting tracking.',
        )
        r = revise(original, { tracking: original.tracking + delta })
      } else {
        requireThat(a.source && a.asset, 'INVALID_INPUT', 'Specify a parent ID or source and asset.')
        r = compose({
          source: a.source,
          asset: a.asset,
          display: a.display,
          weight: a.weight,
          secondary: a.secondary,
          align: a.align,
          treatment: a.treatment,
          boundaries: a.boundaries,
          tracking: a.trackingDeltaEm === undefined ? undefined : delta,
        })
      }
      const s = await resolve(r, nodeShape)
      next = a.parentId ? addVariant(p!, a.parentId, r) : addDesign(p, r)
      data = {
        recipeId: r.id,
        family: lookup(r.runs[0].asset).family,
        width: s.width,
        trackingTicks: r.tracking,
      }
    } else {
      requireThat(p, 'NOT_FOUND', 'There is no project to save yet.')
      const { filename, proofSheetId } = args as Args<'save_project'>
      const copy = proofSheetId
        ? { ...p, proofs: (await resolveSheet(p, proofSheetId)).scenes.map(freeze) }
        : p
      const body = serialize(copy)
      if (filename !== undefined) write = () => writeProject(filename, body)
      data = filename !== undefined ? { filename } : { project: copy }
    }
    requireThat(
      next && Buffer.byteLength(JSON.stringify(next)) <= limits.project,
      'LIMIT_EXCEEDED',
      'Project is too large to save.',
    )
    await yieldTask()
    checkCancelled(ctx)
    if (session.receipts.has(args.requestId)) return call(name, raw, signal)
    requireThat(
      p === session.head,
      'STALE_REVISION',
      'Reload before writing. Another edit completed first.',
    )
    const reply = result({ ...base, revision: next.revision, ...data }, previewImage)
    write?.()
    session.head = next
    session.receipts.set(args.requestId, { key, result: reply })
    return reply
  }
  requireThat(p, 'NOT_FOUND', 'Generate a sheet first.')
  if ('recipeIds' in args) {
    const scenes = []
    for (const id of args.recipeIds) {
      checkCancelled(ctx)
      scenes.push(await resolve(getRecipe(p, id), nodeShape))
    }
    const widths = args.widths ?? [180, 120, 84]
    return result(
      {
        ...base,
        widths,
        designs: scenes.map(({ recipeId, width, height }) => ({ recipeId, width, height })),
      },
      png(comparison(scenes, widths, args.equalHeight)),
    )
  }
  if (args.recipeId) {
    const recipe = getRecipe(p, args.recipeId)
    const s = await resolve(recipe, nodeShape)
    const meta = { ...base, recipeId: recipe.id, fingerprint: s.fingerprint }
    if (name === 'inspect_glyph') {
      const { index, outline } = args as Args<'inspect_glyph'>
      requireThat(s.glyphs[index], 'NOT_FOUND', 'Choose a valid glyph index.', 'index')
      const { path, ...glyph } = s.glyphs[index]
      return result({
        ...meta,
        index,
        count: s.glyphs.length,
        glyph: outline ? s.glyphs[index] : glyph,
        contours: path.split('Z').length - 1,
        boundaries: boundaries(s).map((b) => b.boundary),
      })
    }
    if (name === 'measure_pair') {
      const { boundary } = args as Args<'measure_pair'>
      return result({ ...meta, boundary, ...measureAt(s, boundary) })
    }
    if (name === 'detect_opportunities') {
      const options = opportunities(recipe, s)
      return result({
        ...meta,
        options,
        warnings: options.length
          ? []
          : [
              'Choose adjacent uppercase FT in the static Space Grotesk Bold face on one straight baseline.',
            ],
      })
    }
    if (name === 'evaluate_wordmark') {
      const sid = (args as Args<'evaluate_wordmark'>).sheetId
      const origin = sid
        ? p.sheets.find((s) => s.id === sid)
        : (p.sheets.find((s) => s.rows.some((r) => r.recipeId === recipe.id)) ?? p.sheets.at(-1))
      requireThat(origin, 'NOT_FOUND', 'Choose a valid sheet.')
      return result({
        ...base,
        recipeId: recipe.id,
        width: s.width,
        height: s.height,
        ...evaluate(recipe, s, origin.brief),
      })
    }
    const width = Math.min(1000, Math.max(1, Math.floor((1000 * s.width) / s.height)))
    return result(
      { ...base, recipe, width: s.width, height: s.height },
      png(render(s, { width, padding: 0.15, paper: '#ffffff' })),
    )
  }
  const a = args as Args<'render_preview'>
  const { sheet, scenes } = await resolveSheet(p, a.sheetId)
  return result(
    { ...base, sheetId: sheet.id, rows: sheet.rows },
    png(
      proof(
        scenes,
        sheet.rows.map((r) => r.number),
        sheet.rows.length > 36 ? 8 : 4,
      ),
    ),
  )
}
server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
  try {
    requireThat(Object.hasOwn(tools, params.name), 'INVALID_INPUT', 'Unknown tool.')
    return await call(params.name as Name, params.arguments ?? {}, signal)
  } catch (error) {
    const problem =
      error instanceof Problem
        ? error
        : error instanceof z.ZodError
          ? new Problem(
              'INVALID_INPUT',
              'Check the tool fields and pinned project schema.',
              error.issues[0]?.path.join('.'),
            )
          : new Problem(
              'INVALID_INPUT',
              'Could not read or create this file. Check the configured directory and choose an unused filename.',
            )
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({ code: problem.code, field: problem.field, message: problem.message }),
        },
      ],
    }
  }
})
await server.connect(
  new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: limits.project + 65536 }),
)
