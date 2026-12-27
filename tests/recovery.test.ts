import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import type { Page } from 'playwright'
import { readFile } from 'node:fs/promises'
import { parseFile } from '../packages/engine/project.ts'

const url = new URL('../output/LogoStub.html', import.meta.url).href
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const saved = (p: Page) => p.getByText('Saved locally').waitFor()
const library = async (p: Page) => {
  await button(p, 'Sheet history').click()
  await button(p, 'Local projects').click()
  await p.locator('.projects button').first().waitFor()
  return p.locator('.projects button')
}

test(
  'two offline tabs preserve both histories, view choices and imported copies',
  { timeout: 60000 },
  async () => {
    const b = await chromium.launch()
    try {
      const context = await b.newContext({ offline: true })
      const errors: string[] = []
      context.setDefaultTimeout(10000)
      context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
      const first = await context.newPage()
      await first.goto(url)
      await saved(first)
      await button(first, 'Favourite 01').click()
      await saved(first)
      await button(first, '8 columns').click()
      await button(first, 'Dark background').click()
      const second = await context.newPage()
      await second.goto(url)
      await button(second, 'Remove favourite 01').waitFor()
      assert.equal(await button(second, '8 columns').getAttribute('aria-pressed'), 'true')
      assert.equal(await button(second, 'Dark background').getAttribute('aria-pressed'), 'true')
      await button(first, 'Favourite 02').click()
      await saved(first)
      await button(second, 'Favourite 03').click()
      await second.getByText(/A different tab/).waitFor()
      await button(second, 'Save a copy').click()
      await saved(second)
      await button(second, 'Light background').click()
      const copies = await library(second)
      assert.equal(await copies.count(), 2)
      await second.screenshot({ path: 'test-results/projects.png' })
      await second.locator('.projects button[aria-pressed=false]').click()
      await button(second, 'Remove favourite 02').waitFor()
      await button(second, 'Favourite 03').waitFor()
      assert.equal(await button(second, 'Dark background').getAttribute('aria-pressed'), 'true')
      await second.locator('input[type=file]').setInputFiles('fixtures/proofs/project.json')
      await button(second, 'Favourite 01').waitFor()
      await saved(second)
      assert.equal(await (await library(second)).count(), 3)
      await second.keyboard.press('Escape')
      await button(second, 'Sheet history').click()
      await button(second, 'Clear local project').click()
      await button(second, 'Clear project').click()
      await button(second, 'Load example').waitFor()
      assert.equal(await (await library(second)).count(), 2)
      await second.getByRole('dialog').getByRole('button', { name: 'New project' }).click()
      await second.getByLabel('Brand name').fill('Studio')
      await second.getByLabel('Sheet size').selectOption('16')
      await button(second, 'Generate').click()
      await saved(second)
      await second.locator('input[type=file]').setInputFiles({
        name: 'invalid.json',
        mimeType: 'application/json',
        buffer: Buffer.from('bad file'),
      })
      await second.getByText(/Choose a valid LogoStub/).waitFor()
      await second.reload()
      await saved(second)
      assert.equal(await second.getByLabel('Brand name').inputValue(), 'Studio')
      assert.equal(await (await library(second)).count(), 3)
      assert.deepEqual(errors, [])
    } finally {
      await b.close()
    }
  },
)

test(
  'blocked storage keeps export available and cancelling work preserves the sheet',
  { timeout: 30000 },
  async () => {
    const b = await chromium.launch()
    try {
      const p = await b.newPage({ offline: true, reducedMotion: 'reduce' })
      p.setDefaultTimeout(8000)
      const errors: string[] = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.addInitScript(() => {
        Object.defineProperty(window, 'indexedDB', {
          get() {
            throw new DOMException('Unavailable', 'QuotaExceededError')
          },
        })
      })
      await p.goto(url)
      await p.getByText(/Local save unavailable/).waitFor()
      await button(p, 'Favourite 08').click()
      const download = p.waitForEvent('download')
      await button(p, 'Save project').click()
      const file = parseFile(await readFile(await (await download).path(), 'utf8'))
      assert.deepEqual(file.favourites, [file.sheets[0].rows[7].recipeId])
      await p.getByLabel('Brand name').fill('Northstar')
      await p.getByLabel('Sheet size').selectOption('100')
      await button(p, 'Generate').click()
      await button(p, 'Cancel').click()
      await p.getByText(/Your previous sheet is unchanged/).waitFor()
      assert.equal(await p.locator('.tileOpen').count(), 16)
      await button(p, 'Remove favourite 08').waitFor()
      await p.getByLabel('Sheet size').selectOption('16')
      await button(p, 'Generate').click()
      await p.getByRole('heading', { name: 'Sheet 02' }).waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await b.close()
    }
  },
)

test(
  'existing single-slot browser project upgrades with its favourites',
  { timeout: 30000 },
  async () => {
    const b = await chromium.launch()
    try {
      const p = await b.newPage({ offline: true })
      p.setDefaultTimeout(8000)
      await p.goto(url)
      await saved(p)
      const legacy = parseFile(await readFile('fixtures/proofs/project.json', 'utf8'))
      legacy.favourites = [legacy.sheets[0].rows[4].recipeId]
      await p.evaluate(
        (project) =>
          new Promise<void>((ok, fail) => {
            const open = indexedDB.open('wordmark-engine', 1)
            open.onsuccess = () => {
              const db = open.result
              const tx = db.transaction('workspace', 'readwrite')
              const store = tx.objectStore('workspace')
              store.clear()
              store.put(project, 'current')
              tx.oncomplete = () => {
                db.close()
                ok()
              }
              tx.onabort = () => fail(tx.error)
            }
            open.onerror = () => fail(open.error)
          }),
        legacy,
      )
      await p.reload()
      await button(p, 'Remove favourite 05').waitFor()
      await saved(p)
      assert.equal(await (await library(p)).count(), 1)
      await p.keyboard.press('Escape')
      await button(p, 'Favourite 03').click()
      await saved(p)
      await p.reload()
      await button(p, 'Remove favourite 03').waitFor()
      await button(p, 'Remove favourite 05').waitFor()
      assert.equal(await (await library(p)).count(), 1)
    } finally {
      await b.close()
    }
  },
)
