import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { nodeShape } from '../apps/cli/runtime.ts'
import type { ShapeInput } from '../packages/geometry/index.ts'
import { hash } from '../packages/contracts/index.ts'

test(
  'browser worker and Node agree on exact glyphs, paths, clusters and positions',
  { timeout: 30000 },
  async () => {
    const server = await createServer({
      root: 'apps/web',
      server: { host: '127.0.0.1', port: 0, hmr: false },
    })
    try {
      await server.listen()
      const b = await chromium.launch()
      try {
        const page = await b.newPage()
        page.on('pageerror', console.error)
        page.on('console', (m) => {
          if (m.type() === 'error') console.error(m.text())
        })
        await page.goto(server.resolvedUrls!.local[0])
        const inputs: ShapeInput[] = ['Afterset', 'AFTERSET', 'Éire', 'E\u0301ire'].map((text) => ({
          text,
          asset: 'space-bold',
        }))
        for (const weight of [350, 670])
          inputs.push({ text: 'Afterset', asset: 'space-variable', weight })
        const expected = await Promise.all(inputs.map(nodeShape))
        assert.notDeepEqual(expected[4], expected[5])
        assert.equal(hash(expected), '002a91c3f152c4bb927c4df49a0cb4179177b9583a173666078647edd07927a3')
        assert.equal(
          expected[1].reduce((x, g) => x + g.advance, 0),
          469000,
        )
        for (let i = 0; i < 2; i++) {
          const started = performance.now()
          const result = await page.evaluate(async (rows) => {
            const w = new Worker('/src/parity.ts', { type: 'module' })
            try {
              return await new Promise((ok, fail) => {
                w.onmessage = (e) => ok(e.data)
                w.onerror = (e) => fail(new Error(e.message))
                w.postMessage(rows)
              })
            } finally {
              w.terminate()
            }
          }, inputs)
          assert.deepEqual(result, expected)
          console.log('Worker startup + six shapes (ms)', Math.round(performance.now() - started))
        }
        console.log(
          'Chromium',
          b.version(),
          'reference',
          hash(expected),
          'Node RSS peak KiB',
          process.resourceUsage().maxRSS,
        )
      } finally {
        await b.close()
      }
    } finally {
      await server.close()
    }
  },
)
