import { CATALOG, type Side } from './catalog'
import { boxOf, boxesTouch, clamp, convexOverlap, localQuad, norm360, polyArea, polyContains, rectQuad, wallsOf, type Box } from './geometry'
import type { Item, Opening, Placement, Project, Pt, Quad, Wall } from './types'

export const footprint = (o: Pick<Item, 'x' | 'z' | 'w' | 'd' | 'r'>): Quad => rectQuad(o.x, o.z, o.w, o.d, o.r)
export const isFlat = (o: Item) => !!CATALOG[o.kind].flat

const angleDiff = (a: number, b: number) => { const v = norm360(a - b); return Math.min(v, 360 - v) }
export function localPoint(o: Placement, lx: number, lz: number): Pt { return localQuad(o.x, o.z, o.r, lx, lz, lx, lz)[0] }

/** Kapı ve pencerenin önünde boş kalması gereken alan. */
export function openingZone(o: Opening, walls: Wall[]): Quad | null {
  const w = walls[o.wall]
  if (!w || o.clearance <= 0) return null
  const p = (u: number, v: number): Pt => [w.a[0] + w.t[0] * u + w.n[0] * v, w.a[1] + w.t[1] * u + w.n[1] * v]
  return [p(o.offset, 0), p(o.offset + o.width, 0), p(o.offset + o.width, o.clearance), p(o.offset, o.clearance)]
}
/** Pencere denizliğinden alçak eşya pencerenin önünde durabilir. */
export const blocksOpening = (it: Item, o: Opening) => !isFlat(it) && (o.type === 'door' || it.h > o.bottom)

/** Bu kapı veya pencerenin önünü kapatan eşyalar. */
export function blockersOf(p: Project, o: Opening): Item[] {
  const z = openingZone(o, wallsOf(p.room))
  return z ? p.items.filter(it => blocksOpening(it, o) && convexOverlap(footprint(it), z)) : []
}

/** Eşyanın bir kenarının önündeki kullanım alanı. */
export function sideZone(o: Item, side: Side, depth: number, span: number): Quad {
  const hw = o.w / 2, hd = o.d / 2
  if (side === 'front' || side === 'back') {
    const s = Math.min(o.w, span) / 2
    return side === 'front' ? localQuad(o.x, o.z, o.r, -s, hd, s, hd + depth) : localQuad(o.x, o.z, o.r, -s, -hd - depth, s, -hd)
  }
  const s = Math.min(o.d, span) / 2
  return side === 'right' ? localQuad(o.x, o.z, o.r, hw, -s, hw + depth, s) : localQuad(o.x, o.z, o.r, -hw - depth, -s, -hw, s)
}

/* ---------- masa ve sandalye eşleşmesi ---------- */
const TUCK = 10
export function seatsOf(host: Item, chair: Pick<Item, 'd'>): Placement[] {
  const out: Placement[] = [], reach = host.d / 2 + chair.d / 2 - TUCK
  const put = (lx: number, lz: number, r: number) => { const [x, z] = localPoint(host, lx, lz); out.push({ x, z, r: norm360(host.r + r) }) }
  if (host.kind === 'desk') { put(0, reach, 180); return out }
  if (host.kind !== 'dining') return out
  const n = Math.max(1, Math.floor(host.w / 60))
  for (let i = 0; i < n; i++) {
    const lx = -host.w / 2 + (host.w / n) * (i + 0.5)
    put(lx, reach, 180); put(lx, -reach, 0)
  }
  if (host.d >= 70) { const e = host.w / 2 + chair.d / 2 - TUCK; put(-e, 0, 270); put(e, 0, 90) }
  return out
}
/** Sandalye kimliği → oturduğu masa kimliği. */
export function pairSeats(items: Item[]): Map<string, string> {
  const map = new Map<string, string>(), hosts = items.filter(o => o.kind === 'desk' || o.kind === 'dining'), used = new Set<string>()
  for (const c of items) {
    if (!CATALOG[c.kind].seat) continue
    let best = { key: '', host: '', dist: 26 }
    for (const h of hosts) seatsOf(h, c).forEach((s, i) => {
      const dist = Math.hypot(s.x - c.x, s.z - c.z), key = h.id + i
      if (dist < best.dist && !used.has(key) && angleDiff(s.r, c.r) <= 30) best = { key, host: h.id, dist }
    })
    if (best.host) { map.set(c.id, best.host); used.add(best.key) }
  }
  return map
}

