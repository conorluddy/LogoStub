import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtemp, readFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openProject } from '../packages/engine/project.ts'
import { example } from '../packages/engine/generate.ts'
import { resolve } from '../packages/engine/compose.ts'
import { nodeShape } from '../apps/cli/runtime.ts'
import { render } from '../packages/render/index.ts'

test('real MCP discovery, replay, file restrictions, stale and duplicate writes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wordmark-'))
  const client = new Client({ name: 'wordmark-test', version: '1' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['apps/mcp/server.ts'],
    env: { WORDMARK_PROJECT_ROOT: root },
  })
  try {
    await client.connect(transport)
    const { tools } = await client.listTools()
    assert.equal(tools.length, 18)
    assert.ok(tools.every((t) => t.outputSchema))
    async function call(name: string, args: Record<string, unknown>, fail = false) {
      const r = await client.callTool({ name, arguments: args })
      assert.equal(Boolean(r.isError), fail, JSON.stringify(r.content).slice(0, 200))
      return fail ? JSON.parse((r.content as { text: string }[])[0].text) : r.structuredContent
    }
    assert.equal((await call('inspect_font', { asset: 'space-bold' })).units, 1000)
    assert.equal((await call('search_fonts', { query: 'Fraunces' })).total, 1)
    assert.deepEqual((await call('analyse_brand', { name: 'Sunsetlab' })).suggested, [3, 6])
    assert.equal(
      (await call('list_treatments', { name: 'Northstar', asset: 'dm' })).treatments.length,
      15,
    )
    const { projectId } = await call('open_project', {})
    const { seed, count, ...brief } = example
    const args = { projectId, expectedRevision: 0, requestId: '1', brief, seed, count }
    const generated = await call('generate_contact_sheet', args)
    assert.equal(generated.revision, 1)
    assert.deepEqual(await call('generate_contact_sheet', args), generated)
    assert.equal(
      (await call('generate_contact_sheet', { ...args, seed: 42 }, true)).code,
      'REQUEST_CONFLICT',
    )
    assert.equal(
      (await call('generate_contact_sheet', { ...args, requestId: '2' }, true)).code,
      'STALE_REVISION',
    )
    const preview = await client.callTool({ name: 'render_preview', arguments: { projectId } })
    assert.equal((preview.content as { type: string }[])[1].type, 'image')
    assert.deepEqual((preview.structuredContent as { rows: unknown }).rows, generated.rows)
    const parentId = generated.rows[0].recipeId
    const changes = { projectId, parentId, expectedRevision: 1, requestId: '3', trackingDeltaEm: 0.01 }
    const edited = await call('compose_wordmark', changes)
    assert.equal(edited.revision, 2)
    const save = { projectId, expectedRevision: 2, requestId: '4', filename: 'new.json' }
    await call('save_project', save)
    const saved = openProject(JSON.parse(await readFile(join(root, 'new.json'), 'utf8')))
    const svg = render(await resolve(saved.recipes.at(-1)!, nodeShape))
    assert.equal((await call('export_wordmark', { projectId, recipeId: edited.recipeId })).svg, svg)
    await call('save_project', { ...save, requestId: '5' }, true)
    await call('save_project', { ...save, requestId: '6', filename: '../unsafe.json' }, true)
    await symlink(join(root, 'new.json'), join(root, 'link.json'))
    await call('open_project', { filename: 'link.json' }, true)
    assert.equal((await call('open_project', { filename: 'new.json' })).revision, 2)
  } finally {
    await client.close()
    await rm(root, { force: true, recursive: true })
  }
})

