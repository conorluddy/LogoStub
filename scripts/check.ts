import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import { schemas, digest } from '../packages/contracts/index.ts'
import { faces } from '../packages/catalogue/index.ts'
import assert from 'node:assert/strict'
import ts from 'typescript'

for (const [name, schema] of Object.entries(schemas)) {
  const path = 'packages/contracts/schema/' + name + '.json'
  const body = JSON.stringify(z.toJSONSchema(schema, { target: 'draft-7' }), null, 2) + '\n'
  if (process.argv.includes('--write')) writeFileSync(path, body)
  else
    assert.equal(
      readFileSync(path, 'utf8'),
      body,
      'Schema drift. Review the change and run npm run schema.',
    )
}
for (const face of faces) {
  const data = readFileSync('fixtures/v1/fonts/' + face.id + '.ttf')
  assert.equal(digest(data), face.digest)
  assert.equal(data.byteLength, face.length)
  assert.equal(digest(readFileSync('fixtures/v1/' + face.notice)), face.noticeDigest)
}
for (const file of readdirSync('packages', { recursive: true, encoding: 'utf8' })) {
  if (!file.endsWith('.ts')) continue
  const src = ts.createSourceFile(
    file,
    readFileSync('packages/' + file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier?.getText().slice(1, -1)
      if (spec)
        assert.match(
          spec,
          /^(?:\.\.?\/(?!.*apps\/)|zod$|graphemer$|@noble\/hashes\/|harfbuzzjs$)/,
          'Adapter import in ' + file,
        )
    }
    if (ts.isIdentifier(node))
      assert.ok(
        ![
          'require',
          'process',
          'document',
          'window',
          'navigator',
          'localStorage',
          'fetch',
          'Date',
          'random',
        ].includes(node.text),
        'Forbidden global ' + node.text + ' in ' + file,
      )
    assert.notEqual(node.kind, ts.SyntaxKind.ImportKeyword, 'Dynamic imports in core')
    ts.forEachChild(node, visit)
  }
  visit(src)
}
