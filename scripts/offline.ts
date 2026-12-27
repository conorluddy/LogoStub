import { readFileSync as read, writeFileSync as write, readdirSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const dist = 'apps/web/dist'
const files = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((f) =>
  /\.(ttf|css|js|wasm|json|txt|html)$/.test(f),
)
const dependencies = [
  'react',
  'react-dom',
  'scheduler',
  'graphemer',
  'zod',
  '@noble/hashes',
  'lucide-react',
  'harfbuzzjs',
]
const notices = [
  'packages/catalogue/inventory.LICENSE',
  'packages/geometry/notices/HarfBuzz.txt',
  'packages/geometry/notices/Apache-2.0.txt',
  ...files.filter((f) => f.startsWith('licenses/')).map((f) => join(dist, f)),
  ...dependencies.map((d) => 'node_modules/' + d + '/LICENSE'),
]
  .map((f) => f + '\n\n' + read(f, 'utf8'))
  .join('\n\n')
write(join(dist, 'notices.txt'), notices)
const title = 'LogoStub — Wordmark studio'
const base = process.env.LOGOSTUB_BASE ?? '/LogoStub/'
assert.match(base, /^\/(?:[A-Za-z0-9._-]+\/)*$/)
const icon = read('apps/web/src/brand.svg').toString('base64')
const workerPath = files.find((f) => f.startsWith('assets/worker-') && f.endsWith('.js'))!
const asText = (path: string) => read(join(dist, path), 'utf8')
const fontData = Object.fromEntries(
  files
    .filter((f) => f.endsWith('.ttf') || f.endsWith('.wasm'))
    .map((f) => [base + f, read(join(dist, f)).toString('base64')]),
)
const css = asText(files.find((f) => f.endsWith('.css'))!).replace(
  /url\((\/[^)]+\.ttf)\)/g,
  (_, path) => 'url(data:font/ttf;base64,' + fontData[path] + ')',
)
const worker = 'self.logoStubAssets=' + JSON.stringify(fontData) + ';\n' + asText(workerPath)
const entry = asText(files.find((f) => f.startsWith('assets/index-') && f.endsWith('.js'))!)
const js = entry
assert.ok(
  !css.includes('undefined') &&
    js.includes('inlineWorker') &&
    js.includes('inlineNotices') &&
    worker.includes('logoStubAssets'),
  'Check the standalone bundle and licence URLs',
)
const pack = (s: string) => Buffer.from(s).toString('base64')
const offline = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${icon}"><title>${title}</title>
<style>${css}</style></head>
<body><div id="root"></div><script type="module">
const file=(data,type)=>URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type}))
globalThis.inlineWorker=file("${pack(worker)}","text/javascript")
globalThis.inlineNotices=file("${pack(notices)}","text/plain;charset=utf-8");
${js.replace(/<\/script/gi, '<\\/script')}
</script></body></html>`
mkdirSync('output', { recursive: true })
write('output/LogoStub.html', offline)
write(join(dist, 'LogoStub.html'), offline)

// Cache only the explicitly enumerated production build, never arbitrary requests.
const key = 'logostub-' + base + '-' + createHash('sha256').update(offline).digest('hex').slice(0, 20)
write(
  join(dist, 'sw.js'),
  `const key=${JSON.stringify(key)}
const files=${JSON.stringify([base, base + 'notices.txt', ...files.map((f) => base + f)])}
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll(files))))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const old of await caches.keys())if(old.startsWith(${JSON.stringify('logostub-' + base + '-')})&&old!==key)await caches.delete(old)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url)
 if(event.request.method==='GET'&&url.origin===self.location.origin&&files.includes(url.pathname)&&!url.search)
 event.respondWith(caches.open(key).then(cache=>cache.match(event.request,{ignoreVary:true})).then(result=>result||fetch(event.request)))
})`,
)
