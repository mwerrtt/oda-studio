import { boxOf, round1, wallsOf } from './geometry'
import { footprint } from './rules'
import type { Item, Opening, Project } from './types'

export interface Gaps { left: number | null; right: number | null; top: number | null; bottom: number | null }
/** Eşyanın dört yöndeki en yakın duvara uzaklığı. */
export function wallGaps(p: Project, o: Item): Gaps {
  const b = boxOf(footprint(o)), g: Gaps = { left: null, right: null, top: null, bottom: null }
  const take = (k: keyof Gaps, v: number) => { if (v >= -0.5 && (g[k] === null || v < g[k]!)) g[k] = round1(Math.max(0, v)) }
  for (const w of wallsOf(p.room)) {
    const lo = Math.min(w.a[0], w.b[0]), hi = Math.max(w.a[0], w.b[0]), zl = Math.min(w.a[1], w.b[1]), zh = Math.max(w.a[1], w.b[1])
    if (Math.abs(w.t[1]) > 0.5 && zl < b.b - 0.5 && zh > b.t + 0.5) w.n[0] > 0 ? take('left', b.l - lo) : take('right', lo - b.r)
    if (Math.abs(w.t[0]) > 0.5 && lo < b.r - 0.5 && hi > b.l + 0.5) w.n[1] > 0 ? take('top', b.t - zl) : take('bottom', zl - b.b)
  }
  return g
}

export interface Guide { axis: 'x' | 'z'; at: number; from: number; to: number }
/** Sürüklenen eşyayı duvarlara ve komşu eşyaların kenar/merkez hizalarına oturtur. */
export function snapItem(p: Project, o: Item, tol: number, grid: number): { x: number; z: number; guides: Guide[] } {
  const b = boxOf(footprint(o)), hx = (b.r - b.l) / 2, hz = (b.b - b.t) / 2
  type C = { v: number; guide?: Guide }
  const xs: C[] = [], zs: C[] = []
  for (const w of wallsOf(p.room)) {
    if (Math.abs(w.t[1]) > 0.5) { const lo = Math.min(w.a[1], w.b[1]), hi = Math.max(w.a[1], w.b[1]); if (lo < b.b && hi > b.t) xs.push({ v: w.a[0] + (w.n[0] > 0 ? hx : -hx) }) }
    else { const lo = Math.min(w.a[0], w.b[0]), hi = Math.max(w.a[0], w.b[0]); if (lo < b.r && hi > b.l) zs.push({ v: w.a[1] + (w.n[1] > 0 ? hz : -hz) }) }
  }
  for (const q of p.items) {
    if (q.id === o.id) continue
    const c = boxOf(footprint(q)), gx = (at: number): Guide => ({ axis: 'x', at, from: Math.min(b.t, c.t), to: Math.max(b.b, c.b) }), gz = (at: number): Guide => ({ axis: 'z', at, from: Math.min(b.l, c.l), to: Math.max(b.r, c.r) })
    xs.push({ v: c.l - hx, guide: gx(c.l) }, { v: c.r + hx, guide: gx(c.r) }, { v: c.l + hx, guide: gx(c.l) }, { v: c.r - hx, guide: gx(c.r) }, { v: q.x, guide: gx(q.x) })
    zs.push({ v: c.t - hz, guide: gz(c.t) }, { v: c.b + hz, guide: gz(c.b) }, { v: c.t + hz, guide: gz(c.t) }, { v: c.b - hz, guide: gz(c.b) }, { v: q.z, guide: gz(q.z) })
  }
  const pick = (list: C[], v: number): C => {
    let best: C | null = null
    for (const c of list) if (Math.abs(c.v - v) <= tol && (!best || Math.abs(c.v - v) < Math.abs(best.v - v) - 0.01)) best = c
    return best ?? { v: Math.round(v / grid) * grid }
  }
  const x = pick(xs, o.x), z = pick(zs, o.z)
  return { x: x.v, z: z.v, guides: [x.guide, z.guide].filter((g): g is Guide => !!g) }
}

/** Eşya, en küçük iki ölçüsüyle yan çevrilerek kapıdan geçer mi? 4 cm pay bırakılır. */
export function fitsDoor(o: Item, doors: Opening[]): { ok: boolean; need: number; door: number } | null {
  if (!doors.length) return null
  const [a, b] = [o.w, o.d, o.h].sort((x, y) => x - y)
  let ok = false, width = 0
  for (const d of doors) {
    width = Math.max(width, d.width)
    const lo = Math.min(d.width, d.height) - 4, hi = Math.max(d.width, d.height) - 4
    if (a <= lo && b <= hi) ok = true
  }
  return { ok, need: a, door: width }
}
