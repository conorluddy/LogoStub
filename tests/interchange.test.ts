import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { readFile, mkdir } from 'node:fs/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { parseFile, openProject } from '../packages/engine/project.ts'
import { hash } from '../packages/contracts/index.ts'
import { resolve } from '../packages/engine/compose.ts'
import { nodeShape } from '../apps/cli/runtime.ts'
import { render } from '../packages/render/index.ts'

test('browser to MCP and back with network disabled', { timeout: 45000 }, async () => {
  await mkdir('test-results', { recursive: true })
  const server = await preview({ root: 'apps/web', preview: { host: '127.0.0.1', port: 0 } })
  const b = await chromium.launch()
  const client = new Client({ name: 'wordmark-interchange', version: '1' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['apps/mcp/server.ts'],
  })
  try {
    const page = await b.newPage({ viewport: { width: 1440, height: 1040 } })
    page.setDefaultTimeout(5000)
    const errors: string[] = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text())
    })
    const url = server.resolvedUrls!.local[0]
    page.context().on('requestfailed', (r) => console.log('failed', r.url().slice(0, 100), r.failure()))
    page.context().on('response', (r) => {
      if (r.status() >= 400) console.log('failed', r.status(), r.url())
    })
    page.on('request', (req) => {
      if (req.url().startsWith('http') && !req.url().startsWith(url)) errors.push(req.url())
    })
    assert.equal(new URL(url).pathname, process.env.LOGOSTUB_BASE ?? '/LogoStub/')
    await page.goto(url)
    assert.match(await page.title(), /LogoStub/)
    const tiles = page.locator('.tileOpen')
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null)
    await tiles.nth(15).waitFor()
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.screenshot({ path: 'test-results/web.png', fullPage: true })
    await tiles.nth(15).waitFor()
    const download = async (label: string) => {
      const dl = page.waitForEvent('download')
      await page.getByRole('button', { name: label, exact: true }).click()
      return readFile(await (await dl).path(), 'utf8')
    }
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
    assert.equal(scope, url)
    await page.getByRole('button', { name: 'About & shortcuts' }).click()
    const dl = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Download the offline app' }).click()
    assert.deepEqual(await readFile(await (await dl).path()), await readFile('output/LogoStub.html'))
    await page.keyboard.press('Escape')
    await page.context().setOffline(true)
    await page.getByRole('button', { name: 'Favourite 08', exact: true }).click()
    const file = await download('Save project')
    const original = parseFile(file)
    assert.equal(original.favourites[0], original.sheets[0].rows[7].recipeId)
    const parentId = original.favourites[0]
    await tiles.nth(7).click()
    await page.screenshot({ path: 'test-results/detail.png' })
    const svg = await download('Download SVG')
    assert.equal(svg, render(await resolve(original.recipes[7], nodeShape), { ink: '#141415' }))
    await page.keyboard.press('Escape')
    await client.connect(transport)
    async function call(name: string, args: Record<string, unknown>) {
      const res = await client.callTool({ name, arguments: args })
      assert.ok(!res.isError, JSON.stringify(res.content).slice(0, 200))
      return res.structuredContent as Record<string, unknown>
    }
    const { projectId } = await call('open_project', { project: original })
    const { rows } = await call('render_preview', { projectId })
    assert.deepEqual(rows, original.sheets[0].rows)
    for (const i of [1, 2, 3]) {
      await call('compose_wordmark', {
        projectId,
        expectedRevision: original.revision + i - 1,
        requestId: 'edit' + i,
        parentId,
        trackingDeltaEm: i * 0.01,
      })
    }
    const saved = await call('save_project', {
      projectId,
      expectedRevision: original.revision + 3,
      requestId: 'save',
    })
    const revised = openProject(saved.project)
    assert.equal(revised.variants.length, 3)
    assert.deepEqual(revised.sheets, original.sheets)
    assert.deepEqual(revised.recipes.slice(0, 16), original.recipes)
    await page.locator('input[type=file]').setInputFiles({
      name: 'revision.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(revised)),
    })
    await page.getByRole('heading', { name: 'Variants' }).waitFor()
    assert.equal(await tiles.count(), 4)
    for (let i = 0; i < 4; i++) {
      await tiles.nth(i).click()
      const actual = await download('Download SVG')
      const recipe = i === 0 ? original.recipes[7] : revised.recipes[15 + i]
      assert.equal(actual, render(await resolve(recipe, nodeShape), { ink: '#141415' }))
      await page.keyboard.press('Escape')
    }
    assert.equal(hash(parseFile(await download('Save project'))), hash(revised))
    await page.getByRole('button', { name: 'Explore', exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: 'test-results/mobile.png' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    await tiles.first().focus()
    await page.keyboard.press('ArrowDown')
    assert.equal(await tiles.nth(2).evaluate((el) => el === document.activeElement), true)
    await page.keyboard.press('Enter')
    await page.getByRole('dialog').waitFor()
    await page.keyboard.press('Escape')
    await page.getByText('Saved locally').waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'Variants' }).waitFor()
    assert.equal(await tiles.count(), 4)
    assert.deepEqual(errors, [])
  } finally {
    await client.close()
    await b.close()
    server.httpServer.close()
  }
})

