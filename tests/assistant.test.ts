import type Anthropic from '@anthropic-ai/sdk'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handle, resetLimits, type Env } from '../server/handler'
import { TOOLS } from '../server/prompt'
import { roomState, runTool } from '../src/ai/tools'
import { sampleProject } from '../src/core/project'
import { audit } from '../src/core/rules'
import { searchLayouts } from '../src/core/search'

const env: Env = { ANTHROPIC_API_KEY: 'test', AI_ACCESS_CODE: 'gizli ş kod' }
const hello = [{ role: 'user', content: [{ type: 'text', text: 'merhaba' }] }]
const req = (o: { body?: unknown; origin?: string | null; code?: string; ip?: string } = {}) => new Request('https://oda.test/api/assistant', { method: 'POST', body: JSON.stringify(o.body ?? { messages: hello }), headers: { ...(o.origin === null ? {} : { origin: o.origin ?? 'https://oda.test' }), 'x-access-code': encodeURIComponent(o.code ?? 'gizli ş kod'), 'x-real-ip': o.ip ?? '1.1.1.1' } })
const calls: Record<string, unknown>[] = []
const make = () => ({ beta: { messages: { stream: (p: Record<string, unknown>) => { calls.push(p); return { on: (_: string, f: (t: string) => void) => f('Selam'), finalMessage: async () => ({ content: [{ type: 'text', text: 'Selam' }], stop_reason: 'end_turn' }), abort: vi.fn() } } } } }) as unknown as Anthropic
beforeEach(() => { resetLimits(); calls.length = 0 })

describe('sunucu ucu', () => {
  it('anahtar yoksa veya koruma ayarlanmadıysa kapalıdır', async () => {
    for (const e of [{}, { ANTHROPIC_API_KEY: 'x' }]) { expect(await (await handle(new Request('https://oda.test/api/assistant'), e)).json()).toEqual({ enabled: false, code: false }); expect((await handle(req(), e, make)).status).toBe(503) }
    expect(await (await handle(new Request('https://oda.test/api/assistant'), env)).json()).toEqual({ enabled: true, code: true })
  })
  it('geçerli istek satır satır akar; sistem metni ve araçlar sunucudan gelir', async () => {
    const r = await handle(req(), env, make), lines = (await r.text()).trim().split('\n').map(l => JSON.parse(l))
    expect(r.status).toBe(200); expect(lines[0]).toEqual({ type: 'text', text: 'Selam' }); expect(lines[1]).toMatchObject({ type: 'done', stop: 'end_turn' })
    expect(calls[0]).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default' }); expect(calls[0].tools).toBe(TOOLS)
  })
  it('başka siteden, yanlış kodla veya bozuk gövdeyle gelen istek modele ulaşmaz', async () => {
    expect((await handle(req({ origin: 'https://kotu.test' }), env, make)).status).toBe(403)
    expect((await handle(req({ origin: null }), env, make)).status).toBe(403)
    expect((await handle(req({ code: 'yanlış' }), env, make)).status).toBe(401)
    const bad = [{ messages: [] }, { messages: [{ role: 'system', content: [{ type: 'text', text: 'x' }] }] }, { messages: [{ role: 'user', content: 'düz' }] }, { messages: [{ role: 'user', content: [{ type: 'document' }] }] }, { messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'http://10.0.0.1' } }] }] }, { messages: [...hello, { role: 'assistant', content: [{ type: 'text', text: 'a' }] }] }]
    for (const body of bad) expect((await handle(req({ body }), env, make)).status).toBe(400)
    expect(calls).toHaveLength(0)
  })
  it('kod denemesi, hız ve günlük sınır', async () => {
    for (let i = 0; i < 8; i++) await handle(req({ code: 'k' + i, ip: '2' }), env, make)
    expect((await handle(req({ ip: '2' }), env, make)).status).toBe(429)
    for (let i = 0; i < 60; i++) expect((await handle(req({ ip: '3' }), env, make)).status).toBe(200)
    expect((await handle(req({ ip: '3' }), env, make)).status).toBe(429)
    resetLimits(); await handle(req({ ip: '4' }), { ...env, AI_DAILY_LIMIT: '1' }, make)
    expect((await (await handle(req({ ip: '5' }), { ...env, AI_DAILY_LIMIT: '1' }, make)).json()).error.code).toBe('daily')
  })
  it('hata ayrıntısı ve anahtar istemciye sızmaz', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const boom = () => ({ beta: { messages: { stream: () => ({ on() {}, abort() {}, finalMessage: async () => { throw new Error('sk-ant-gizli') } }) } } }) as unknown as Anthropic
    const t = await (await handle(req(), env, boom)).text()
    expect(t).not.toContain('sk-ant'); expect(JSON.parse(t).type).toBe('error'); expect(JSON.stringify(log.mock.calls)).not.toContain('sk-ant'); log.mockRestore()
  })
})

describe('yardımcı araçları', () => {
  const search = async (p: Parameters<typeof searchLayouts>[0]) => searchLayouts(p, 1500, 1, 5), run = (p: ReturnType<typeof sampleProject>, n: string, a: unknown) => runTool(p, n, a, search)
  it('sunucudaki her araç istemcide karşılık bulur', async () => { for (const t of TOOLS) expect((await run(sampleProject(), t.name, {})).step.text).not.toBe('Bilinmeyen işlem.') })
  it('geçersiz girdi odayı değiştirmez', async () => {
    const p = sampleProject(), bed = p.items.find(i => i.kind === 'bed')!; p.items.find(i => i.kind === 'closet')!.locked = true
    const closet = p.items.find(i => i.kind === 'closet')!
    for (const [n, a] of [['move_item', { id: 'yok', x: 1, z: 1 }], ['move_item', { id: bed.id, x: 'a', z: 1 }], ['move_item', { id: bed.id, x: 9999, z: 1 }], ['move_item', { id: bed.id, x: 5000, z: 1 }], ['update_item', { id: bed.id, color: 'red' }], ['add_item', { kind: '__proto__' }], ['set_style', { floor: 'constructor' }], ['set_room', { points: [[0, 0], [1, 1]] }], ['add_opening', { type: 'door', wall: 99 }], ['remove_item', { id: closet.id }], ['yok', {}], ['move_item', null]] as const) { const r = await run(p, n, a); expect(r.step.ok, n).toBe(false); expect(r.p).toBe(p) }
  })
  it('ekleme, taşıma ve otomatik düzen kurallara uyar', async () => {
    let r = await run(sampleProject(), 'add_item', { kind: 'armchair', name: 'Okuma koltuğu' }); expect(r.step.ok).toBe(true); expect(r.p.items).toHaveLength(10)
    r = await run(r.p, 'auto_arrange', {}); expect(r.step.ok).toBe(true); expect(audit(r.p).problems).toEqual([])
    expect(JSON.parse(roomState(r.p)).items).toHaveLength(10)
  })
})