test('MCP edits stay tied to the exact preview and source proof', async () => {
  const client = new Client({ name: 'wordmark-refine', version: '1' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['apps/mcp/server.ts'],
  })
  try {
    await client.connect(transport)
    async function call(name: string, args: Record<string, unknown>, fail = false) {
      const r = await client.callTool({ name, arguments: args })
      assert.equal(Boolean(r.isError), fail, JSON.stringify(r.content).slice(0, 200))
      if (name === 'render_comparison' || (!fail && args.preview))
        assert.equal((r.content as { type: string }[])[1].type, 'image')
      return fail ? JSON.parse((r.content as { text: string }[])[0].text) : r.structuredContent
    }
    const { projectId } = await call('open_project', {})
    const { recipeId } = await call('compose_wordmark', {
      projectId,
      expectedRevision: 0,
      requestId: 'base',
      source: 'Afterset',
      display: 'upper',
      asset: 'space-bold',
    })
    const glyph = await call('inspect_glyph', { projectId, recipeId, index: 1 })
    assert.equal(glyph.glyph.cluster, 1)
    assert.equal(glyph.glyph.path, undefined)
    const { fingerprint } = glyph
    const gap = await call('measure_pair', { projectId, recipeId, boundary: 2 })
    assert.ok(gap.samples > 0)
    const a = {
      projectId,
      recipeId,
      expectedRevision: 1,
      requestId: 'pair',
      fingerprint,
      operation: { op: 'aftersetSpacing' },
    }
    assert.equal(
      (await call('modify_wordmark', { ...a, fingerprint: '0'.repeat(64) }, true)).code,
      'LOCK_CONFLICT',
    )
    const spaced = await call('modify_wordmark', a)
    assert.equal(spaced.width, 444400)
    const { options } = await call('detect_opportunities', { projectId, recipeId: spaced.recipeId })
    const op = {
      op: 'joinFT',
      geometry: options[0].geometry,
      boundary: 2,
      experimental: true,
      amountEm: 0.328,
    }
    const join = {
      ...a,
      requestId: 'join',
      expectedRevision: 2,
      recipeId: spaced.recipeId,
      operation: op,
    }
    assert.equal((await call('modify_wordmark', join, true)).code, 'INVALID_GEOMETRY')
    const proposed = await call('modify_wordmark', { ...join, preview: true, requestId: 'preview' })
    assert.equal(proposed.width, 425700)
    assert.equal(proposed.revision, 2)
    const joined = await call('modify_wordmark', { ...join, previewId: proposed.recipeId })
    assert.equal(joined.revision, 3)
    assert.equal(joined.glyphCount, 7)
    const pair = await call('inspect_glyph', {
      projectId,
      recipeId: joined.recipeId,
      index: 1,
      outline: true,
    })
    assert.equal(pair.glyph.end, 3)
    assert.equal(pair.contours, 1)
    const recipeIds = [recipeId, spaced.recipeId, joined.recipeId]
    const compare = await call('render_comparison', { projectId, recipeIds })
    assert.deepEqual(
      compare.designs.map((d: { width: number }) => d.width),
      [464800, 444400, 425700],
    )
    const p = openProject(
      (await call('save_project', { projectId, requestId: 'save', expectedRevision: 3 })).project,
    )
    const exported = await call('export_wordmark', {
      projectId,
      recipeId: joined.recipeId,
      format: 'design',
    })
    const opened = await call('open_project', { design: exported.design })
    assert.equal(opened.readOnly, false)
    const frozen = await call('open_project', {
      design: { ...exported.design, manifest: '0'.repeat(64) },
    })
    assert.equal(frozen.readOnly, true)
    assert.deepEqual(frozen.proofIds, [joined.recipeId])
    const meta = { projectId: frozen.projectId, recipeId: joined.recipeId }
    const compact = await call('export_wordmark', { ...meta, format: 'optimised' })
    assert.doesNotMatch(compact.svg, /transform=/)
    assert.equal((await call('export_wordmark', { ...meta, format: 'png', width: 400 })).width, 400)
    assert.equal(
      (await call('export_wordmark', { ...meta, format: 'png', width: 16000 }, true)).code,
      'LIMIT_EXCEEDED',
    )
    assert.equal(
      (
        await call(
          'save_project',
          { projectId: frozen.projectId, expectedRevision: 0, requestId: 'save' },
          true,
        )
      ).code,
      'ASSET_MISSING',
    )
    const { pdfBase64 } = await call('export_wordmark', {
      projectId,
      sheetId: p.sheets[0].id,
      format: 'pdf',
    })
    assert.ok(Buffer.from(pdfBase64, 'base64').toString('ascii').startsWith('%PDF-'))
    assert.equal(p.variants.length, 2)
    assert.equal(p.sheets[0].rows.length, 1)
  } finally {
    await client.close()
  }
})