test('standalone file generates, edits and persists while offline', { timeout: 30000 }, async () => {
  const b = await chromium.launch()
  try {
    const page = await b.newPage({ offline: true })
    const errors: string[] = []
    page.setDefaultTimeout(5000)
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text())
    })
    page.on('request', (req) => {
      if (req.url().startsWith('http')) errors.push('Network request')
    })
    await page.goto(new URL('../output/LogoStub.html', import.meta.url).href)
    const tiles = page.locator('.tileOpen')
    await tiles.nth(15).waitFor()
    await page.getByLabel('Brand name').fill('Landcu.be')
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await page.getByRole('heading', { name: 'Sheet 02' }).waitFor()
    await tiles.first().click()
    await page.locator('input[type=range]').last().fill('5000')
    await page.getByRole('button', { name: 'Save variant' }).click()
    await page.getByRole('heading', { name: 'Variants' }).waitFor()
    await page.getByText('Saved locally').waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'Variants' }).waitFor()
    assert.equal(await tiles.count(), 2)
    await page.getByRole('button', { name: 'Explore', exact: true }).click()
    await page.getByLabel('Brand name').fill('Sunsetlab')
    await page.getByLabel('Sheet size').selectOption('64')
    await page.getByRole('button', { name: 'Generation settings' }).click()
    await page.getByRole('button', { name: 'Use suggested breaks' }).click()
    await page.getByRole('button', { name: 'Generate sheet' }).click()
    await tiles.nth(63).waitFor()
    await page.getByRole('button', { name: '8 columns' }).click()
    await page.getByRole('button', { name: 'Dark background' }).click()
    await page.screenshot({ path: 'test-results/large.png', fullPage: true })
    await page.getByLabel('Brand name').fill('    ')
    await page.getByRole('button', { name: 'Generate', exact: true }).click()
    await page.getByText('Enter a brand name.').waitFor()
    assert.equal(await tiles.count(), 64)
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await tiles.nth(1).click()
    await tiles.nth(3).click()
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    await page.getByRole('dialog', { name: 'Compare selection' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Evolve', exact: true }).click()
    await page.getByRole('dialog').getByLabel('Family').selectOption({ index: 1 })
    await page.screenshot({ path: 'test-results/evolve.png' })
    await page.getByRole('button', { name: 'Create next round' }).click()
    await page.getByRole('heading', { name: 'Sheet 04' }).waitFor()
    await page.getByRole('button', { name: 'Return to parent sheet' }).click()
    assert.equal(await tiles.count(), 64)
    assert.deepEqual(errors, [])
  } finally {
    await b.close()
  }
})

test(
  'offline optical spacing and experimental FT controls preserve the original',
  { timeout: 30000 },
  async () => {
    const b = await chromium.launch()
    try {
      const page = await b.newPage({ offline: true, viewport: { width: 1440, height: 1040 } })
      const errors: string[] = []
      page.setDefaultTimeout(5000)
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(new URL('../output/LogoStub.html', import.meta.url).href)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await page.locator('.tileOpen').nth(7).click()
      await page.getByLabel('Letter case').selectOption('upper')
      await button('Adjust spacing').click()
      await button('9 options').click()
      await page.locator('.proofs button').first().waitFor()
      assert.equal(await page.locator('.proofs button').count(), 9)
      await page.keyboard.press('Escape')
      await button('Use Afterset spacing').click()
      await page.getByLabel('Experimental FT lettering').check()
      await button('Join FT…').click()
      await page.locator('.proofs button').nth(3).waitFor()
      await page.screenshot({ path: 'test-results/ft-options.png' })
      await page.locator('.proofs button').filter({ hasText: '0.328 em' }).click()
      const paths = page.locator('.stage .mark path')
      await page.waitForFunction(() => document.querySelectorAll('.stage .mark path').length === 7)
      assert.equal(await paths.count(), 7)
      await button('Reverse').click()
      await page.screenshot({ path: 'test-results/ft.png' })
      await button('Undo').click()
      await paths.nth(7).waitFor()
      await button('Restore native').click()
      await page.waitForFunction(
        () =>
          document.querySelector('.stage .mark')?.getAttribute('viewBox')?.split(' ')[2] === '464800',
      )
      await button('Widen').click()
      await button('Save variant').click()
      await page.getByRole('heading', { name: 'Variants' }).waitFor()
      assert.equal(await page.locator('.tileOpen').count(), 2)
      assert.deepEqual(errors, [])
    } finally {
      await b.close()
    }
  },
)

