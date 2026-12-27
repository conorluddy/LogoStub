import test from 'node:test'
import assert from 'node:assert/strict'
import { nodeShape } from '../apps/cli/runtime.ts'
import { compose, resolve, identify } from '../packages/engine/compose.ts'
import { generate, example } from '../packages/engine/generate.ts'
import { labels, ineligible } from '../packages/engine/registry.ts'
import { openProject, appendSheet } from '../packages/engine/project.ts'
import { suggestions } from '../packages/engine/analyse.ts'
import { searchFonts, covers } from '../packages/catalogue/search.ts'
import { lookup } from '../packages/catalogue/index.ts'
import { split, validateName } from '../packages/contracts/index.ts'
import type { Treatment } from '../packages/contracts/index.ts'

test('all 15 treatments retain the source and reject invalid run geometry', async () => {
  const ids = Object.keys(labels) as Treatment[]
  assert.equal(ids.length, 15)
  for (const treatment of ids) {
    const source =
      treatment === 'punctuation' ? 'Landcu.be' : treatment === 'numeric' ? 'JB64' : 'Sunsetlab'
    const asset = treatment === 'italic' ? 'zilla-regular' : 'space-bold'
    const { id, ...c } = compose({ source, asset, treatment, boundaries: [3, 6] })
    const scene = await resolve(identify(c), nodeShape)
    assert.equal(scene.source, source)
    assert.equal(scene.recipeId, id)
    assert.equal(scene.glyphs.at(-1)!.end, split(source).length)
    assert.ok(scene.width > 0 && scene.height > 0)
    assert.throws(() => identify({ ...c, runs: c.runs.map((r) => ({ ...r, scale: 210000 })) }))
  }
  assert.ok(ineligible('italic', 'Afterset', 'albert', [5]))
  assert.ok(ineligible('grid', 'Afterset', 'space', []))
  assert.ok(ineligible('punctuation', 'Afterset', 'space', []))
  assert.ok(ineligible('numeric', 'Afterset', 'space', []))
})
test('grapheme boundaries, coverage and exact name handling', async () => {
  assert.deepEqual(suggestions('Northstar').suggested, [5])
  assert.deepEqual(suggestions('JB64').suggested, [2])
  assert.deepEqual(suggestions('Vanda Luddy').explicit, [6])
  assert.deepEqual(suggestions('constructor').suggested, [])
  assert.equal(searchFonts('', 0, 32, true).total, 14)
  assert.ok(searchFonts('', 0, 32).total > 1900)
  assert.ok(covers(lookup('space-bold'), 'E\u0301ire'))
  assert.throws(() => validateName('عربي'), { code: 'UNSUPPORTED_TEXT' })
  for (const source of ['Straße', 'E\u0301ire', 'Landcu.be', 'Éire', 'A&B', 'JB64']) {
    const s = await resolve(compose({ asset: 'space-bold', source, display: 'upper' }), nodeShape)
    assert.equal(s.source, source)
    assert.equal(s.glyphs.at(-1)!.end, split(source).length)
    if (source === 'Straße') assert.equal(s.glyphs.filter((g) => g.cluster === 4).length, 2)
  }
})
test('bounded large sheets remain ordered across asset timings and filters', async () => {
  const brief = {
    ...example,
    algorithm: 2 as const,
    name: 'Sunsetlab',
    count: 64,
    boundaries: [3, 6],
    exclude: ['Caveat'],
  }
  const a = await generate(brief, { shape: nodeShape })
  const b = await generate(brief, {
    shape: async (args) => {
      await Promise.resolve()
      return nodeShape(args)
    },
  })
  assert.deepEqual(a.sheet, b.sheet)
  assert.equal(a.sheet.rows.length, 64)
  assert.ok(a.recipes.every((r) => r.runs.every((f) => f.asset !== 'caveat')))
  assert.ok(new Set(a.recipes.map((r) => r.treatment)).size >= 9)
  openProject(appendSheet(undefined, a.sheet, a.recipes))
  await assert.rejects(
    generate({ ...brief, treatment: 'split', boundaries: [] }, { shape: nodeShape }),
    { code: 'LOCK_CONFLICT' },
  )
  const filtered = await generate(
    { ...brief, treatment: 'grid', family: 'DM Mono' },
    { shape: nodeShape },
  )
  assert.ok(filtered.recipes.every((r) => r.treatment === 'grid' && r.runs[0].asset.startsWith('dm')))
  assert.ok(filtered.sheet.warnings.length)
})
