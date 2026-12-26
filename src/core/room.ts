import { boxOf, clamp, polyArea, wallsOf } from './geometry'
import type { Opening, Project, Pt, Room } from './types'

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
export function newOpening(type: Opening['type'], project: Project, id: string): Opening {
  // Boş yeri en uzun olan duvarı seç.
  const walls = wallsOf(project.room)
  const width = type === 'door' ? 90 : 120
  let best = { wall: 0, offset: 0, gap: -1 }
  for (const w of walls) {
    const taken = project.openings.filter(o => o.wall === w.index).map(o => [o.offset, o.offset + o.width]).sort((a, b) => a[0] - b[0])
    let from = 0
    for (const [s, e] of [...taken, [w.length, w.length]]) {
      if (s - from > best.gap) best = { wall: w.index, gap: s - from, offset: type === 'door' ? from + Math.min(15, Math.max(0, (s - from - width) / 2)) : from + (s - from - width) / 2 }
      from = Math.max(from, e)
    }
  }
  return fitOpening({
    id, type, wall: best.wall, offset: Math.round(best.offset), width,
    height: type === 'door' ? 210 : 130, bottom: type === 'door' ? 0 : 90, clearance: type === 'door' ? 90 : 40,
    color: type === 'door' ? '#a9794f' : '#b9d3e0', hinge: 'start',
  }, project.room)
}
