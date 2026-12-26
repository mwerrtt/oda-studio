import type { ReactNode } from 'react'
import { wallsOf } from '../core/geometry'
import { isFlat } from '../core/rules'
import type { FloorKind, Item, Opening, Project, Pt } from '../core/types'

export const WALL_T = 12
export const path = (pts: readonly Pt[]) => 'M' + pts.map(p => `${p[0]} ${p[1]}`).join('L') + 'Z'
const FLOOR: Record<FloorKind, string> = { oak: '#efe3d0', walnut: '#dccbba', concrete: '#e4e5e3', tile: '#f1f2f1' }

const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255 }
export const inkOn = (hex: string) => (lum(hex) > 0.5 ? '#1b2430' : '#ffffff')

/** Eşyanın üstten görünüşü; yerel koordinat, ön yüz aşağıda. */
function glyph(o: Item): ReactNode {
  const { w, d } = o, x = -w / 2, z = -d / 2, line = { fill: 'none', stroke: inkOn(o.color), strokeOpacity: 0.55, vectorEffect: 'non-scaling-stroke' as const, strokeWidth: 1 }
  const soft = { fill: '#ffffff', fillOpacity: 0.5, stroke: inkOn(o.color), strokeOpacity: 0.4, vectorEffect: 'non-scaling-stroke' as const, strokeWidth: 1 }
  switch (o.kind) {
    case 'bed': case 'single': {
      const n = o.kind === 'bed' ? 2 : 1, pw = (w - 10 - (n - 1) * 6) / n
      return <><line x1={x} x2={-x} y1={z + d * 0.05} y2={z + d * 0.05} {...line} />{Array.from({ length: n }, (_, i) => <rect key={i} x={x + 5 + i * (pw + 6)} y={z + d * 0.08} width={pw} height={d * 0.19} rx={5} {...soft} />)}<path d={`M${x} ${z + d * 0.36}H${-x}M${x} ${z + d * 0.43}H${-x}`} {...line} /></>
    }
    case 'sofa': case 'armchair': {
      const a = Math.min(18, w * 0.17), b = Math.min(20, d * 0.24), n = Math.max(1, Math.round((w - 2 * a) / 78)), cw = (w - 2 * a) / n
      return <><path d={`M${x + a} ${-z}V${z + b}H${-x - a}V${-z}`} {...line} />{Array.from({ length: n - 1 }, (_, i) => <line key={i} x1={x + a + cw * (i + 1)} x2={x + a + cw * (i + 1)} y1={z + b} y2={-z} {...line} />)}</>
    }
    case 'closet': return <><line x1={x + 4} x2={-x - 4} y1={0} y2={0} {...line} />{Array.from({ length: Math.max(3, Math.floor(w / 11)) }, (_, i, ) => <line key={i} x1={x + 8 + i * 11} x2={x + 10 + i * 11} y1={-d * 0.3} y2={d * 0.3} {...line} />)}</>
    case 'dresser': case 'nightstand': return <><line x1={x} x2={-x} y1={-z - 4} y2={-z - 4} {...line} />{o.kind === 'nightstand' && <circle r={Math.min(w, d) * 0.26} {...soft} />}</>
    case 'desk': return <><rect x={-Math.min(28, w * 0.25)} y={z + 12} width={Math.min(56, w * 0.5)} height={4} fill={inkOn(o.color)} fillOpacity={0.6} /><rect x={-17} y={-z - 24} width={34} height={11} rx={2} {...soft} /></>
    case 'office': return <><circle r={Math.min(w, d) * 0.34} {...line} /><path d={`M${x + w * 0.2} ${z + d * 0.16}Q0 ${z} ${-x - w * 0.2} ${z + d * 0.16}`} {...line} strokeWidth={2.5} /></>
    case 'chair': return <line x1={x + 3} x2={-x - 3} y1={z + 5} y2={z + 5} {...line} strokeWidth={2.5} />
    case 'bookshelf': return <><line x1={x} x2={-x} y1={0} y2={0} {...line} /><path d={`M${x + w / 3} ${z}V${-z}M${x + (w * 2) / 3} ${z}V${-z}`} {...line} /></>
    case 'tvunit': return <rect x={-Math.min(w * 0.84, 145) / 2} y={-3} width={Math.min(w * 0.84, 145)} height={5} fill={inkOn(o.color)} fillOpacity={0.75} />
    case 'table': case 'dining': return <rect x={x + 5} y={z + 5} width={w - 10} height={d - 10} rx={3} {...line} />
    case 'rug': return <><rect x={x + 8} y={z + 8} width={w - 16} height={d - 16} {...line} /><path d={`M${x + 14} ${z + 14}H${-x - 14}M${x + 14} ${-z - 14}H${-x - 14}`} {...line} /></>
    case 'floorlamp': return <><circle r={Math.min(w, d) * 0.22} {...soft} /><circle r={2} fill={inkOn(o.color)} /></>
    case 'plant': return <>{[0, 60, 120, 180, 240, 300].map(a => <path key={a} d={`M0 0Q${w * 0.18} ${-d * 0.24} 0 ${-d * 0.46}Q${-w * 0.18} ${-d * 0.24} 0 0`} transform={`rotate(${a})`} {...line} />)}</>
    case 'mirror': return <line x1={x + 2} x2={-x - 2} y1={-z - 2} y2={-z - 2} stroke="#54a0bf" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
    default: return <path d={`M${x} ${z}L${-x} ${-z}M${-x} ${z}L${x} ${-z}`} {...line} strokeOpacity={0.25} />
  }
}
const ROUND = new Set(['floorlamp', 'plant'])
export function ItemArt({ o, stroke = '#1b2430', width = 1.25 }: { o: Item; stroke?: string; width?: number }) {
  return <g transform={`translate(${o.x} ${o.z}) rotate(${o.r})`}>
    <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} rx={ROUND.has(o.kind) ? Math.min(o.w, o.d) / 2 : o.kind === 'sofa' || o.kind === 'armchair' || o.kind === 'office' ? 7 : 2} fill={o.color} fillOpacity={isFlat(o) ? 0.55 : 1} stroke={stroke} strokeWidth={width} strokeDasharray={isFlat(o) ? '4 3' : undefined} vectorEffect="non-scaling-stroke" />
    {glyph(o)}
  </g>
}
export function OpeningArt({ o, project, ink, paper, active }: { o: Opening; project: Project; ink: string; paper: string; active?: boolean }) {
  const w = wallsOf(project.room)[o.wall]
  if (!w) return null
  const W = o.width, c = active ? '#c08a00' : ink, thin = { fill: 'none', stroke: c, strokeWidth: active ? 2 : 1.25, vectorEffect: 'non-scaling-stroke' as const }
  return <g transform={`matrix(${w.t[0]} ${w.t[1]} ${w.n[0]} ${w.n[1]} ${w.a[0]} ${w.a[1]}) translate(${o.offset} 0)`}>
    <rect x={0} y={-WALL_T - 0.5} width={W} height={WALL_T + 1} fill={active ? '#ffe28a' : paper} />
    {o.type === 'window' ? <path d={`M0 0H${W}M0 ${-WALL_T}H${W}M0 ${-WALL_T / 2}H${W}M0 0V${-WALL_T}M${W} 0V${-WALL_T}`} {...thin} />
      : o.hinge === 'start' ? <path d={`M0 0V${W}M0 ${W}A${W} ${W} 0 0 0 ${W} 0M0 0V${-WALL_T}M${W} 0V${-WALL_T}`} {...thin} /> : <path d={`M${W} 0V${W}M${W} ${W}A${W} ${W} 0 0 1 0 0M0 0V${-WALL_T}M${W} 0V${-WALL_T}`} {...thin} />}
  </g>
}
export function outerPoints(project: Project, t = WALL_T): Pt[] {
  const walls = wallsOf(project.room), n = walls.length
  return project.room.points.map((p, i) => { const a = walls[(i - 1 + n) % n].n, b = walls[i].n; return [p[0] - (a[0] + b[0]) * t, p[1] - (a[1] + b[1]) * t] })
}
export const FloorArt = ({ project }: { project: Project }) => <path d={path(project.room.points)} fill={FLOOR[project.style.floor]} />
export const WallArt = ({ project, ink }: { project: Project; ink: string }) => <path d={path(outerPoints(project)) + path(project.room.points)} fillRule="evenodd" fill={ink} />
export const byLayer = (items: Item[]) => [...items].sort((a, b) => Number(isFlat(b)) - Number(isFlat(a)) || a.h - b.h)

/** Küçük resim ve baskı için durağan plan. */
export function PlanThumb({ project, items = project.items, className, title }: { project: Project; items?: Item[]; className?: string; title?: string }) {
  const o = outerPoints(project), xs = o.map(p => p[0]), zs = o.map(p => p[1]), x = Math.min(...xs) - 4, z = Math.min(...zs) - 4
  return <svg className={className} viewBox={`${x} ${z} ${Math.max(...xs) - x + 4} ${Math.max(...zs) - z + 4}`} role={title ? 'img' : 'presentation'} aria-label={title}>
    <FloorArt project={project} />{byLayer(items).map(i => <ItemArt key={i.id} o={i} width={0.75} />)}<WallArt project={project} ink="#1b2430" />{project.openings.map(q => <OpeningArt key={q.id} o={q} project={project} ink="#1b2430" paper="#ffffff" />)}
  </svg>
}
