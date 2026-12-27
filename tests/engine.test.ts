import test from 'node:test'
import assert from 'node:assert/strict'
import { nodeShape } from '../apps/cli/runtime.ts'
import { lookup, verified } from '../packages/catalogue/index.ts'
import { readFile } from 'node:fs/promises'
import { hash, validateName } from '../packages/contracts/index.ts'
test('immutable font resolver', async () => {
  const face = lookup('space-bold')
  const bytes = await readFile('fixtures/v1/fonts/space-bold.ttf')
  const resolve = verified(async () => bytes)
  bytes[0] ^= 1
  await assert.rejects(resolve(face), { code: 'ASSET_MISSING' })
  bytes[0] ^= 1
  await resolve(face)
  await assert.rejects(nodeShape({ asset: 'space-bold', text: '🌳' }), { code: 'UNSUPPORTED_TEXT' })
})
test('identity and input limits', () => {
  assert.equal(hash({ b: 10, a: 'é' }), hash({ a: 'é', b: 10 }))
  assert.throws(() => hash(2.5))
  for (const s of ['  ', 'x'.repeat(129), '👀']) assert.throws(() => validateName(s))
})

import { compose, resolve, revise } from '../packages/engine/compose.ts'
import { generate, example } from '../packages/engine/generate.ts'
import { openProject, appendSheet, parseFile, favourite } from '../packages/engine/project.ts'
import { render } from '../packages/render/index.ts'
import { Scene } from '../packages/contracts/index.ts'

test('Afterset reference reproduces native and optically spaced ink widths', async () => {
  const recipe = compose({ source: 'Afterset', display: 'upper', asset: 'space-bold' })
  const scene = await resolve(recipe, nodeShape)
  assert.equal(scene.width, 464800)
  const edits = [-33, -19, -38, -32, -31, -32, -19].map((delta, n) => ({
    version: 1 as const,
    op: 'pair' as const,
    delta: delta * 100,
    boundary: n + 1,
    fingerprint: scene.fingerprint,
  }))
  const changed = await resolve(revise(recipe, { edits }), nodeShape)
  assert.equal(changed.width, 444400)
  assert.equal(changed.glyphs[2].x - changed.glyphs[1].x, 51500)
  assert.equal(
    (await resolve(revise(recipe, { edits: edits.slice(0, 1) }), nodeShape)).advance,
    scene.advance - 3300,
  )
  await assert.rejects(resolve(revise(recipe, { display: 'lower', edits }), nodeShape), {
    code: 'LOCK_CONFLICT',
  })
})
test('replay the reviewed project and compare canonical scene and SVG', async () => {
  const p = parseFile(await readFile('fixtures/proofs/project.json', 'utf8'))
  const scene = await resolve(p.recipes[0], nodeShape)
  assert.deepEqual(Scene.parse(scene), JSON.parse(await readFile('fixtures/proofs/scene.json', 'utf8')))
  assert.equal(render(scene), await readFile('fixtures/proofs/first.svg', 'utf8'))
  const { sheet, recipes } = await generate(example, { shape: nodeShape })
  assert.deepEqual(appendSheet(undefined, sheet, recipes), p)
  assert.equal(sheet.rows.length, 16)
  assert.equal(new Set(recipes.map((r) => r.treatment)).size, 4)
  assert.deepEqual(openProject(favourite(p, p.recipes[0].id)).favourites, [p.recipes[0].id])
  const bad = structuredClone(p)
  bad.recipes[0].tracking = 2000
  assert.throws(() => openProject(bad))
  assert.throws(() => openProject({ ...p, schemaVersion: 9 }))
  assert.throws(() => parseFile('broken'))
})
test('abort generation, exhaust constraints and reject unconfirmed breaks', async () => {
  const c = new AbortController()
  await assert.rejects(
    generate(example, { shape: nodeShape, signal: c.signal, progress: () => c.abort() }),
    { code: 'CANCELLED' },
  )
  assert.throws(() => compose({ source: 'Afterset', treatment: 'stack', asset: 'space' }), {
    code: 'LOCK_CONFLICT',
  })
  const g = await generate({ ...example, count: 100, verbatim: true }, { shape: nodeShape })
  assert.ok(g.recipes.length < 100 && g.sheet.warnings.length)
  assert.ok(g.recipes.every((r) => r.treatment === 'inline' && r.display === 'original'))
})