/* ---------- tekil eşya denetimi ---------- */
export function placementError(p: Project, it: Item, others = p.items, pairs?: Map<string, string>): string {
  const q = footprint(it)
  if (!polyContains(p.room.points, q)) return 'Oda sınırının dışına taşıyor'
  if (isFlat(it)) return ''
  const walls = wallsOf(p.room)
  for (const o of p.openings) {
    const z = blocksOpening(it, o) && openingZone(o, walls)
    if (z && convexOverlap(q, z)) return o.type === 'door' ? 'Kapının önünü kapatıyor' : 'Pencerenin önünü kapatıyor'
  }
  const pr = pairs ?? pairSeats(others.some(o => o.id === it.id) ? others.map(o => (o.id === it.id ? it : o)) : [...others, it])
  const box = boxOf(q)
  for (const o of others) {
    if (o.id === it.id || isFlat(o) || pr.get(it.id) === o.id || pr.get(o.id) === it.id) continue
    const oq = footprint(o)
    if (boxesTouch(box, boxOf(oq)) && convexOverlap(q, oq)) return `${o.name} ile çakışıyor`
  }
  return ''
}

/* ---------- tüm odanın denetimi ---------- */
export interface Problem { key: string; text: string; items: string[]; level: 'error' | 'warn' }
export interface WalkGrid { step: number; nx: number; nz: number; l: number; t: number; mask: Uint8Array }
export interface Audit {
  problems: Problem[]
  /** Hiçbir hata ve uyarı yok. */
  ok: boolean
  floorArea: number
  walkArea: number
  /** Boş taban oranı (0-1). */
  free: number
  score: number
  zones: { item: string; quad: Quad }[]
  grid: WalkGrid
}
const STEP = 10
/** Yürüyüş ızgarasının odaya bağlı kısmı; arama sırasında yeniden kullanılır. */
export function roomMask(points: Pt[], passage: number): WalkGrid {
  const b = boxOf(points), nx = Math.floor((b.r - b.l) / STEP) + 1, nz = Math.floor((b.b - b.t) / STEP) + 1, mask = new Uint8Array(nx * nz), h = passage / 2
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = b.l + i * STEP, z = b.t + j * STEP
    if (polyContains(points, [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]])) mask[j * nx + i] = 1
  }
  return { step: STEP, nx, nz, l: b.l, t: b.t, mask }
}
function cellsIn(g: WalkGrid, q: Quad, fn: (i: number) => void) {
  const b = boxOf(q)
  const i0 = clamp(Math.ceil((b.l - 1 - g.l) / g.step), 0, g.nx - 1), i1 = clamp(Math.floor((b.r + 1 - g.l) / g.step), 0, g.nx - 1)
  const j0 = clamp(Math.ceil((b.t - 1 - g.t) / g.step), 0, g.nz - 1), j1 = clamp(Math.floor((b.b + 1 - g.t) / g.step), 0, g.nz - 1)
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = g.l + i * g.step, z = g.t + j * g.step
    let inside = true
    for (let k = 0; k < 4 && inside; k++) {
      const [x1, z1] = q[k], [x2, z2] = q[(k + 1) % 4], len = Math.hypot(x2 - x1, z2 - z1) || 1
      if (((x2 - x1) * (z - z1) - (z2 - z1) * (x - x1)) / len < -1) inside = false
    }
    if (inside) fn(j * g.nx + i)
  }
}

