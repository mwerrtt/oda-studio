import { useSyncExternalStore } from 'react'
import { runSearch } from '../state/search'
import { edit, useStore } from '../state/store'
import { roomState, runTool, type Step } from './tools'

export interface Msg { id: number; role: 'user' | 'assistant'; text: string; images?: string[]; steps?: Step[]; error?: string; changed?: boolean }
export interface AiState { status: 'unknown' | 'off' | 'ready'; needsCode: boolean; busy: boolean; msgs: Msg[] }
type Block = { type: string; [k: string]: unknown }

let state: AiState = { status: 'unknown', needsCode: false, busy: false, msgs: [] }
const subs = new Set<() => void>()
const put = (p: Partial<AiState>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const useAi = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => state)

const CODE = 'oda:erisim-kodu'
export const getCode = () => { try { return localStorage.getItem(CODE) ?? '' } catch { return '' } }
export const setCode = (v: string) => { try { if (v) localStorage.setItem(CODE, v); else localStorage.removeItem(CODE) } catch { /* depolama kapalı */ } put({}) }

export async function probe() {
  try { const r = await fetch('/api/assistant'); const j = r.ok ? await r.json() : null; put({ status: j?.enabled === true ? 'ready' : 'off', needsCode: j?.code === true }) } catch { put({ status: 'off' }) }
}

/* ---------- sohbet döngüsü ---------- */
let history: { role: 'user' | 'assistant'; content: Block[] }[] = [], abort: AbortController | null = null, seq = 0
export const stop = () => abort?.abort()
export function resetChat() { if (state.busy) return; history = []; put({ msgs: [] }) }

async function turn(onText: (t: string) => void, signal: AbortSignal): Promise<{ content: Block[]; stop: string | null }> {
  const r = await fetch('/api/assistant', { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-access-code': encodeURIComponent(getCode()) }, body: JSON.stringify({ messages: history }) })
  if (!r.ok || !r.body) { const j = await r.json().catch(() => null); if (j?.error?.code === 'code') setCode(''); throw new Error(j?.error?.message ?? 'Yardımcıya ulaşılamadı.') }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = ''
  for (;;) {
    const { value, done } = await reader.read(); buf += value ?? ''
    const lines = buf.split('\n'); buf = lines.pop()!
    for (const l of lines) { if (!l) continue; const e = JSON.parse(l); if (e.type === 'text') onText(e.text); else if (e.type === 'done') return { content: e.content, stop: e.stop }; else if (e.type === 'error') throw new Error(e.message) }
    if (done) throw new Error('Bağlantı yarıda kesildi. Yeniden dene.')
  }
}
export async function send(text: string, images: string[] = []) {
  text = text.trim()
  if (state.busy || (!text && !images.length)) return
  const me: Msg = { id: ++seq, role: 'user', text, images }, bot: Msg = { id: ++seq, role: 'assistant', text: '', steps: [] }, start = useStore.getState().project
  // Başarısız turdan sonra geçmiş geçerli kalsın diye başlangıç noktası saklanır.
  const mark = history.length
  let work = start
  const paint = (p: Partial<Msg>) => { Object.assign(bot, p); put({ msgs: state.msgs.map(m => (m.id === bot.id ? { ...bot } : m)) }) }
  put({ busy: true, msgs: [...state.msgs, me, bot] }); abort = new AbortController()
  history.push({ role: 'user', content: [...images.map(u => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: u.slice(u.indexOf(',') + 1) } })), { type: 'text', text: `<room_state>${roomState(start)}</room_state>\n\n${text || 'Ekteki görsele göre yardımcı ol.'}` }] })
  try {
    for (let i = 0; i < 14; i++) {
      const res = await turn(t => paint({ text: bot.text + t }), abort.signal), uses = res.content.filter(b => b.type === 'tool_use')
      if (res.stop === 'max_tokens' && uses.length) throw new Error('Yanıt çok uzadı ve kesildi. Daha küçük bir adım iste.')
      history.push({ role: 'assistant', content: res.content })
      if (res.stop === 'refusal') { paint({ error: 'Yardımcı bu isteği yanıtlamadı. Farklı ifade etmeyi dene.' }); break }
      if (!uses.length) break
      const results: Block[] = []
      for (const u of uses) { const { p, step } = await runTool(work, String(u.name), u.input, q => runSearch(q, 2500, 1)); work = p; paint({ steps: [...bot.steps!, step] }); results.push({ type: 'tool_result', tool_use_id: u.id, content: step.text, ...(step.ok ? {} : { is_error: true }) }) }
      history.push({ role: 'user', content: [...results, { type: 'text', text: `<room_state>${roomState(work)}</room_state>` }] })
      if (bot.text) paint({ text: bot.text.trimEnd() + '\n\n' })
      if (i === 13) paint({ error: 'Yardımcı adım sınırına ulaştı. Devam etmesini isteyebilirsin.' })
    }
  } catch (e) {
    paint({ error: abort.signal.aborted ? 'Durduruldu.' : e instanceof TypeError ? 'Bağlantı kurulamadı. İnterneti kontrol edip yeniden dene.' : (e as Error).message })
    history.length = mark
  } finally {
    // Tüm değişiklikler tek geri alma adımıdır; bu sırada kullanıcı odayı değiştirdiyse onun hâli korunur.
    if (work !== start) { if (useStore.getState().project === start) { edit(() => work); paint({ changed: true }) } else paint({ error: 'Sen odayı değiştirdiğin için yardımcının değişiklikleri uygulanmadı. Yeniden iste.' }) }
    paint({ text: bot.text.trim() }); abort = null; put({ busy: false })
  }
}
