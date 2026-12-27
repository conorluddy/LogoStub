import test from 'node:test'
import assert from 'node:assert/strict'
import { Resvg } from '@resvg/resvg-js'
import { mkdir, writeFile } from 'node:fs/promises'
import { compose, resolve, revise } from '../packages/engine/compose.ts'
import {
  aftersetSpacing,
  boundaries,
  editAt,
  measureAt,
  nativeSpacing,
  spacingOptions,
  undo,
} from '../packages/engine/refine.ts'
import { opportunities, spans } from '../packages/geometry/lettering.ts'
import { comparison } from '../packages/render/comparison.ts'
import { nodeShape } from '../apps/cli/runtime.ts'
import type { Recipe, Scene } from '../packages/contracts/index.ts'
const base = compose({ source: 'Afterset', display: 'upper', asset: 'space-bold' })
const proof = (r: Recipe) => resolve(r, nodeShape)
const gap = (s: Scene, a: number, b: number) => s.glyphs[b].x - s.glyphs[a].x
test('independent pairs, cluster moves and path-exact native recovery', async () => {
  const s = await proof(base)
  const pair = editAt(base, s, 'pair', 2, -500)
  const adj = await proof(pair)
  const move = await proof(editAt(base, s, 'move', 2, -500))
  assert.equal(adj.advance, s.advance - 500)
  assert.equal(move.advance, s.advance)
  for (const scene of [adj, move]) {
    assert.equal(gap(scene, 1, 2), gap(s, 1, 2) - 500)
    assert.equal(measureAt(scene, 2).minimum, measureAt(s, 2).minimum! - 500)
  }
  assert.equal(gap(adj, 2, 3), gap(s, 2, 3))
  assert.equal(gap(move, 2, 3), gap(s, 2, 3) + 500)
  assert.equal(gap(move, 1, 7), gap(s, 1, 7))
  assert.deepEqual(await proof(undo(pair)), s)
  for (const n of [9, 16] as const) {
    const options = spacingOptions(n)
    assert.equal(options.length, n)
    assert.ok(options.includes(0))
    assert.equal(options[1] - options[0], 500)
  }
  await assert.rejects(proof(editAt(base, s, 'move', 2, 17000)), { code: 'INVALID_GEOMETRY' })
  assert.throws(() => editAt(pair, s, 'pair', 2, 500), { code: 'LOCK_CONFLICT' })
  assert.throws(() => editAt(base, s, 'pair', 8, 500), { code: 'INVALID_GEOMETRY' })
  assert.throws(() => revise(pair, { edits: Array(257).fill(pair.edits[0]) }))
})
test('measure clearance on diagonals and preserve combining clusters', async () => {
  for (const source of ['AV', 'TA', 'LY', 'WA', 'TO', 'E\u0301T', 'A\u0301V']) {
    const r = compose({ source, asset: 'space-bold' })
    const scene = await proof(r)
    assert.deepEqual(
      boundaries(scene).map((p) => p.boundary),
      [1],
    )
    const m = measureAt(scene, 1)
    assert.ok(m.samples > 25)
    assert.ok(m.minimum! <= m.lowerQuartile! && m.median! <= m.upperQuartile!)
    const updated = await proof(editAt(r, scene, 'pair', 1, 500))
    assert.equal(measureAt(updated, 1).median, m.median! + 500)
    assert.equal(updated.glyphs[0].cluster, 0)
  }
  const r = compose({ source: 'AßA', display: 'upper', asset: 'space-bold' })
  const s = await proof(r)
  assert.deepEqual(
    s.glyphs.map((g) => g.cluster),
    [0, 1, 1, 2],
  )
  assert.deepEqual(
    boundaries(s).map((b) => b.boundary),
    [1, 2],
  )
  assert.equal(gap(await proof(editAt(r, s, 'move', 1, 500)), 1, 2), gap(s, 1, 2))
})
test('three Afterset states share cap height and preserve both source letters in one joined contour', async () => {
  const native = await proof(base)
  const optical = aftersetSpacing(base, native)
  const spaced = await proof(optical)
  const options = opportunities(optical, spaced)
  assert.deepEqual(
    options.map((o) => o.boundary),
    [2],
  )
  assert.deepEqual(options[0].spans, spans)
  for (const span of spans) {
    const r = editAt(optical, spaced, 'joinFT', 2, span)
    const s = await proof(r)
    assert.equal(s.width, 444400 - 51500 + span)
    assert.equal(s.glyphs.length, 7)
    const ft = s.glyphs[1]
    assert.equal(ft.cluster, 1)
    assert.equal(ft.end, 3)
    assert.equal(ft.path.split('Z').length, 2)
    assert.ok(ft.path.includes('L' + (span + 56400) + ' -70000'))
    assert.equal(s.height, native.height)
    assert.deepEqual(await proof(undo(r)), spaced)
    assert.deepEqual(await proof(nativeSpacing(r)), native)
    const edits = structuredClone(r.edits)
    edits.at(-1)!.geometry = 'a'.repeat(64)
    await assert.rejects(proof(revise(r, { edits })), { code: 'INVALID_GEOMETRY' })
    assert.throws(() => editAt(r, s, 'move', 3, 500), { code: 'LOCK_CONFLICT' })
  }
  const joined = await proof(editAt(optical, spaced, 'joinFT', 2, 32800))
  assert.deepEqual([native.width, spaced.width, joined.width], [464800, 444400, 425700])
  await mkdir('test-results', { recursive: true })
  for (const equalHeight of [false, true]) {
    const svg = comparison([native, spaced, joined], [180, 120, 84], equalHeight)
    await writeFile(
      'test-results/afterset-' + (equalHeight ? 'height' : 'width') + '.png',
      new Resvg(svg, {
        font: {
          loadSystemFonts: false,
          fontFiles: ['fixtures/v1/fonts/dm.ttf'],
          defaultFontFamily: 'DM Mono',
        },
      })
        .render()
        .asPng(),
    )
  }
  await assert.rejects(proof(editAt(optical, spaced, 'joinFT', 2, 32000)), { code: 'INVALID_GEOMETRY' })
})
test('trim only the named F and reject incompatible letters and faces', async () => {
  const r = compose({ source: 'FTFT', asset: 'space-bold' })
  const before = await proof(r)
  const adjusted = editAt(r, before, 'trimF', 3, 3000)
  const after = await proof(adjusted)
  for (const i of [0, 1, 3]) assert.deepEqual(before.glyphs[i], after.glyphs[i])
  assert.notEqual(before.glyphs[2].path, after.glyphs[2].path)
  assert.deepEqual(
    opportunities(adjusted, after).map((o) => o.boundary),
    [1],
  )
  await assert.rejects(proof(editAt(r, before, 'trimF', 1, 10000)), { code: 'INVALID_GEOMETRY' })
  assert.throws(() => editAt(r, before, 'trimF', 2, 3000), { code: 'INVALID_GEOMETRY' })
  const alt = compose({ source: 'FT', asset: 'dm' })
  assert.deepEqual(opportunities(alt, await proof(alt)), [])
})
