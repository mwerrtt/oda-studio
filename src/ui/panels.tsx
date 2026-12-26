import { AlertTriangle, Check, CheckCircle2, DoorOpen, LoaderCircle, Lock, LockOpen, Plus, Search, Trash2, AppWindow } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CATALOG, FLOORS, GROUPS, KINDS, WALL_COLORS } from '../core/catalog'
import { boxOf, polyArea, wallsOf } from '../core/geometry'
import { shapeRoom, type Corner, type ShapeKind } from '../core/room'
import type { Layout } from '../core/search'
import { compassTo } from '../core/sun'
import type { FloorKind, ItemKind, Project } from '../core/types'
import { runSearch } from '../state/search'
import { addItem, applyLayout, auditOf, edit, select, setPoints, startPlacing, toast, useStore } from '../state/store'
import { Colors, Num, Segment } from './kit'
import { PlanThumb } from './PlanArt'

const tr = (s: string) => s.toLocaleLowerCase('tr')
export const m2 = (v: number) => v.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' m²'

/* ---------- oda ---------- */
export interface ShapeForm { kind: ShapeKind; corner: Corner; w: number; d: number; nw: number; nd: number }
const SHAPES: { value: ShapeKind; name: string }[] = [{ value: 'rect', name: 'Dikdörtgen' }, { value: 'l', name: 'L' }, { value: 't', name: 'T' }, { value: 'u', name: 'U' }]
export const shapePoints = (f: ShapeForm) => shapeRoom(f.kind, f.w, f.d, f.nw, f.nd, f.corner)
export function ShapePicker({ form, onChange }: { form: ShapeForm; onChange: (f: ShapeForm) => void }) {
  const up = (p: Partial<ShapeForm>) => onChange({ ...form, ...p })
  return <div className="stack">
    <Segment label="Oda biçimi" value={form.kind} onChange={kind => up({ kind })} options={SHAPES.map(s => ({ value: s.value, title: s.name, label: <><svg viewBox="-2 -2 28 28" width="22" height="22" aria-hidden><path d={'M' + shapeRoom(s.value, 24, 24, s.value === 'l' ? 11 : 7, 10, form.corner).map(p => p.join(' ')).join('L') + 'Z'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg><span>{s.name}</span></> }))} />
    <div className="grid2"><Num label="En" value={form.w} min={120} max={1500} step={5} onChange={w => up({ w })} /><Num label="Boy" value={form.d} min={120} max={1500} step={5} onChange={d => up({ d })} /></div>
    {form.kind !== 'rect' && <div className="grid2"><Num label={form.kind === 't' ? 'Yan boşluk eni' : 'Girinti eni'} value={form.nw} min={20} max={form.w - 20} step={5} onChange={nw => up({ nw })} /><Num label="Girinti boyu" value={form.nd} min={20} max={form.d - 20} step={5} onChange={nd => up({ nd })} /></div>}
    {form.kind === 'l' && <Segment label="Girintinin köşesi" value={form.corner} onChange={corner => up({ corner })} options={[{ value: 'tl', label: 'Sol üst' }, { value: 'tr', label: 'Sağ üst' }, { value: 'bl', label: 'Sol alt' }, { value: 'br', label: 'Sağ alt' }]} />}
  </div>
}
export function RoomPanel() {
  const p = useStore(s => s.project), placing = useStore(s => s.placing), sel = useStore(s => s.selection), b = boxOf(p.room.points), walls = wallsOf(p.room)
  const [form, setForm] = useState<ShapeForm | null>(null), [err, setErr] = useState('')
  const open = () => { const w = b.r - b.l, d = b.b - b.t; setForm({ kind: p.room.points.length === 4 ? 'rect' : 'l', corner: 'tl', w, d, nw: Math.round(w * 0.35), nd: Math.round(d * 0.3) }); setErr('') }
  return <>
    <section><h3>Ölçüler</h3>
      <p className="fact"><b>{m2(Math.abs(polyArea(p.room.points)) / 1e4)}</b> {p.room.points.length} duvar, {Math.round(b.r - b.l)} × {Math.round(b.b - b.t)} cm</p>
      <p className="note">Plandaki bir duvarı sürükle veya seçip uzunluğunu yaz. Duvara dayalı eşyalar onunla birlikte gider.</p>
      {form ? <div className="stack boxed"><ShapePicker form={form} onChange={f => { setForm(f); setErr('') }} />{err && <p className="error">{err}</p>}
        <div className="row"><button className="btn primary" onClick={() => { const e = setPoints(shapePoints(form)); if (e) setErr(e); else setForm(null) }}>Biçimi uygula</button><button className="btn" onClick={() => setForm(null)}>Vazgeç</button></div></div>
        : <button className="btn" onClick={open}>Biçimi değiştir</button>}
      <Num label="Tavan yüksekliği" value={p.room.height} min={180} max={600} step={5} onChange={height => edit(q => ({ ...q, room: { ...q.room, height } }))} />
    </section>
    <section><h3>Kapı ve pencere</h3>
      <div className="row"><button className="btn" aria-pressed={placing === 'door'} onClick={() => startPlacing('door')}><DoorOpen size={16} />Kapı ekle</button><button className="btn" aria-pressed={placing === 'window'} onClick={() => startPlacing('window')}><AppWindow size={16} />Pencere ekle</button></div>
      {p.openings.length ? <ul className="list">{p.openings.map(o => <li key={o.id}><button aria-pressed={sel?.id === o.id} onClick={() => select({ type: 'opening', id: o.id })}>{o.type === 'door' ? <DoorOpen size={16} /> : <AppWindow size={16} />}<span>{o.type === 'door' ? 'Kapı' : 'Pencere'}</span><small>{o.width} × {o.height} cm, {Math.round(walls[o.wall]?.length ?? 0)} cm duvarda</small></button></li>)}</ul>
        : <p className="note">Kapıyı ekle ki yürüyüş yolu oradan hesaplansın. Güneş de yalnızca pencereden girer.</p>}
    </section>
    <section><h3>Zemin</h3><Segment label="Zemin" value={p.style.floor} onChange={floor => edit(q => ({ ...q, style: { ...q.style, floor } }))} options={(Object.keys(FLOORS) as FloorKind[]).map(k => ({ value: k, label: FLOORS[k] }))} /></section>
    <section><h3>Duvar rengi</h3><Colors label="Duvar rengi" value={p.style.wall} options={WALL_COLORS} onChange={wall => edit(q => ({ ...q, style: { ...q.style, wall } }))} /></section>
    <section><h3>Yön</h3><label className="range"><span>Planın üst kenarı <b>{compassTo(p.north)}</b> bakıyor</span><input type="range" min={0} max={345} step={15} value={p.north} onChange={e => edit(q => ({ ...q, north: Number(e.target.value) }))} /></label><p className="note">Telefonunun pusulasıyla üst duvara dönüp dereceyi oku. Güneşin odaya ne zaman girdiği buna göre hesaplanır.</p></section>
  </>
}

/* ---------- eşya ---------- */
const thumbs = new Map<ItemKind, Project>()
function kindThumb(k: ItemKind): Project {
  let p = thumbs.get(k)
  if (!p) { const s = CATALOG[k]; thumbs.set(k, (p = { id: k, name: '', room: { points: [], height: 0 }, items: [{ id: k, name: s.name, kind: k, w: s.w, d: s.d, h: s.h, x: 0, z: 0, r: 0, color: s.color }], openings: [], style: { wall: '#ffffff', floor: 'oak' }, north: 0, passage: 60 })) }
  return p
}
export function ItemsPanel() {
  const p = useStore(s => s.project), sel = useStore(s => s.selection), [q, setQ] = useState(''), a = auditOf(p), bad = new Set(a.problems.flatMap(x => x.items))
  const hits = KINDS.filter(k => !q || tr(`${CATALOG[k].name} ${CATALOG[k].group} ${CATALOG[k].words ?? ''}`).includes(tr(q.trim())))
  return <>
    <section><h3>Ekle</h3>
      <label className="search"><Search size={16} /><input type="search" placeholder="Eşya ara" aria-label="Eşya ara" value={q} onChange={e => setQ(e.target.value)} /></label>
      {!hits.length && <p className="note">“{q}” bulunamadı. Ölçülerini kendin vermek için <button className="link" onClick={() => { addItem('custom', { name: q.slice(0, 40) }); setQ('') }}>özel eşya olarak ekle</button>.</p>}
      {GROUPS.map(g => { const ks = hits.filter(k => CATALOG[k].group === g); return ks.length ? <div key={g}><h4>{g}</h4><div className="catalog">{ks.map(k => { const s = CATALOG[k], f = 210, i = kindThumb(k).items[0]; return <button key={k} onClick={() => addItem(k)} title={`${s.name} ekle`}><CatalogArt kind={k} scale={f} item={i} /><span>{s.name}</span><small>{s.w} × {s.d}</small></button> })}</div></div> : null })}
    </section>
    <section><h3>Odadakiler</h3>
      {p.items.length ? <ul className="list">{p.items.map(o => <li key={o.id}><button aria-pressed={sel?.id === o.id} onClick={() => select({ type: 'item', id: o.id })}><i className="dot" style={{ background: o.color }} /><span>{o.name}</span><small>{o.w} × {o.d}</small>{o.locked && <Lock size={14} aria-label="Kilitli" />}{bad.has(o.id) && <AlertTriangle size={15} className="warn" aria-label="Sorunlu" />}</button></li>)}</ul> : <p className="note">Oda boş. Yukarıdan bir eşya seç.</p>}
    </section>
  </>
}
import { ItemArt } from './PlanArt'
function CatalogArt({ item, scale }: { kind: ItemKind; scale: number; item: Project['items'][number] }) { const v = Math.max(scale * 0.42, item.w, item.d) + 12; return <svg viewBox={`${-v / 2} ${-v / 2} ${v} ${v}`} aria-hidden><ItemArt o={item} /></svg> }

/* ---------- düzen ---------- */
export function LayoutPanel() {
  const p = useStore(s => s.project), a = auditOf(p), [busy, setBusy] = useState(false), [found, setFound] = useState<{ base: string; list: Layout[] } | null>(null)
  // Eşya veya oda değişirse eski öneriler geçersizdir; yalnızca konum değişikliği öneriyi bozmaz.
  const base = useMemo(() => JSON.stringify([p.id, p.room, p.openings, p.passage, p.items.map(o => [o.id, o.w, o.d, o.h, o.locked ? [o.x, o.z, o.r] : 0])]), [p]), list = found?.base === base ? found.list : null
  const locked = p.items.filter(o => o.locked).length, movable = p.items.length - locked
  const run = async () => { setBusy(true); try { const l = await runSearch(p); setFound({ base, list: l }) } catch { toast('Arama çalışmadı. Sayfayı yenileyip yeniden dene.') } finally { setBusy(false) } }
  return <>
    <section><h3>Denetim</h3>
      <div className={'verdict ' + (a.ok ? 'ok' : 'bad')}>{a.ok ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}<div><b>{a.ok ? 'Oda rahat kullanılıyor' : `${a.problems.length} sorun var`}</b><span>{m2(a.walkArea)} yürünebilir alan, tabanın %{Math.round(a.free * 100)}’i boş</span></div></div>
      {!!a.problems.length && <ul className="problems">{a.problems.map(x => <li key={x.key}><button className={x.level} disabled={!x.items.length} onClick={() => select({ type: 'item', id: x.items[0] })}>{x.text}</button></li>)}</ul>}
      <Segment label="Yürüyüş yolu genişliği" value={String(p.passage)} onChange={v => edit(q => ({ ...q, passage: Number(v) }))} options={['50', '60', '70', '80'].map(v => ({ value: v, label: `${v} cm` }))} />
      <p className="note">Yol genişliği. 60 cm bir kişinin rahat geçtiği ölçüdür, tekerlekli sandalye için 80 cm seç. Plandaki yeşil alan yürüyebildiğin yerdir.</p>
    </section>
    <section><h3>Düzen öner</h3>
      <button className="btn primary big" disabled={busy || movable < 1} onClick={run}>{busy ? <><LoaderCircle size={17} className="spin" />Aranıyor</> : list ? 'Yeni düzenler bul' : 'Düzenleri bul'}</button>
      <p className="note">{movable < 1 ? 'Yeri değişebilecek eşya yok.' : locked ? `${locked} eşya kilitli, yeri değişmeyecek.` : 'Yeri değişmesin istediğin eşyayı seçip kilitle.'}</p>
      {list && !list.length && <p className="error">Bu eşyalarla {p.passage} cm yol bırakan düzen bulunamadı. Bir eşyayı çıkar, küçült veya yolu daralt.</p>}
      {!!list?.length && <div className="layouts">{list.map((l, i) => { const on = p.items.every(o => { const q = l.places[o.id]; return !q || (Math.abs(q.x - o.x) < 0.2 && Math.abs(q.z - o.z) < 0.2 && q.r === o.r) }); return <button key={i} aria-pressed={on} onClick={() => applyLayout(l)}><PlanThumb project={p} items={p.items.map(o => ({ ...o, ...l.places[o.id] }))} /><span>{on && <Check size={14} />}{m2(l.walkArea)} yürüme alanı</span></button> })}</div>}
    </section>
  </>
}
export { Lock, LockOpen, Plus, Trash2 }
