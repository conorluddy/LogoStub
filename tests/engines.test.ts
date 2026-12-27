import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'
import { parseFile } from '../packages/engine/project.ts'
import type { Scene } from '../packages/contracts/index.ts'

const browsers = process.env.LOGOSTUB_ALL_BROWSERS === '1' ? [chromium, firefox, webkit] : [chromium]

for (const engine of browsers) {
  test(
    engine.name() + ' replays paths, navigates 64 designs by keyboard and recovers offline',
    { timeout: 75000 },
    async () => {
      const browser = await engine.launch()
      const host = await preview({ root: 'apps/web', preview: { host: '127.0.0.1', port: 0 } })
      try {
        console.log('Browser engine', engine.name(), browser.version())
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          reducedMotion: 'reduce',
        })
        page.setDefaultTimeout(15000)
        const errors: string[] = []
        const url = host.resolvedUrls!.local[0]
        const tiles = page.locator('.tileOpen')
        const button = (name: string) => page.getByRole('button', { name, exact: true })
        page.on('pageerror', (e) => {
          errors.push(e.message)
          console.error(e.message)
        })
        page.on('request', (req) => {
          if (
            req.url().startsWith('http') &&
            (!req.url().startsWith(url) || /[?]|Northstar/.test(req.url()))
          )
            errors.push('Unexpected request')
        })
        await page.goto(url)
        await tiles.nth(15).waitFor()
        const original = parseFile(await readFile('fixtures/proofs/project.json', 'utf8'))
        const scene: Scene = JSON.parse(await readFile('fixtures/proofs/scene.json', 'utf8'))
        assert.deepEqual(
          await page
            .locator('.tile')
            .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('data-recipe'))),
          original.sheets[0].rows.map((r) => r.recipeId),
        )
        assert.deepEqual(
          await tiles
            .first()
            .locator('.mark path')
            .evaluateAll((nodes) =>
              nodes.map((n) => [n.getAttribute('d'), n.getAttribute('transform')]),
            ),
          scene.glyphs.filter((g) => g.path).map((g) => [g.path, 'translate(' + g.x + ' ' + g.y + ')']),
        )
        await page.waitForFunction(() => !!navigator.serviceWorker?.controller)
        await page.getByText('Saved locally').waitFor()
        // Stop the actual server. This also covers browsers whose emulated
        // offline mode rejects the navigation before a service worker runs.
        assert.ok(await page.evaluate(async () => !!(await caches.match(location.href))))
        await new Promise<void>((ok, fail) => {
          host.httpServer.close((err) => (err ? fail(err) : ok()))
          if ('closeAllConnections' in host.httpServer) host.httpServer.closeAllConnections()
        })
        await page.getByLabel('Sheet size').selectOption('64')
        const input = page.getByLabel('Brand name')
        await input.fill('Northstar')
        await input.press('Enter')
        await tiles.nth(63).waitFor()
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
        await tiles.first().focus()
        await page.keyboard.press('ArrowDown')
        assert.equal(await tiles.nth(2).evaluate((el) => el === document.activeElement), true)
        await page.keyboard.press('End')
        await page.keyboard.press('Enter')
        await page.getByRole('dialog', { name: 'Design 64' }).waitFor()
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        assert.equal(await tiles.nth(63).evaluate((el) => el === document.activeElement), true)
        await page.keyboard.press('Space')
        await button('Done').waitFor()
        assert.equal(await tiles.nth(63).getAttribute('aria-pressed'), 'true')
        await button('Done').click()
        await button('Favourite 64').click()
        await page.getByText('Saved locally').waitFor()
        await page.reload()
        await button('Remove favourite 64').waitFor()
        assert.equal(await input.inputValue(), 'Northstar')
        await button('Select').click()
        assert.equal(await tiles.nth(63).getAttribute('aria-pressed'), 'true')
        assert.deepEqual(errors, [])
      } finally {
        if (host.httpServer.listening) host.httpServer.close()
        await browser.close()
      }
    },
  )
}
