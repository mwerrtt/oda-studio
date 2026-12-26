import { CATALOG, FLOORS, KINDS, MAX_ITEMS } from './catalog'
import { clamp, norm360 } from './geometry'
import { cleanPoints, fitOpening, lRoom, LIMITS, rectRoom, roomError } from './room'
import type { FloorKind, Item, ItemKind, Opening, Project, Pt } from './types'

export const newId = (prefix = '') => prefix + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => (b % 36).toString(36)).join('')
const HEX = /^#[0-9a-f]{6}$/i
type Any = Record<string, unknown>
const isObj = (v: unknown): v is Any => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d)
const str = (v: unknown, d: string, max = 60) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : d)
const hex = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d)

export function makeItem(kind: ItemKind, over: Partial<Item> = {}): Item {
  const s = CATALOG[kind]
  return { id: newId('e'), name: s.name, kind, w: s.w, d: s.d, h: s.h, x: 0, z: 0, r: 0, color: s.color, ...over }
}
export function emptyProject(points: Pt[] = rectRoom(350, 420), name = 'Yeni oda'): Project {
  return { id: newId('p'), name, room: { points, height: 260 }, items: [], openings: [], style: { wall: '#f4f3ef', floor: 'oak' }, north: 0, passage: 60 }
}
export function sampleProject(): Project {
  const p = emptyProject(lRoom(420, 480, 130, 120, 'tl'), 'Örnek oda')
  p.north = 0
  p.openings = [
    fitOpening({ id: 'kapi', type: 'door', wall: 3, offset: 245, width: 90, height: 210, bottom: 0, clearance: 90, color: '#a9794f', hinge: 'end' }, p.room),
    fitOpening({ id: 'pencere', type: 'window', wall: 1, offset: 70, width: 170, height: 140, bottom: 85, clearance: 40, color: '#b9d3e0', hinge: 'start' }, p.room),
  ]
  const at = (kind: ItemKind, x: number, z: number, r: number, over: Partial<Item> = {}) => p.items.push(makeItem(kind, { id: kind + p.items.length, x, z, r, ...over }))
  at('rug', 140, 345, 0, { w: 150, d: 230 })
  at('bed', 100, 345, 270)
  at('nightstand', 20, 448, 270)
  at('desk', 385, 170, 90)
  at('office', 330, 170, 270)
  at('closet', 265, 30, 0)
  at('bookshelf', 405, 445, 90, { w: 70 })
  at('plant', 397, 276, 90)
  at('floorlamp', 400, 380, 90)
  return p
}

/** Dışarıdan gelen her veriyi (dosya, bağlantı, eski sürüm) güvenli bir projeye çevirir; kurtarılamıyorsa null. */
export function parseProject(raw: unknown): Project | null {
  if (!isObj(raw) || !isObj(raw.room)) return null
  const room = raw.room
  let points: Pt[]
  if (Array.isArray(room.points)) {
    points = room.points.slice(0, 40).map(q => (Array.isArray(q) ? [num(q[0], NaN, -5000, 5000), num(q[1], NaN, -5000, 5000)] : [NaN, NaN]) as Pt)
    if (points.some(q => !Number.isFinite(q[0] + q[1]))) return null
  } else {
    // v1-v7: {w,d,nw,nd,h}, girinti sol üstte.
    const w = num(room.w, 0, 0, 5000), d = num(room.d, 0, 0, 5000)
    if (!w || !d) return null
    points = lRoom(w, d, num(room.nw, 0, 0, w - 1), num(room.nd, 0, 0, d - 1), 'tl')
  }
  points = cleanPoints(points)
  if (roomError(points)) return null
  const p = emptyProject(points, str(raw.name, 'Adsız oda', 80))
  p.id = typeof raw.id === 'string' && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : p.id
  p.room.height = num(room.height ?? room.h, 260, LIMITS.hMin, LIMITS.hMax)
  p.north = norm360(num(raw.north, 0, -3600, 3600))
  p.passage = num(raw.passage ?? (isObj(raw.preferences) ? raw.preferences.walkWidth : undefined), 60, 40, 100)
  const style = isObj(raw.style) ? raw.style : {}
  p.style = { wall: hex(style.wall, p.style.wall), floor: typeof style.floor === 'string' && Object.hasOwn(FLOORS, style.floor) ? (style.floor as FloorKind) : 'oak' }
  const ids = new Set<string>(), uid = (v: unknown, k: string) => { let id = typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : newId(k); while (ids.has(id)) id = newId(k); ids.add(id); return id }
  const items = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.objects) ? raw.objects : []
  for (const o of items.slice(0, MAX_ITEMS)) {
    if (!isObj(o)) continue
    const kind = (KINDS as string[]).includes(o.kind as string) ? (o.kind as ItemKind) : 'custom', s = CATALOG[kind]
    const it: Item = { id: uid(o.id, 'e'), kind, name: str(o.name, s.name), w: num(o.w, s.w, 5, 1000), d: num(o.d, s.d, 5, 1000), h: num(o.h, s.h, 1, 400), x: num(o.x, 0, -5000, 5000), z: num(o.z, 0, -5000, 5000), r: norm360(num(o.r, 0, -3600, 3600)), color: hex(o.color, s.color) }
    if (o.locked === true) it.locked = true
    p.items.push(it)
  }
  for (const o of (Array.isArray(raw.openings) ? raw.openings : []).slice(0, 24)) {
    if (!isObj(o)) continue
    const door = o.type !== 'window', wall = num(o.wall ?? o.segment, 0, 0, points.length - 1)
    const op: Opening = { id: uid(o.id, 'a'), type: door ? 'door' : 'window', wall: Math.round(wall), offset: num(o.offset, 0, 0, 5000), width: num(o.width, door ? 90 : 120, 20, 1500), height: num(o.height, door ? 210 : 130, 20, 600), bottom: num(o.bottom, door ? 0 : 90, 0, 500), clearance: num(o.clearance, door ? 90 : 40, 0, 300), color: hex(o.color, door ? '#a9794f' : '#b9d3e0'), hinge: o.hinge === 'end' ? 'end' : 'start' }
    p.openings.push(fitOpening(op, p.room))
  }
  return p
}

/* ---------- bağlantıyla paylaşma: proje sıkıştırılıp adresin # kısmına yazılır, sunucuya gitmez ---------- */
const pipe = async (bytes: Uint8Array<ArrayBuffer>, t: GenericTransformStream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(t as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer())
export async function encodeShare(p: Project): Promise<string> {
  const out = await pipe(new TextEncoder().encode(JSON.stringify({ ...p, id: undefined })), new CompressionStream('deflate-raw'))
  let s = ''
  for (const b of out) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export async function decodeShare(code: string): Promise<Project | null> {
  try {
    if (code.length > 40000) return null
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/')), bytes = Uint8Array.from(bin, c => c.charCodeAt(0))
    const p = parseProject(JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw')))))
    if (p) p.id = newId('p')
    return p
  } catch { return null }
}
