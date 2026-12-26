import { AlertTriangle, Check, ImagePlus, Send, Square, Undo2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getCode, resetChat, send, setCode, stop, useAi } from '../ai/client'
import { toast, undo } from '../state/store'

const IDEAS = ['Bu düzenin en zayıf yanı ne, nasıl düzeltirsin?', 'Yatağı girişten görünmeyecek şekilde yerleştir', 'Pencere önüne bir okuma köşesi kur', 'Renkleri sakin, doğal tonlara çevir']
function shrink(file: File): Promise<string> {
  return createImageBitmap(file).then(b => { const k = Math.min(1, 1500 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close(); return c.toDataURL('image/jpeg', 0.82) })
}
const Rich = ({ text }: { text: string }) => <>{text.split('\n').filter(l => l.trim()).map((l, i) => { const li = /^\s*(?:[-*•]|\d+[.)])\s+/.test(l), body = l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/^#+\s*/, ''); return <p key={i} className={li ? 'li' : ''}>{body.split(/(\*\*[^*]+\*\*)/).map((s, j) => s.startsWith('**') && s.endsWith('**') ? <b key={j}>{s.slice(2, -2)}</b> : s)}</p> })}</>

export function Assistant() {
  const ai = useAi(), [text, setText] = useState(''), [imgs, setImgs] = useState<string[]>([]), [code, setCodeText] = useState(''), end = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [ai.msgs])
  if (ai.needsCode && !getCode()) return <section><h3>Erişim kodu</h3><p className="note">Yardımcı ücretli bir servis kullandığı için kodla açılır. Kodu site sahibinden alabilirsin.</p><form className="row" onSubmit={e => { e.preventDefault(); if (code.trim()) setCode(code.trim()) }}><label className="text"><span className="sr">Erişim kodu</span><input type="password" autoComplete="off" value={code} onChange={e => setCodeText(e.target.value)} /></label><button className="btn primary">Aç</button></form></section>
  const go = (t: string) => { void send(t, imgs); setText(''); setImgs([]) }
  return <div className="chat">
    <div className="chat-log" aria-live="polite">
      {!ai.msgs.length && <div className="chat-empty"><p>Ne istediğini yaz; yardımcı odayı kendisi düzenler. Elindeki plan çiziminin fotoğrafını ekleyip odayı ondan da kurdurabilirsin.</p>{IDEAS.map(t => <button key={t} onClick={() => go(t)}>{t}</button>)}<p className="note">Yazdıkların, odanın ölçüleri ve eklediğin görseller yanıt üretmek için Anthropic’e gönderilir.</p></div>}
      {ai.msgs.map((m, i) => <div key={m.id} className={'msg ' + m.role}>
        {!!m.images?.length && <div className="msg-imgs">{m.images.map((u, j) => <img key={j} src={u} alt="Eklediğin görsel" />)}</div>}
        {m.role === 'user' ? <p>{m.text}</p> : <Rich text={m.text} />}
        {!!m.steps?.length && <ul>{m.steps.map((s, j) => <li key={j} className={s.ok ? '' : 'bad'}>{s.ok ? <Check size={14} /> : <X size={14} />}{s.text}</li>)}</ul>}
        {m.error && <p className="error"><AlertTriangle size={15} />{m.error}</p>}
        {ai.busy && i === ai.msgs.length - 1 && <p className="thinking">{m.steps?.length ? 'Düzenliyor' : m.text ? 'Yazıyor' : 'Düşünüyor'}</p>}
        {m.changed && !ai.busy && i === ai.msgs.length - 1 && <button className="btn small" onClick={undo}><Undo2 size={14} />Değişiklikleri geri al</button>}
      </div>)}
      <div ref={end} />
    </div>
    <form className="composer" onSubmit={e => { e.preventDefault(); if (!ai.busy) go(text) }}>
      {!!imgs.length && <div className="msg-imgs">{imgs.map((u, i) => <button type="button" key={i} aria-label="Görseli kaldır" onClick={() => setImgs(imgs.filter((_, j) => j !== i))}><img src={u} alt="" /><X size={12} /></button>)}</div>}
      <textarea rows={2} aria-label="Mesaj" placeholder="Örneğin: çalışma masasını pencerenin önüne al" value={text} maxLength={4000} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!ai.busy && (text.trim() || imgs.length)) go(text) } }} />
      <div className="row"><button type="button" className="icon" aria-label="Görsel ekle" title="Plan çizimi veya fotoğraf ekle" onClick={() => file.current?.click()} disabled={imgs.length >= 3}><ImagePlus size={18} /></button>{!!ai.msgs.length && !ai.busy && <button type="button" className="link" onClick={resetChat}>Yeni sohbet</button>}
        {ai.busy ? <button type="button" className="btn" onClick={stop}><Square size={14} />Durdur</button> : <button className="btn primary" disabled={!text.trim() && !imgs.length}><Send size={15} />Gönder</button>}</div>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={async e => { const fs = [...(e.target.files ?? [])].slice(0, 3 - imgs.length); e.target.value = ''; try { const n = await Promise.all(fs.map(shrink)); setImgs(v => [...v, ...n].slice(0, 3)) } catch { toast('Görsel açılamadı. JPG veya PNG dene.') } }} />
    </form>
  </div>
}
