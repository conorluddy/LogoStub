import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { Resvg } from '@resvg/resvg-js'
import { hash } from '../packages/contracts/index.ts'
import { resolve, compose } from '../packages/engine/compose.ts'
import { parseFile } from '../packages/engine/project.ts'
import { designFile, parsePortable, readPortable, serialize } from '../packages/engine/portable.ts'
import { freeze, thaw } from '../packages/engine/frozen.ts'
import { dimensions, render } from '../packages/render/index.ts'
import { sheetPdf } from '../packages/render/pdf.ts'
import { nodeShape } from '../apps/cli/runtime.ts'
import { generate, example } from '../packages/engine/generate.ts'

const project = parseFile(await readFile('fixtures/proofs/project.json', 'utf8'))
const recipe = project.recipes[7]
const scene = await resolve(recipe, nodeShape)
const file = designFile(recipe, scene)
test('a design carries only used dependencies, a recipe and an optional proof', () => {
  assert.equal(file.assets.length, 1)
  assert.equal(file.assets[0].digest, recipe.runs[0].digest)
  assert.ok(!('sheets' in file))
  const data = parsePortable(serialize(file))
  assert.ok(data.kind === 'editable')
  assert.deepEqual(data.project.recipes, [recipe])
  assert.deepEqual(data.proofs, [scene])
  assert.deepEqual(parsePortable(serialize(designFile(recipe))).proofs, [])
  assert.equal(readPortable({ ...file, manifest: 'a'.repeat(64) }).kind, 'proof')
  assert.equal(readPortable({ ...file, schemaVersion: 9 }).kind, 'proof')
  assert.throws(() => readPortable({ ...file, schemaVersion: 9, proof: undefined }))
  const p = { ...project, proofs: [freeze(scene)] }
  assert.deepEqual(parseFile(serialize(p)), p)
  assert.deepEqual(readPortable({ ...p, manifest: 'a'.repeat(64) }).proofs, [scene])
  assert.throws(() => parseFile(serialize({ ...p, proofs: [...p.proofs, ...p.proofs] })))
})
test('untrusted proof data cannot inject XML, change commands or bypass validation with a new digest', () => {
  for (const bad of [
    'M0 0L1 1Z" onload="bad',
    'M1 1L0 3Z<use href="#external"/>',
    'M0 0L40 50',
    'M1 2L5Z',
    'M0 0M0 1Z',
    'M0 0Q0 0 NaN 0Z',
    'M0 0L99999999 0Z',
  ]) {
    const s = structuredClone(scene)
    s.glyphs[0].path = bad
    assert.throws(() => readPortable({ ...file, schemaVersion: 2, proof: freeze(s) }), {
      code: 'INVALID_GEOMETRY',
    })
  }
  assert.throws(() => thaw({ ...freeze(scene), digest: '0'.repeat(64) }))
  assert.throws(() => thaw(freeze({ ...scene, top: 9000 })))
  const fake = { ...file, proof: freeze({ ...scene, source: 'Unknown' }) }
  assert.throws(() => readPortable(fake), { code: 'INVALID_GEOMETRY' })
  assert.equal(hash(scene), file.proof!.digest)
})
test('portable SVGs preserve counters, colours and outline positions without fonts', async () => {
  const r = compose({ source: 'O&B <2>', asset: 'space-bold' })
  const s = await resolve(r, nodeShape)
  const settings = { width: 512, padding: 0.2, ink: '#125cf5' }
  const svg = render(s, settings)
  const compact = render(s, { ...settings, optimised: true })
  assert.match(svg, /O&amp;B &lt;2&gt;/)
  assert.doesNotMatch(compact, /transform=|id="glyph|<text|font-family|href=/)
  assert.match(compact, /fill="#125cf5"/)
  const raster = (text: string) => new Resvg(text, { font: { loadSystemFonts: false } }).render()
  const a = raster(svg),
    b = raster(compact)
  assert.equal(a.width, 512)
  assert.equal(a.height, dimensions(s, settings, true).height)
  assert.equal(a.pixels[3], 0)
  assert.equal(raster(render(s, { ...settings, paper: '#0088dd' })).pixels[3], 255)
  const pixels = b.pixels
  const maxDifference = a.pixels.reduce((m, p, i) => Math.max(m, Math.abs(p - pixels[i])), 0)
  assert.ok(
    maxDifference <= 3,
    'Flattened coordinates should render identically. Max difference ' + maxDifference,
  )
  assert.throws(() => dimensions(s, { width: 16000 }, true), { code: 'LIMIT_EXCEEDED' })
  assert.throws(() => render(s, { paper: '" onload="test' }))
})
test('PDF pages contain all numbered designs as vector paths and correct byte offsets', async () => {
  const { sheet, scenes } = await generate(
    { ...example, count: 36, algorithm: 2 },
    { shape: nodeShape },
  )
  const pdf = sheetPdf(
    sheet,
    scenes,
    scenes.map(() => 'Safe (caption)  /  Test'),
  )
  const text = Buffer.from(pdf).toString('ascii')
  assert.equal(text.match(/\/Type \/Page\b/g)?.length, 3)
  assert.ok(text.includes(sheet.id))
  assert.ok(!text.includes('/Image'))
  assert.ok(text.includes(' c\n'))
  for (const row of sheet.rows)
    assert.ok(text.includes('(' + String(row.number).padStart(2, '0') + ') Tj'))
  const xref = Number(text.split('startxref\n')[1].split('\n')[0])
  assert.equal(text.slice(xref, xref + 4), 'xref')
  text
    .slice(xref)
    .split('\n')
    .slice(3, 15)
    .forEach((line, i) => {
      const offset = Number(line.slice(0, 10))
      assert.equal(text.slice(offset).startsWith(i + 1 + ' 0 obj\n'), true)
    })
  assert.throws(() => sheetPdf(sheet, scenes.slice(1)))
  await mkdir('test-results', { recursive: true })
  await writeFile('test-results/numbered.pdf', sheetPdf(sheet, scenes))
})
