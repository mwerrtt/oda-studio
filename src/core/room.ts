import { boxOf, clamp, polyArea, wallsOf } from './geometry'
import type { Opening, Project, Pt, Room, Wall } from './types'

export const LIMITS = { min: 120, max: 1500, wallMin: 20, hMin: 180, hMax: 600 }

export type ShapeKind = 'rect' | 'l' | 't' | 'u'
export type Corner = 'tl' | 'tr' | 'br' | 'bl'

export function rectRoom(w: number, d: number): Pt[] {
  return [[0, 0], [w, 0], [w, d], [0, d]]
}
/** Bir köşesinden nw×nd parça eksik oda. */
export function lRoom(w: number, d: number, nw: number, nd: number, corner: Corner): Pt[] {
  if (nw <= 0 || nd <= 0) return rectRoom(w, d)
  switch (corner) {
    case 'tl': return [[nw, 0], [w, 0], [w, d], [0, d], [0, nd], [nw, nd]]
    case 'tr': return [[0, 0], [w - nw, 0], [w - nw, nd], [w, nd], [w, d], [0, d]]
    case 'br': return [[0, 0], [w, 0], [w, d - nd], [w - nw, d - nd], [w - nw, d], [0, d]]
    case 'bl': return [[0, 0], [w, 0], [w, d], [nw, d], [nw, d - nd], [0, d - nd]]
  }
}
export function tRoom(w: number, d: number, nw: number, nd: number): Pt[] {
  return [[nw, 0], [w - nw, 0], [w - nw, nd], [w, nd], [w, d], [0, d], [0, nd], [nw, nd]]
}
export function uRoom(w: number, d: number, nw: number, nd: number): Pt[] {
  const l = Math.round((w - nw) / 2)
  return [[0, 0], [l, 0], [l, nd], [l + nw, nd], [l + nw, 0], [w, 0], [w, d], [0, d]]
}
export function shapeRoom(kind: ShapeKind, w: number, d: number, nw: number, nd: number, corner: Corner): Pt[] {
  if (kind === 'l') return lRoom(w, d, nw, nd, corner)
  if (kind === 't') return tRoom(w, d, nw, nd)
  if (kind === 'u') return uRoom(w, d, nw, nd)
  return rectRoom(w, d)
}

