import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'serve' && !isPreview ? '/' : (process.env.LOGOSTUB_BASE ?? '/LogoStub/'),
  publicDir: fileURLToPath(new URL('../../fixtures/v1', import.meta.url)),
  worker: { format: 'es' },
  optimizeDeps: {
    include: [
      'react',
      'react/jsx-dev-runtime',
      'react-dom/client',
      'lucide-react',
      'zod',
      '@noble/hashes/sha256',
      '@noble/hashes/utils',
      'harfbuzzjs/hb.js',
      'harfbuzzjs/hbjs.js',
      'graphemer',
    ],
  },
  build: { target: 'es2022' },
}))
