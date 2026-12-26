import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { loadEnv, type Connect, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import { handle } from './server/handler.ts'

/** Yerelde (dev ve preview) /api/assistant ucunu yayındaki işleyiciyle çalıştırır. */
function localApi(env: Record<string, string>): Plugin {
  const run = async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
    const ctl = new AbortController(); res.on('close', () => ctl.abort())
    const r = await handle(new Request(`http://${req.headers.host}${(req as Connect.IncomingMessage).originalUrl ?? req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined, signal: ctl.signal }), env)
    res.writeHead(r.status, Object.fromEntries(r.headers))
    if (r.body) for await (const c of Readable.fromWeb(r.body as ReadableStream)) res.write(c)
    res.end()
  }
  const use = (m: Connect.Server) => { m.use('/api/assistant', (q, s) => { run(q, s).catch(e => { console.error(e); if (!s.headersSent) s.statusCode = 500; s.end() }) }) }
  return { name: 'yerel-api', configureServer: s => use(s.middlewares), configurePreviewServer: s => use(s.middlewares) }
}
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Paylaşım görseli tam adres ister: Vercel alan adını kendisi verir.
  process.env.VITE_SITE_URL ??= env.VITE_SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '')
  return {
    plugins: [react(), localApi(env), VitePWA({
      registerType: 'prompt', injectRegister: false, includeAssets: ['icon.svg', 'icon-180.png'],
      manifest: { name: 'Oda Studio', short_name: 'Oda Studio', description: 'Odanı ölçüsüyle kur, içinde gez.', lang: 'tr', start_url: '/', display: 'standalone', background_color: '#d5dbde', theme_color: '#ffffff', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,woff2}'], navigateFallbackDenylist: [/^\/api\//], maximumFileSizeToCacheInBytes: 3_000_000 },
    })],
    worker: { format: 'es' as const },
    build: { target: 'es2022', chunkSizeWarningLimit: 900 },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  }
})
