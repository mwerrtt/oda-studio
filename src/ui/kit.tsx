import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

/** Yazarken beklemez; Enter, odak kaybı veya ok tuşuyla uygular. */
export function Num({ label, value, onChange, min = 0, max = 9999, step = 1, unit = 'cm', disabled }: { label: string; value: number | null; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; disabled?: boolean }) {
  const [text, setText] = useState<string | null>(null), shown = value === null ? '' : String(Math.round(value * 10) / 10).replace('.', ',')
  const commit = (raw: string) => { const v = parseFloat(raw.replace(',', '.')); setText(null); if (Number.isFinite(v)) { const c = Math.max(min, Math.min(max, v)); if (c !== value) onChange(c) } }
  return <label className="num"><span>{label}</span><span className="num-box"><input inputMode="decimal" aria-label={`${label}, ${unit === "°" ? "derece" : unit}`} disabled={disabled || value === null} value={text ?? shown} onFocus={e => e.target.select()} onChange={e => setText(e.target.value)} onBlur={e => text !== null && commit(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') { commit(e.currentTarget.value); e.currentTarget.select() } else if (e.key === 'Escape') { setText(null); e.currentTarget.blur() } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && value !== null) { e.preventDefault(); commit(String((parseFloat((text ?? shown).replace(',', '.')) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1))) } }} /><i aria-hidden>{unit}</i></span></label>
}
export function TextField({ label, value, onChange, max = 60, hideLabel }: { label: string; value: string; onChange: (v: string) => void; max?: number; hideLabel?: boolean }) {
  const [text, setText] = useState<string | null>(null), done = () => { if (text !== null && text.trim() && text.trim() !== value) onChange(text.trim()); setText(null) }
  return <label className="text"><span className={hideLabel ? 'sr' : ''}>{label}</span><input maxLength={max} value={text ?? value} onChange={e => setText(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(null) } }} /></label>
}
export function Segment<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void }) {
  return <div className="segment" role="radiogroup" aria-label={label}>{options.map(o => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}
export function Switch({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return <label className="switch"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)} /></label>
}
export function Colors({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return <div className="colors" role="group" aria-label={label}>{options.map(c => <button key={c} type="button" aria-label={`Renk ${c}`} aria-pressed={c === value} style={{ background: c }} onClick={() => onChange(c)} />)}
    <label className="color-any" title="Başka renk"><input type="color" aria-label={`${label}, başka renk`} value={value} onChange={e => onChange(e.target.value)} /></label></div>
}
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector('h2')?.focus(); return () => d.close() }, [])
  return <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-labelledby={id} onCancel={e => { e.preventDefault(); onClose() }} onPointerDown={e => { if (e.target === ref.current) onClose() }}>
    <div className="dialog-in"><header><h2 id={id} tabIndex={-1}>{title}</h2><button type="button" className="icon" aria-label="Kapat" onClick={onClose}><X size={18} /></button></header>{children}</div>
  </dialog>
}