export function audit(p: Project, room = roomMask(p.room.points, p.passage), items = p.items): Audit {
  const problems: Problem[] = [], walls = wallsOf(p.room), pairs = pairSeats(items), solid = items.filter(o => !isFlat(o))
  const quads = new Map(items.map(o => [o.id, footprint(o)])), boxes = new Map<string, Box>([...quads].map(([k, q]) => [k, boxOf(q)]))
  const zonesOpen = p.openings.map(o => ({ o, q: openingZone(o, walls) }))
  for (const o of items) {
    const q = quads.get(o.id)!
    if (!polyContains(p.room.points, q)) problems.push({ key: 'out' + o.id, level: 'error', items: [o.id], text: `${o.name} oda sınırının dışına taşıyor.` })
    for (const z of zonesOpen) if (z.q && blocksOpening(o, z.o) && convexOverlap(q, z.q)) problems.push({ key: 'op' + o.id + z.o.id, level: 'error', items: [o.id], text: `${o.name} ${z.o.type === 'door' ? 'kapının' : 'pencerenin'} önünü kapatıyor.` })
  }
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j]
    if (pairs.get(a.id) === b.id || pairs.get(b.id) === a.id) continue
    if (boxesTouch(boxes.get(a.id)!, boxes.get(b.id)!) && convexOverlap(quads.get(a.id)!, quads.get(b.id)!)) problems.push({ key: 'x' + a.id + b.id, level: 'error', items: [a.id, b.id], text: `${a.name} ile ${b.name} çakışıyor.` })
  }

  // Yürünebilir hücreler: geçiş genişliğindeki bir karenin sığdığı noktalar.
  const N = room.mask.length, h = p.passage / 2, free = room.mask.slice()
  for (const o of solid) {
    const b = boxes.get(o.id)!, straight = o.r % 90 === 0, q = quads.get(o.id)!
    const i0 = Math.max(0, Math.ceil((b.l - h - room.l) / STEP)), i1 = Math.min(room.nx - 1, Math.floor((b.r + h - room.l) / STEP))
    const j0 = Math.max(0, Math.ceil((b.t - h - room.t) / STEP)), j1 = Math.min(room.nz - 1, Math.floor((b.b + h - room.t) / STEP))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * room.nx + i
      if (!free[k]) continue
      const x = room.l + i * STEP, z = room.t + j * STEP
      if (straight ? x + h > b.l + 0.05 && x - h < b.r - 0.05 && z + h > b.t + 0.05 && z - h < b.b - 0.05 : convexOverlap(q, [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]])) free[k] = 0
    }
  }
  const comp = new Int32Array(N), counts = [0], stack: number[] = []
  for (let s = 0; s < N; s++) {
    if (!free[s] || comp[s]) continue
    const id = counts.length; let count = 0
    comp[s] = id; stack.push(s)
    while (stack.length) {
      const k = stack.pop()!, x = k % room.nx, z = (k / room.nx) | 0; count++
      for (const m of [x > 0 ? k - 1 : -1, x < room.nx - 1 ? k + 1 : -1, z > 0 ? k - room.nx : -1, z < room.nz - 1 ? k + room.nx : -1]) if (m >= 0 && free[m] && !comp[m]) { comp[m] = id; stack.push(m) }
    }
    counts.push(count)
  }
  const reach = (q: Quad) => { const set = new Set<number>(); cellsIn(room, q, k => { if (comp[k]) set.add(comp[k]) }); return set }
  // Yol kapıdan başlar; kapı yoksa en geniş boşluk esas alınır.
  const doors = zonesOpen.filter(z => z.o.type === 'door')
  const doorReach = doors.map(z => (z.q ? reach(z.q) : new Set<number>()))
  let main = counts.indexOf(Math.max(...counts))
  const fromDoor = [...new Set(doorReach.flatMap(s => [...s]))].sort((a, b) => counts[b] - counts[a])
  if (fromDoor.length) main = fromDoor[0]
  if (doors.length && !fromDoor.length) problems.push({ key: 'door', level: 'warn', items: [], text: `Kapıdan içeri ${p.passage} cm genişliğinde yol yok.` })
  else if (doorReach.some(s => !s.has(main))) problems.push({ key: 'doors', level: 'warn', items: [], text: `İki kapı arasında ${p.passage} cm genişliğinde yol yok.` })

  const zones: Audit['zones'] = []
  let usableBeds = 0
  for (const o of solid) {
    const a = CATALOG[o.kind].access
    if (!a || pairs.has(o.id)) continue
    let usable = 0, reached = false
    for (const side of a.sides) {
      const q = sideZone(o, side, a.depth, a.span), qb = boxOf(q)
      if (!polyContains(p.room.points, q)) continue
      if (solid.some(v => v.id !== o.id && pairs.get(v.id) !== o.id && boxesTouch(qb, boxes.get(v.id)!) && convexOverlap(q, quads.get(v.id)!))) continue
      usable++
      const seat = [...pairs].some(([, host]) => host === o.id)
      const wide = seat ? sideZone(o, side, a.depth + p.passage / 2 + 10, a.span + p.passage) : q
      if (reach(wide).has(main)) { if (!reached || o.kind === 'bed') zones.push({ item: o.id, quad: q }); reached = true }
    }
    if (o.kind === 'bed' && usable === 2) usableBeds++
    if (!usable) problems.push({ key: 'use' + o.id, level: 'warn', items: [o.id], text: `${o.name} için ${a.sides[0] === 'front' ? 'önünde' : 'yanında'} ${a.depth} cm boşluk kalmıyor.` })
    else if (!reached) problems.push({ key: 'reach' + o.id, level: 'warn', items: [o.id], text: `${o.name} eşyasına ${p.passage} cm genişliğinde yol yok.` })
  }

  const mask = new Uint8Array(N)
  let walk = 0
  for (let k = 0; k < N; k++) if (main > 0 && comp[k] === main) { mask[k] = 1; walk++ }
  const floorArea = Math.abs(polyArea(p.room.points)) / 1e4, used = solid.reduce((s, o) => s + (o.w * o.d) / 1e4, 0), walkArea = (walk * STEP * STEP) / 1e4

  let score = (walkArea / floorArea) * 60 + usableBeds * 8
  for (const o of solid) if (CATALOG[o.kind].wall) score += 12 * Math.max(0, 1 - backGap(p, o) / 60)
  const windows = zonesOpen.filter(z => z.o.type === 'window').map(z => { const w = walls[z.o.wall], u = z.o.offset + z.o.width / 2; return [w.a[0] + w.t[0] * u, w.a[1] + w.t[1] * u] as Pt })
  for (const o of solid) if (o.kind === 'desk' && windows.length) score += 14 * Math.max(0, 1 - Math.min(...windows.map(([x, z]) => Math.hypot(x - o.x, z - o.z))) / 300)
  const tv = solid.find(o => o.kind === 'tvunit'), sofa = solid.find(o => o.kind === 'sofa')
  if (tv && sofa) { const f = localPoint(sofa, 0, 100), dx = f[0] - sofa.x, dz = f[1] - sofa.z, tx = tv.x - sofa.x, tz = tv.z - sofa.z; score += 14 * Math.max(0, (dx * tx + dz * tz) / (Math.hypot(dx, dz) * Math.hypot(tx, tz) || 1)) }

  for (const o of solid) if (o.kind === 'nightstand') { const beds = solid.filter(b => b.kind === 'bed' || b.kind === 'single'); if (beds.length) score += beds.some(b => Math.hypot(b.x - o.x, b.z - o.z) < b.d / 2 + b.w / 2) ? 8 : -12 }

  problems.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
  return { problems, ok: !problems.length, floorArea, walkArea, free: clamp(1 - used / floorArea, 0, 1), score, zones, grid: { ...room, mask } }
}

