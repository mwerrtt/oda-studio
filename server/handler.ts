import Anthropic from '@anthropic-ai/sdk'
import { createHash, timingSafeEqual } from 'node:crypto'
import { SYSTEM, TOOLS } from './prompt.js'

export interface Env { ANTHROPIC_API_KEY?: string; AI_ACCESS_CODE?: string; AI_PUBLIC?: string; AI_MODEL?: string; AI_DAILY_LIMIT?: string; ALLOWED_ORIGINS?: string }
type Param = Anthropic.Beta.BetaMessageParam

const MAX_BODY = 4_000_000, MAX_MESSAGES = 80, WINDOW = 10 * 60_000, PER_WINDOW = 60, BAD_CODES = 8
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } })
const fail = (status: number, code: string, message: string, headers?: Record<string, string>) => json(status, { error: { code, message } }, headers)

/* Sayaçlar bu sunucu örneğinin belleğindedir; kesin harcama tavanı Claude Console'daki sınırdır. */
const hits = new Map<string, { n: number; bad: number; reset: number }>()
let day = { key: '', n: 0 }
export function resetLimits() { hits.clear(); day = { key: '', n: 0 } }
function bucket(ip: string) {
  const now = Date.now()
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
  let b = hits.get(ip)
  if (!b || b.reset < now) hits.set(ip, (b = { n: 0, bad: 0, reset: now + WINDOW }))
  return b
}
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())
const enabled = (env: Env) => !!env.ANTHROPIC_API_KEY && (!!env.AI_ACCESS_CODE || env.AI_PUBLIC === 'true')

function originOk(req: Request, env: Env): boolean {
  const o = req.headers.get('origin')
  if (!o) return false
  if (env.ALLOWED_ORIGINS?.split(',').map(s => s.trim()).includes(o)) return true
  try { return new URL(o).host === (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host) } catch { return false }
}

const ASSISTANT = new Set(['text', 'tool_use', 'thinking', 'redacted_thinking', 'fallback']), USER = new Set(['text', 'image', 'tool_result'])
/** Yalnızca bu uygulamanın ürettiği biçimdeki geçmişi kabul eder. */
export function validMessages(v: unknown): v is Param[] {
  if (!Array.isArray(v) || !v.length || v.length > MAX_MESSAGES || v[v.length - 1]?.role !== 'user') return false
  let images = 0
  return v.every(m => {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || !Array.isArray(m.content) || !m.content.length || m.content.length > 60 || Object.keys(m).length !== 2) return false
    return m.content.every((b: Record<string, unknown>) => {
      if (!b || typeof b.type !== 'string' || !(m.role === 'user' ? USER : ASSISTANT).has(b.type)) return false
      if (b.type === 'text') return typeof b.text === 'string' && b.text.length <= 60_000
      if (b.type === 'tool_result') return typeof b.content === 'string' && b.content.length <= 20_000
      if (b.type === 'image') { const src = b.source as Record<string, unknown> | undefined; return ++images <= 6 && src?.type === 'base64' && src.media_type === 'image/jpeg' && typeof src.data === 'string' }
      return true
    })
  })
}

/** GET: yardımcı açık mı. POST: bir model turu; yanıt satır satır JSON akar. */
export async function handle(req: Request, env: Env, make = (apiKey: string) => new Anthropic({ apiKey, maxRetries: 2 })): Promise<Response> {
  if (req.method === 'GET') return json(200, { enabled: enabled(env), code: !!env.AI_ACCESS_CODE })
  if (req.method !== 'POST') return fail(405, 'method', 'Desteklenmeyen istek.', { allow: 'GET, POST' })
  if (!enabled(env)) return fail(503, 'disabled', 'Yardımcı bu sitede açık değil.')
  if (!originOk(req, env)) return fail(403, 'origin', 'İstek bu siteden gelmiyor.')

  const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'yerel', b = bucket(ip), wait = { 'retry-after': String(Math.ceil((b.reset - Date.now()) / 1000)) }
  if (b.n >= PER_WINDOW || b.bad >= BAD_CODES) return fail(429, 'rate', 'Kısa sürede çok istek gönderildi. Birkaç dakika sonra yeniden dene.', wait)
  if (env.AI_ACCESS_CODE && !same(req.headers.get('x-access-code') ?? '', encodeURIComponent(env.AI_ACCESS_CODE))) { if (req.headers.get('x-access-code')) b.bad++; return fail(401, 'code', 'Erişim kodu yanlış.') }
  b.n++
  const today = new Date().toISOString().slice(0, 10), limit = Number(env.AI_DAILY_LIMIT) || 400
  if (day.key !== today) day = { key: today, n: 0 }
  if (day.n >= limit) return fail(429, 'daily', 'Yardımcının günlük sınırı doldu. Yarın yeniden dene.')

  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'size', 'İstek çok büyük. Görselleri azalt veya yeni sohbet başlat.')
  let messages: unknown
  try { const raw = await req.text(); if (raw.length > MAX_BODY) return fail(413, 'size', 'İstek çok büyük. Görselleri azalt veya yeni sohbet başlat.'); messages = JSON.parse(raw)?.messages } catch { return fail(400, 'body', 'İstek okunamadı.') }
  if (!validMessages(messages)) return fail(400, 'body', 'Sohbet geçmişi geçersiz. Yeni sohbet başlat.')
  day.n++

  const model = env.AI_MODEL || 'claude-opus-5-5', client = make(env.ANTHROPIC_API_KEY!)
  const stream = client.beta.messages.stream({
    model, max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages, cache_control: { type: 'ephemeral' }, output_config: { effort: 'medium' },
    // Güvenlik sınıflandırıcısı reddederse API isteği uygun modelle yeniden çalıştırır (Haiku'da yok).
    ...(/opus-5|sonnet-5-5|fable/.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
  })
  req.signal.addEventListener('abort', () => stream.abort())
  const enc = new TextEncoder()
  return new Response(new ReadableStream<Uint8Array>({
    async start(ctl) {
      const send = (o: unknown) => { try { ctl.enqueue(enc.encode(JSON.stringify(o) + '\n')) } catch { /* istemci ayrıldı */ } }
      stream.on('text', text => send({ type: 'text', text }))
      try { const m = await stream.finalMessage(); send({ type: 'done', content: m.content, stop: m.stop_reason }) }
      catch (e) { if (!(e instanceof Anthropic.APIUserAbortError)) { console.error('AI isteği başarısız', e instanceof Anthropic.APIError ? `${e.status} ${e.type ?? ''}` : (e as Error)?.name); send({ type: 'error', message: explain(e) }) } }
      try { ctl.close() } catch { /* zaten kapalı */ }
    },
    cancel() { stream.abort() },
  }), { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
}
function explain(e: unknown): string {
  if (e instanceof Anthropic.RateLimitError) return 'Yardımcı şu an yoğun. Bir dakika sonra yeniden dene.'
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return 'Yardımcının API anahtarı çalışmıyor. Site sahibinin ayarı düzeltmesi gerekiyor.'
  if (e instanceof Anthropic.BadRequestError) return 'İstek işlenemedi. Yeni sohbet başlatıp yeniden dene.'
  if (e instanceof Anthropic.APIConnectionError) return 'Yapay zekâ servisine bağlanılamadı. Yeniden dene.'
  return 'Yardımcı yanıt veremedi. Biraz sonra yeniden dene.'
}