test(
  'browser exports independent vectors, bounded PNGs and recoverable design files',
  { timeout: 30000 },
  async () => {
    const b = await chromium.launch()
    try {
      const page = await b.newPage({ offline: true, viewport: { width: 1360, height: 950 } })
      const errors: string[] = []
      page.setDefaultTimeout(5000)
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(new URL('../output/LogoStub.html', import.meta.url).href)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const get = async (name: string) => {
        const download = page.waitForEvent('download')
        await button(name).click()
        return readFile(await (await download).path())
      }
      const upload = (data: unknown) =>
        page.locator('input[type=file]').setInputFiles({
          name: 'resume.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(data)),
        })
      const tiles = page.locator('.tileOpen')
      await tiles.nth(15).waitFor()
      await button('Export sheet').click()
      const pdf = await get('Download sheet PDF')
      assert.ok(pdf.toString('ascii').startsWith('%PDF-1.4'))
      assert.ok(pdf.toString('ascii').includes('Space Grotesk  /  Inline'))
      await (await import('node:fs/promises')).writeFile('test-results/browser.pdf', pdf)
      await button('Export sheet').click()
      const full = parseFile((await get('Save project with proofs')).toString())
      assert.equal(full.proofs?.length, 16)
      await tiles.nth(7).click()
      const svg = (await get('Download SVG')).toString()
      await button('Export options').click()
      await page.getByLabel('Width in pixels').fill('16000')
      await page
        .getByRole('alert')
        .getByText(/16 megapixels/)
        .or(page.getByText(/16 megapixels/))
        .first()
        .waitFor()
      assert.equal(await button('Download PNG').isEnabled(), false)
      await page.getByLabel('Width in pixels').fill('720')
      await page.screenshot({ path: 'test-results/export.png' })
      const png = await get('Download PNG')
      assert.equal(png.readUInt32BE(16), 720)
      assert.ok(png.readUInt32BE(20) > 0)
      const format = page.getByLabel('File format')
      await button('Export options').click()
      await format.selectOption('optimised')
      await page.getByLabel('Padding (%)').fill('0')
      const compact = (await get('Download optimised SVG')).toString()
      assert.doesNotMatch(compact, /transform=|font-family|<text/)
      const rasters = await page.evaluate(
        async (list) => {
          const pixels = []
          for (const text of list) {
            const img = new Image()
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text)
            await img.decode()
            const canvas = document.createElement('canvas')
            canvas.width = img.width
            canvas.height = img.height
            const ctx = canvas.getContext('2d')!
            ctx.drawImage(img, 0, 0)
            pixels.push(ctx.getImageData(0, 0, img.width, img.height).data)
          }
          let delta = 0,
            ink = 0
          for (let i = 3; i < pixels[0].length; i += 4) {
            delta += Math.abs(pixels[0][i] - pixels[1][i])
            ink += pixels[0][i]
          }
          return { ink, delta }
        },
        [svg, compact],
      )
      assert.ok(rasters.ink > 0 && rasters.delta / rasters.ink < 0.0001)
      await button('Export options').click()
      await format.selectOption('design')
      const design = JSON.parse((await get('Download design JSON')).toString())
      assert.equal(design.assets.length, 1)
      await page.keyboard.press('Escape')
      await upload({ ...design, manifest: '0'.repeat(64) })
      await page.getByRole('dialog', { name: 'Read-only proof' }).waitFor()
      assert.equal((await get('Download SVG')).toString(), svg)
      await page.keyboard.press('Escape')
      assert.equal(await tiles.count(), 16)
      await upload({ ...design, schemaVersion: 9, proof: undefined })
      await page.getByText(/no compatible proof/).waitFor()
      assert.equal(await tiles.count(), 16)
      await upload(design)
      await page.waitForFunction(() => document.querySelectorAll('.tileOpen').length === 1)
      await tiles.first().click()
      assert.equal((await get('Download SVG')).toString(), svg)
      await page.keyboard.press('Escape')
      await upload(full)
      await tiles.nth(15).waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await b.close()
    }
  },
)
