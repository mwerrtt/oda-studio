import type { Pt, Quad, Room, Wall } from './types'

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const norm360 = (a: number) => ((a % 360) + 360) % 360
export const round1 = (v: number) => Math.round(v * 10) / 10

export interface Box { l: number; t: number; r: number; b: number }

export function boxOf(pts: readonly Pt[]): Box {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity
  for (const [x, z] of pts) {
    if (x < l) l = x
    if (x > r) r = x
    if (z < t) t = z
    if (z > b) b = z
  }
  return { l, t, r, b }
}
export const boxesTouch = (a: Box, b: Box, eps = 0) => a.l < b.r - eps && a.r > b.l + eps && a.t < b.b - eps && a.b > b.t + eps

/** Merkezi (x,z), açısı r olan w×d dikdörtgenin köşeleri. */
export function rectQuad(x: number, z: number, w: number, d: number, r: number): Quad {
  return localQuad(x, z, r, -w / 2, -d / 2, w / 2, d / 2)
}
/** Yerel eksenlerde [x1..x2]×[z1..z2] bölgesinin dünya köşeleri. */
export function localQuad(x: number, z: number, r: number, x1: number, z1: number, x2: number, z2: number): Quad {
  // 90° katlarında kayan nokta gürültüsü oluşmasın.
  const q = norm360(r)
  const c = q === 0 ? 1 : q === 180 ? -1 : q === 90 || q === 270 ? 0 : Math.cos((q * Math.PI) / 180)
  const s = q === 90 ? 1 : q === 270 ? -1 : q === 0 || q === 180 ? 0 : Math.sin((q * Math.PI) / 180)
  const p = (lx: number, lz: number): Pt => [x + c * lx - s * lz, z + s * lx + c * lz]
  return [p(x1, z1), p(x2, z1), p(x2, z2), p(x1, z2)]
}

/** Ayırıcı eksen testi. Yalnızca kenar paylaşan şekiller çakışmış sayılmaz. */
export function convexOverlap(a: readonly Pt[], b: readonly Pt[], eps = 0.05): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length]
      const len = Math.hypot(x2 - x1, z2 - z1)
      if (len < 1e-9) continue
      const ax = -(z2 - z1) / len, az = (x2 - x1) / len
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
      for (const [x, z] of a) { const v = x * ax + z * az; if (v < a0) a0 = v; if (v > a1) a1 = v }
      for (const [x, z] of b) { const v = x * ax + z * az; if (v < b0) b0 = v; if (v > b1) b1 = v }
      if (a1 <= b0 + eps || b1 <= a0 + eps) return false
    }
  }
  return true
}

export function pointInPoly(points: readonly Pt[], x: number, z: number): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i], [xj, zj] = points[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}
/** Dışbükey bölge odanın içinde mi: merkezi içeride ve hiçbir duvar içinden geçmiyor. */
export function polyContains(points: readonly Pt[], q: readonly Pt[]): boolean {
  let cx = 0, cz = 0
  for (const [x, z] of q) { cx += x / q.length; cz += z / q.length }
  if (!pointInPoly(points, cx, cz)) return false
  for (let i = 0; i < points.length; i++) if (convexOverlap(q, [points[i], points[(i + 1) % points.length]])) return false
  return true
}

export function polyArea(points: readonly Pt[]): number {
  let s = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i], [x2, z2] = points[(i + 1) % points.length]
    s += x1 * z2 - x2 * z1
  }
  return s / 2
}

export function wallsOf(room: Pick<Room, 'points'>): Wall[] {
  return room.points.map((a, index) => {
    const b = room.points[(index + 1) % room.points.length]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const t: Pt = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    return { index, a, b, length, t, n: [-t[1], t[0]] }
  })
}
