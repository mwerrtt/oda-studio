import { boxOf, polyArea, wallsOf } from '../core/geometry'
import type { Project } from '../core/types'
import { m2 } from './panels'
import { byLayer, FloorArt, ItemArt, OpeningArt, outerPoints, WALL_T, WallArt } from './PlanArt'

/** A4 yatay, gerçek ölçekli plan. Tarayıcının yazdırma penceresinden PDF olarak kaydedilir. */
export function PrintSheet({ project: p }: { project: Project }) {
  const b = boxOf(outerPoints(p, WALL_T + 30)), w = b.r - b.l, d = b.b - b.t, scale = [20, 25, 33, 40, 50, 75, 100, 150, 200].find(s => (w * 10) / s <= 180 && (d * 10) / s <= 168) ?? 250, mm = 10 / scale
  // Yazılar kâğıtta hep 2,8 mm olsun.
  const fs = 2.8 / mm, walls = wallsOf(p.room), dims = outerPoints(p, WALL_T + fs * 1.1)
  return <div className="print">
    <div className="print-plan"><svg width={`${w * mm}mm`} height={`${d * mm}mm`} viewBox={`${b.l} ${b.t} ${w} ${d}`}>
      <FloorArt project={p} />{byLayer(p.items).map(o => <ItemArt key={o.id} o={o} width={0.8} />)}<WallArt project={p} ink="#1b2430" />{p.openings.map(o => <OpeningArt key={o.id} o={o} project={p} ink="#1b2430" paper="#ffffff" />)}
      {p.items.map((o, i) => <g key={o.id} transform={`translate(${o.x} ${o.z})`}><circle r={fs * 0.85} fill="#fff" stroke="#1b2430" strokeWidth={fs * 0.08} /><text y={fs * 0.35} fontSize={fs} textAnchor="middle" fill="#1b2430">{i + 1}</text></g>)}
      {walls.map((q, i) => { const a = dims[i], c = dims[(i + 1) % dims.length], v = Math.abs(q.t[1]) > 0.5; return <text key={i} transform={`translate(${(a[0] + c[0]) / 2} ${(a[1] + c[1]) / 2}) rotate(${v ? -90 : 0})`} y={fs * 0.35} fontSize={fs} textAnchor="middle" fill="#1b2430">{Math.round(q.length)}</text> })}
    </svg></div>
    <div className="print-info"><h1>{p.name}</h1><p>Ölçek 1:{scale}, ölçüler cm. %100 boyutta yazdır.<br />Taban {m2(Math.abs(polyArea(p.room.points)) / 1e4)}, tavan {p.room.height} cm.</p>
      <table><thead><tr><th>No</th><th>Eşya</th><th>En × derinlik × yükseklik</th></tr></thead><tbody>{p.items.map((o, i) => <tr key={o.id}><td>{i + 1}</td><td>{o.name}</td><td>{o.w} × {o.d} × {o.h}</td></tr>)}</tbody></table></div>
  </div>
}
