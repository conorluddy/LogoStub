import { generate, example } from '../../packages/engine/generate.ts'
import { nodeShape } from './runtime.ts'
import { suggestions } from '../../packages/engine/analyse.ts'
import { manifest } from '../../packages/catalogue/index.ts'
import { cpus } from 'node:os'
import { hash } from '../../packages/contracts/index.ts'
const names = [
  'Arc',
  'Éire',
  'Northstar',
  'JB64',
  'Landcu.be',
  'Vanda Luddy',
  'Sunsetlab',
  'Afterset',
  'Salt & Lime',
  'Field Notes Publishing Company',
]
const results = []
for (const seed of [48291, 42, 321, 881, 2199]) {
  for (const name of names) {
    const { explicit, suggested } = suggestions(name)
    const brief = {
      ...example,
      algorithm: 2 as const,
      name,
      seed,
      count: 64,
      boundaries: explicit.length ? explicit : suggested,
    }
    const start = performance.now()
    try {
      const output = await generate(brief, { shape: nodeShape })
      results.push({
        name,
        seed,
        ms: Math.round(performance.now() - start),
        id: output.sheet.id,
        size: output.recipes.length,
        geometry: hash(output.scenes),
        warnings: output.sheet.warnings,
      })
    } catch (e) {
      results.push({ name, seed, error: String(e) })
    }
  }
}
const times = results.flatMap((r) => (r.ms ? [r.ms] : [])).sort((a, b) => a - b)
console.log(
  JSON.stringify(
    {
      manifest,
      cpu: cpus()[0]?.model,
      platform: process.platform,
      node: process.version,
      peakKiB: process.resourceUsage().maxRSS,
      firstMs: results[0]?.ms,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1],
      failures: results.length - times.length,
      results,
    },
    null,
    2,
  ),
)