/** Ardışık tekrar eden ve aynı doğru üzerindeki köşeleri atar. */
export function cleanPoints(points: Pt[]): Pt[] {
  let p = points.filter((a, i) => { const b = points[(i + 1) % points.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.5 })
  p = p.filter((b, i) => {
    const a = p[(i - 1 + p.length) % p.length], c = p[(i + 1) % p.length]
    return Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > 1e-6
  })
  return p
}

export function roomError(points: Pt[]): string {
  if (points.length < 4 || points.length > 24) return 'Oda en az 4, en çok 24 köşeli olabilir.'
  const box = boxOf(points), w = box.r - box.l, d = box.b - box.t
  if (w < LIMITS.min || d < LIMITS.min) return `Oda her yönde en az ${LIMITS.min} cm olmalı.`
  if (w > LIMITS.max || d > LIMITS.max) return `Oda her yönde en çok ${LIMITS.max} cm olabilir.`
  if (polyArea(points) <= 0) return 'Duvarlar birbirini kesiyor.'
  const walls = wallsOf({ points })
  for (const s of walls) {
    if (Math.abs(s.t[0]) > 1e-6 && Math.abs(s.t[1]) > 1e-6) return 'Duvarlar birbirine dik olmalı.'
    if (s.length < LIMITS.wallMin) return `Duvarlar en az ${LIMITS.wallMin} cm olmalı.`
  }
  // Komşu olmayan iki duvar kesişemez veya birbirine değemez.
  for (let i = 0; i < walls.length; i++) for (let j = i + 1; j < walls.length; j++) {
    if (j === i + 1 || (i === 0 && j === walls.length - 1)) continue
    const p = boxOf([walls[i].a, walls[i].b]), q = boxOf([walls[j].a, walls[j].b])
    if (p.l <= q.r + 1 && p.r >= q.l - 1 && p.t <= q.b + 1 && p.b >= q.t - 1) return 'Duvarlar birbirini kesiyor.'
  }
  return ''
}

/** Duvarı normali boyunca taşır (artı değer içeri doğru). */
export function moveWall(points: Pt[], index: number, delta: number): Pt[] {
  const w = wallsOf({ points })[index]
  const next = (index + 1) % points.length
  return points.map((p, i) => (i === index || i === next ? [p[0] + w.n[0] * delta, p[1] + w.n[1] * delta] : p) as Pt)
}
/** Duvarın uzunluğunu, bitişindeki komşu duvarı kaydırarak ayarlar. */
export function setWallLength(points: Pt[], index: number, length: number): Pt[] {
  const walls = wallsOf({ points }), w = walls[index], next = walls[(index + 1) % walls.length]
  const along = w.t[0] * next.n[0] + w.t[1] * next.n[1]
  return moveWall(points, next.index, (length - w.length) * Math.sign(along || 1))
}

export function fitOpening(o: Opening, room: Room): Opening {
  const walls = wallsOf(room), wall = walls[o.wall] ?? walls[0]
  const width = clamp(o.width, 40, Math.max(40, Math.floor(wall.length - 4)))
  const bottom = clamp(o.bottom, 0, room.height - 40)
  return {
    ...o, wall: wall.index, width, bottom,
    height: clamp(o.height, 40, room.height - bottom),
    offset: clamp(o.offset, 0, Math.max(0, wall.length - width)),
    clearance: clamp(o.clearance, 0, 300),
  }
}
const DEFAULTS: Record<Opening['type'], Omit<Opening, 'id' | 'type' | 'wall' | 'offset'> & { least: number }> = {
  door: { width: 90, height: 210, bottom: 0, clearance: 90, color: '#a9794f', hinge: 'start', least: 60 },
  window: { width: 120, height: 130, bottom: 90, clearance: 40, color: '#b9d3e0', hinge: 'start', least: 40 },
}
/** Duvarda başka kapı veya pencerenin kaplamadığı aralıklar. */
function freeSpans(project: Project, wall: Wall): [number, number][] {
  const out: [number, number][] = []
  let from = 0
  for (const [s, e] of project.openings.filter(o => o.wall === wall.index).map(o => [o.offset, o.offset + o.width]).sort((a, b) => a[0] - b[0])) { if (s > from) out.push([from, s]); from = Math.max(from, e) }
  if (wall.length > from) out.push([from, wall.length])
  return out
}
/** Gösterilen noktaya en yakın boş duvar parçasına oturan kapı veya pencere. Hiçbir duvarda yer yoksa null. */
export function openingAt(type: Opening['type'], project: Project, [x, z]: Pt, id: string, step = 5): Opening | null {
  const { least, ...base } = DEFAULTS[type]
  let best: Opening | null = null, near = Infinity
  for (const w of wallsOf(project.room)) {
    const u = (x - w.a[0]) * w.t[0] + (z - w.a[1]) * w.t[1], v = (x - w.a[0]) * w.n[0] + (z - w.a[1]) * w.n[1]
    for (const [s, e] of freeSpans(project, w)) {
      const width = Math.min(base.width, Math.floor(e - s), Math.floor(w.length - 4))
      if (width < least) continue
      const d = Math.hypot(v, u - clamp(u, s, e))
      if (d < near) { near = d; best = fitOpening({ ...base, id, type, wall: w.index, width, offset: clamp(Math.round((u - width / 2) / step) * step, s, e - width) }, project.room) }
    }
  }
  return best
}
export function newOpening(type: Opening['type'], project: Project, id: string): Opening {
  // Yer söylenmediyse boş yeri en uzun olan duvarı seç.
  const { least: _, ...base } = DEFAULTS[type]
  let best = { wall: 0, from: 0, gap: -1 }
  for (const w of wallsOf(project.room)) for (const [s, e] of freeSpans(project, w)) if (e - s > best.gap) best = { wall: w.index, from: s, gap: e - s }
  const spare = (best.gap - base.width) / 2
  return fitOpening({ ...base, id, type, wall: best.wall, offset: Math.round(best.from + (type === 'door' ? Math.min(15, Math.max(0, spare)) : spare)) }, project.room)
}
