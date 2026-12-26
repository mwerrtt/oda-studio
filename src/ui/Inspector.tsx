import { Copy, Lock, LockOpen, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import { ITEM_COLORS } from '../core/catalog'
import { wallsOf } from '../core/geometry'
import { fitsDoor, wallGaps } from '../core/measure'
import { placementError } from '../core/rules'
import type { Item, Opening } from '../core/types'
import { auditOf, duplicateItem, edit, patchItem, patchOpening, removeSelected, rotateItem, resizeWall, select, toast, useStore } from '../state/store'
import { Colors, Num, TextField } from './kit'

export function Inspector() {
  const p = useStore(s => s.project), sel = useStore(s => s.selection)
  const item = sel?.type === 'item' && p.items.find(i => i.id === sel.id), op = sel?.type === 'opening' && p.openings.find(o => o.id === sel.id)
  if (item) return <ItemBox key={item.id} o={item} />
  if (op) return <OpeningBox key={op.id} o={op} />
  if (sel?.type === 'wall') return <WallBox key={sel.id} index={sel.id} />
  return null
}
const Head = ({ title }: { title: string }) => <header className="insp-head"><h2>{title}</h2><button className="icon" aria-label="Seçimi bırak" onClick={() => select(null)}><X size={18} /></button></header>

function ItemBox({ o }: { o: Item }) {
  const p = useStore(s => s.project), g = wallGaps(p, o), problems = auditOf(p).problems.filter(x => x.items.includes(o.id)), door = fitsDoor(o, p.openings.filter(x => x.type === 'door')), off = !!o.locked
  const size = (k: 'w' | 'd' | 'h', v: number) => patchItem(o.id, { [k]: Math.round(v * 10) / 10 })
  const move = (dx: number, dz: number) => { const next = { ...o, x: o.x + dx, z: o.z + dz }, err = placementError(p, next); if (err && !placementError(p, o)) toast(`${err}. Ölçü uygulanmadı.`); else patchItem(o.id, { x: next.x, z: next.z }) }
  return <><Head title={o.name} />
    <div className="actions">
      <button onClick={() => rotateItem(o.id, -90)} disabled={off}><RotateCcw size={17} /><span>Sola çevir</span></button><button onClick={() => rotateItem(o.id, 90)} disabled={off}><RotateCw size={17} /><span>Sağa çevir</span></button>
      <button onClick={() => duplicateItem(o.id)}><Copy size={17} /><span>Çoğalt</span></button><button aria-pressed={off} onClick={() => patchItem(o.id, { locked: !off || undefined })}>{off ? <Lock size={17} /> : <LockOpen size={17} />}<span>{off ? 'Kilitli' : 'Kilitle'}</span></button>
      <button className="danger" onClick={removeSelected} disabled={off}><Trash2 size={17} /><span>Sil</span></button>
    </div>
    {!!problems.length && <ul className="problems">{problems.map(x => <li key={x.key} className={x.level}>{x.text}</li>)}</ul>}
    <section><h3>Boyut</h3><div className="grid3"><Num label="En" value={o.w} min={5} max={1000} onChange={v => size('w', v)} /><Num label="Derinlik" value={o.d} min={5} max={1000} onChange={v => size('d', v)} /><Num label="Yükseklik" value={o.h} min={1} max={400} onChange={v => size('h', v)} /></div>
      {door && o.kind !== 'rug' && <p className={'note' + (door.ok ? '' : ' strong')}>{door.ok ? 'Tek parça hâlinde kapıdan geçer.' : `Tek parça hâlinde ${door.door} cm kapıdan geçmez. Parçalı gelip gelmediğini sor.`}</p>}</section>
    <section><h3>Duvarlara uzaklık</h3><div className="gaps"><Num label="Üst" value={g.top} disabled={off} onChange={v => move(0, v - g.top!)} /><Num label="Sol" value={g.left} disabled={off} onChange={v => move(v - g.left!, 0)} /><Num label="Sağ" value={g.right} disabled={off} onChange={v => move(g.right! - v, 0)} /><Num label="Alt" value={g.bottom} disabled={off} onChange={v => move(0, g.bottom! - v)} /></div>
      <Num label="Açı" unit="°" value={o.r} min={0} max={359} step={15} disabled={off} onChange={r => patchItem(o.id, { r: Math.round(r) % 360 })} /></section>
    <section><h3>Görünüm</h3><Colors label="Eşya rengi" value={o.color} options={ITEM_COLORS} onChange={color => patchItem(o.id, { color })} /><TextField label="Ad" value={o.name} onChange={name => patchItem(o.id, { name })} /></section>
  </>
}
function OpeningBox({ o }: { o: Opening }) {
  const p = useStore(s => s.project), wall = wallsOf(p.room)[o.wall], door = o.type === 'door', rest = wall ? Math.max(0, wall.length - o.offset - o.width) : 0, up = (x: Partial<Opening>) => patchOpening(o.id, x)
  // Duvar yönüne göre "soldan/üstten" ölç: kullanıcı duvarın hangi ucundan sayıldığını bilmek zorunda değil.
  const flat = wall && Math.abs(wall.t[0]) > 0.5, forward = wall && (flat ? wall.t[0] > 0 : wall.t[1] > 0)
  return <><Head title={door ? 'Kapı' : 'Pencere'} />
    <div className="actions two">{door && <button onClick={() => up({ hinge: o.hinge === 'start' ? 'end' : 'start' })}><RotateCw size={17} /><span>Menteşeyi değiştir</span></button>}<button className="danger" onClick={removeSelected}><Trash2 size={17} /><span>Sil</span></button></div>
    <section><h3>Boyut</h3><div className="grid2"><Num label="Genişlik" value={o.width} min={40} max={800} step={5} onChange={width => up({ width })} /><Num label="Yükseklik" value={o.height} min={40} max={600} step={5} onChange={height => up({ height })} /></div>{!door && <Num label="Yerden yükseklik" value={o.bottom} max={500} step={5} onChange={bottom => up({ bottom })} />}</section>
    <section><h3>Duvardaki yeri</h3><div className="grid2"><Num label={flat ? 'Soldan' : 'Üstten'} value={forward ? o.offset : rest} onChange={v => up({ offset: forward ? v : wall.length - o.width - v })} /><Num label={flat ? 'Sağdan' : 'Alttan'} value={forward ? rest : o.offset} onChange={v => up({ offset: forward ? wall.length - o.width - v : v })} /></div><p className="note">Planda sürükleyerek başka bir duvara da taşıyabilirsin.</p></section>
    <section><h3>Önünde boş kalsın</h3><Num label="Derinlik" value={o.clearance} max={300} step={5} onChange={clearance => up({ clearance })} />{!door && <p className="note">Pencereden alçak eşyalar bu alanda durabilir.</p>}</section>
  </>
}
function WallBox({ index }: { index: number }) {
  const p = useStore(s => s.project), w = wallsOf(p.room)[index], [tl] = [useStore(s => s.project.room.points.length)]
  if (!w || index >= tl) return null
  return <><Head title="Duvar" /><section><Num label="Uzunluk" value={w.length} min={20} max={1500} step={5} onChange={v => { const e = resizeWall(index, v); if (e) toast(e) }} /><p className="note">Uzunluğu değişince bitişikteki duvar kayar. Duvarı planda sürükleyerek de taşıyabilirsin.</p>
    <button className="btn" onClick={() => split(index)}>Bu duvara girinti ekle</button></section></>
}
/** Duvarın orta üçte birini 60 cm dışarı alarak yeni köşeler oluşturur. */
function split(index: number) {
  const { project } = useStore.getState(), w = wallsOf(project.room)[index], a = Math.round(w.length / 3), b = Math.round((w.length * 2) / 3), out = 60
  if (w.length < 90) { toast('Girinti için duvar en az 90 cm olmalı.'); return }
  const at = (u: number, v: number): [number, number] => [w.a[0] + w.t[0] * u - w.n[0] * v, w.a[1] + w.t[1] * u - w.n[1] * v]
  const pts = [...project.room.points]; pts.splice(index + 1, 0, at(a, 0), at(a, out), at(b, out), at(b, 0))
  // Duvar numaraları kayar: açıklıkları yeni duvarlarına taşı.
  edit(p => ({ ...p, room: { ...p.room, points: pts }, openings: p.openings.map(o => o.wall > index ? { ...o, wall: o.wall + 4 } : o.wall === index ? (o.offset + o.width / 2 < a ? { ...o, width: Math.min(o.width, a - 2), offset: Math.max(0, Math.min(o.offset, a - o.width)) } : o.offset + o.width / 2 > b ? { ...o, wall: index + 4, width: Math.min(o.width, w.length - b - 2), offset: Math.max(0, o.offset - b) } : { ...o, wall: index + 2, width: Math.min(o.width, b - a - 2), offset: Math.max(0, Math.min(o.offset - a, b - a - o.width)) }) : o) }))
  select({ type: 'wall', id: index + 2 }); toast('Girinti eklendi. Duvarını sürükleyip derinliğini ayarla.', true)
}
