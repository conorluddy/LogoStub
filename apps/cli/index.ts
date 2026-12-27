import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from '../../packages/engine/compose.ts'
import { generate, example } from '../../packages/engine/generate.ts'
import { appendSheet, parseFile } from '../../packages/engine/project.ts'
import { proof, render } from '../../packages/render/index.ts'
import { nodeShape } from './runtime.ts'
import { Resvg } from '@resvg/resvg-js'
import { hash } from '../../packages/contracts/index.ts'
import { lookup } from '../../packages/catalogue/index.ts'

const [command, input = 'Afterset', dir = 'test-results'] = process.argv.slice(2)
if (!['generate', 'replay'].includes(command))
  throw new Error(
    'Use generate <name> or replay <project.json>, followed by an optional output directory.',
  )
const project = await (async () => {
  if (command === 'replay') return parseFile(await readFile(input, 'utf8'))
  const { sheet, recipes } = await generate(
    { ...example, name: input, boundaries: input === example.name ? [5] : [] },
    { shape: nodeShape },
  )
  return appendSheet(undefined, sheet, recipes)
})()
const sheet = project.sheets.at(-1)!
const recipes = sheet.rows.map((row) => project.recipes.find((r) => r.id === row.recipeId)!)
const scenes = await Promise.all(recipes.map((r) => resolve(r, nodeShape)))
await mkdir(dir, { recursive: true })
const save = (name: string, data: Uint8Array | string) => writeFile(dir + '/' + name, data)
await save('project.json', JSON.stringify(project, null, 2) + '\n')
await save('first.svg', render(scenes[0]))
await save('scene.json', JSON.stringify(scenes[0], null, 2) + '\n')
await save(
  'sheet.png',
  new Resvg(
    proof(
      scenes,
      sheet.rows.map((r) => r.number),
    ),
    {
      font: {
        loadSystemFonts: false,
        fontFiles: ['fixtures/v1/fonts/dm.ttf'],
        defaultFontFamily: 'DM Mono',
      },
    },
  )
    .render()
    .asPng(),
)
console.log('Sheet', sheet.id, 'geometry', hash(scenes))
console.table(
  recipes.map(({ runs, treatment, display }) => ({
    face: lookup(runs[0].asset).family,
    treatment,
    display,
  })),
)