/** Eşyanın sırtı ile arkasındaki duvar arasındaki mesafe; duvar yoksa 400. */
export function backGap(p: Project, o: Item): number {
  if (o.r % 90 !== 0) return 400
  const back = localPoint({ x: 0, z: 0, r: o.r }, 0, -1), q = boxOf(footprint(o))
  let best = 400
  for (const w of wallsOf(p.room)) {
    if (Math.abs(w.n[0] + back[0]) > 0.01 || Math.abs(w.n[1] + back[1]) > 0.01) continue
    const vertical = Math.abs(w.t[1]) > 0.5, lo = vertical ? q.t : q.l, hi = vertical ? q.b : q.r
    const wl = Math.min(vertical ? w.a[1] : w.a[0], vertical ? w.b[1] : w.b[0]), wh = Math.max(vertical ? w.a[1] : w.a[0], vertical ? w.b[1] : w.b[0])
    if (Math.min(hi, wh) - Math.max(lo, wl) < 0.8 * (hi - lo)) continue
    const gap = back[0] < -0.5 ? q.l - w.a[0] : back[0] > 0.5 ? w.a[0] - q.r : back[1] < -0.5 ? q.t - w.a[1] : w.a[1] - q.b
    if (gap > -0.1) best = Math.min(best, gap)
  }
  return best
}
