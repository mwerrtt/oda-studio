import { CATALOG } from './catalog'
import { boxOf, boxesTouch, convexOverlap, norm360, polyContains, wallsOf } from './geometry'
import { audit, blocksOpening, footprint, isFlat, localPoint, openingZone, pairSeats, placementError, roomMask, seatsOf, sideZone, type Audit } from './rules'
import type { Item, Placement, Project, Quad, Wall } from './types'

export interface Layout { places: Record<string, Placement>; score: number; walkArea: number }

function mulberry(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
/** Sırtı duvara dayalı konum; u, duvar boyunca eşyanın başlangıcı. */
export function againstWall(w: Wall, o: Item, u: number): Placement {
  const r = norm360(Math.round((Math.atan2(-w.n[0], w.n[1]) * 180) / Math.PI))
  return { x: w.a[0] + w.t[0] * (u + o.w / 2) + w.n[0] * (o.d / 2), z: w.a[1] + w.t[1] * (u + o.w / 2) + w.n[1] * (o.d / 2), r }
}
const near = (h: Item, lx: number, lz: number, r = 0): Placement => { const [x, z] = localPoint(h, lx, lz); return { x, z, r: norm360(h.r + r) } }

/** Yerleşmiş eşyalara göre doğal konumlar: komodin yatağın yanına, sehpa kanepenin önüne. */
function relatives(o: Item, placed: Item[]): Placement[] {
  const out: Placement[] = [], by = (...k: string[]) => placed.filter(p => k.includes(p.kind))
  if (o.kind === 'nightstand') for (const b of by('bed', 'single')) for (const s of [-1, 1]) out.push(near(b, s * (b.w / 2 + o.w / 2 + 2), -b.d / 2 + o.d / 2))
  if (o.kind === 'table') for (const s of by('sofa')) out.push(near(s, 0, s.d / 2 + 40 + o.d / 2))
  if (o.kind === 'rug') {
    for (const s of by('sofa')) out.push(near(s, 0, s.d / 2 + o.w / 2 - 20, 90), near(s, 0, s.d / 2 + o.d / 2 - 20))
    for (const b of by('bed', 'single', 'dining')) out.push(near(b, 0, b.kind === 'dining' ? 0 : b.d * 0.2, 90), near(b, 0, b.kind === 'dining' ? 0 : b.d * 0.2))
  }
  if (o.kind === 'armchair') for (const s of by('sofa')) for (const k of [-1, 1]) out.push(near(s, k * (s.w / 2 + 20 + o.d / 2), s.d / 2 + 55, k < 0 ? 270 : 90))
  if (o.kind === 'floorlamp' || o.kind === 'plant') for (const s of by('sofa', 'armchair', 'desk', 'tvunit', 'bed')) for (const k of [-1, 1]) out.push(near(s, k * (s.w / 2 + o.w / 2 + 3), -s.d / 2 + o.d / 2))
  if (o.kind === 'tvunit') for (const s of by('sofa')) for (const dist of [180, 220, 260, 300]) out.push(near(s, 0, s.d / 2 + dist + o.d / 2, 180))
  if (CATALOG[o.kind].seat) for (const h of by('desk', 'dining')) out.push(...seatsOf(h, o))
  return out
}

/** Yeni veya kopyalanan eşya için uygun boş yer; yoksa null. */
export function findSpot(p: Project, o: Item, near?: { x: number; z: number }): Placement | null {
  const walls = wallsOf(p.room), b = boxOf(p.room.points), cx = near?.x ?? (b.l + b.r) / 2, cz = near?.z ?? (b.t + b.b) / 2, spec = CATALOG[o.kind]
  const strong: Placement[] = [], weak: Placement[] = []
  if (!near) strong.push(...relatives(o, p.items))
  if (spec.wall || !spec.flat) for (const w of walls) for (let u = 0; u <= w.length - o.w + 0.01; u += 5) (spec.wall ? strong : weak).push(againstWall(w, o, u))
  for (const r of [0, 90]) for (let z = b.t + 10; z < b.b; z += 10) for (let x = b.l + 10; x < b.r; x += 10) weak.push({ x, z, r })
  const before = near ? 0 : audit(p).problems.length
  const free = (list: Placement[]) => list.filter(c => !placementError(p, { ...o, ...c }))
  const dist = (c: Placement) => Math.hypot(c.x - cx, c.z - cz)
  for (const list of [strong, weak]) {
    const ok = free(list)
    if (!ok.length) continue
    if (!near) {
      // İlk olarak odada yeni sorun çıkarmayan konumu ara; göreli adaylar önce gelir.
      const step = Math.max(1, Math.floor(ok.length / 60)), mask = roomMask(p.room.points, p.passage)
      for (let i = 0; i < ok.length; i += i < 12 ? 1 : step) if (audit(p, mask, [...p.items, { ...o, ...ok[i] }]).problems.length <= before) return ok[i]
    }
    return ok.sort((a, c) => dist(a) - dist(c))[0]
  }
  return null
}

export function searchLayouts(p: Project, budgetMs: number, count: number, seed: number): Layout[] {
  const rnd = mulberry(seed), walls = wallsOf(p.room), b = boxOf(p.room.points), mask = roomMask(p.room.points, p.passage)
  const zones = p.openings.map(o => ({ o, q: openingZone(o, walls) }))
  const locked = p.items.filter(o => o.locked), hosts = p.items.filter(o => o.kind === 'desk' || o.kind === 'dining')
  // Sandalyeleri masalara dağıt: önce mevcut eşleşmeler, sonra çalışma masası, sonra yemek masası.
  const seatOf = new Map<string, string>(), left = new Map(hosts.map(h => [h.id, h.kind === 'desk' ? 1 : seatsOf(h, { d: 50 }).length]))
  const existing = pairSeats(p.items)
  for (const c of p.items) {
    if (!CATALOG[c.kind].seat || c.locked) continue
    const cur = existing.get(c.id), order = [...(cur ? [cur] : []), ...hosts.filter(h => (c.kind === 'office') === (h.kind === 'desk')).map(h => h.id), ...hosts.map(h => h.id)]
    const host = order.find(id => (left.get(id) ?? 0) > 0)
    if (host) { seatOf.set(c.id, host); left.set(host, left.get(host)! - 1) }
  }
  const main = p.items.filter(o => !o.locked && !seatOf.has(o.id) && !isFlat(o)), flats = p.items.filter(o => !o.locked && isFlat(o))
  const small = new Set(['nightstand', 'table', 'floorlamp', 'plant', 'armchair', 'office', 'chair', 'tvunit', 'mirror'])
  const wallSum = walls.reduce((s, w) => s + w.length, 0)

  const sample = (o: Item, placed: Item[]): Placement => {
    if (rnd() < 0.75) { const rel = relatives(o, placed); if (rel.length) return rel[Math.floor(rnd() * rel.length)] }
    if (CATALOG[o.kind].wall ? rnd() < 0.97 : rnd() < 0.55) {
      let pick = rnd() * wallSum, w = walls[0]
      for (const c of walls) { w = c; if ((pick -= c.length) <= 0) break }
      const room = w.length - o.w, k = rnd()
      return againstWall(w, o, room <= 0 ? 0 : k < 0.28 ? 0 : k < 0.56 ? room : Math.round((rnd() * room) / 5) * 5)
    }
    return { x: Math.round((b.l + rnd() * (b.r - b.l)) / 5) * 5, z: Math.round((b.t + rnd() * (b.b - b.t)) / 5) * 5, r: Math.floor(rnd() * 4) * 90 }
  }
  const fits = (o: Item, placed: Item[], ignore: string): Quad | null => {
    const q = footprint(o), box = boxOf(q)
    if (!polyContains(p.room.points, q)) return null
    for (const z of zones) if (z.q && blocksOpening(o, z.o) && convexOverlap(q, z.q)) return null
    for (const v of placed) if (v.id !== ignore && !isFlat(v)) { const vq = footprint(v); if (boxesTouch(box, boxOf(vq)) && convexOverlap(q, vq)) return null }
    return q
  }
  const usable = (o: Item, placed: Item[], skip: Set<string>) => {
    const a = CATALOG[o.kind].access
    return !a || a.sides.some(s => { const q = sideZone(o, s, a.depth, a.span); return polyContains(p.room.points, q) && !placed.some(v => v.id !== o.id && !isFlat(v) && !skip.has(v.id) && convexOverlap(q, footprint(v))) })
  }

  const found: Layout[] = [], end = performance.now() + budgetMs, seen = new Set<string>()
  while (performance.now() < end && found.length < 260) {
    const order = [...main].sort((x, y) => (Number(small.has(x.kind)) - Number(small.has(y.kind))) * 1e6 + (y.w * y.d - x.w * x.d) * (0.6 + rnd() * 0.8))
    const placed: Item[] = [...locked]
    let failed = false
    for (const o of order) {
      let done = false
      for (let k = 0; k < 45 && !done; k++) {
        const c = { ...o, ...sample(o, placed) }
        if (!fits(c, placed, '')) continue
        const chairs = [...seatOf].filter(([, h]) => h === o.id).map(([id]) => p.items.find(i => i.id === id)!), seated: Item[] = []
        if (chairs.length) {
          const seats = seatsOf(c, chairs[0]).filter(s => fits({ ...chairs[0], ...s }, placed, c.id))
          if (seats.length < chairs.length) continue
          chairs.forEach((ch, i) => { const s = seatsOf(c, ch).find(q => seats[i] && Math.hypot(q.x - seats[i].x, q.z - seats[i].z) < 30) ?? seats[i]; seated.push({ ...ch, ...s }) })
        }
        const next = [...placed, c, ...seated], skip = new Set(seated.map(s => s.id))
        if (!usable(c, next, skip) || placed.some(v => !seatOf.has(v.id) && !usable(v, next, new Set([...seatOf].filter(([, h]) => h === v.id).map(([id]) => id))))) continue
        placed.push(c, ...seated); done = true
      }
      if (!done) { failed = true; break }
    }
    if (failed) continue
    for (const f of flats) {
      const rel = relatives(f, placed).map(c => ({ ...f, ...c })).find(c => polyContains(p.room.points, footprint(c)))
      const alt = rel ?? [f, ...Array.from({ length: 30 }, () => ({ ...f, x: b.l + rnd() * (b.r - b.l), z: b.t + rnd() * (b.b - b.t), r: rnd() < 0.5 ? 0 : 90 }))].find(c => polyContains(p.room.points, footprint(c)))
      if (alt) placed.push(alt); else failed = true
    }
    if (failed) continue
    const key = placed.map(o => `${o.id}${Math.round(o.x / 10)},${Math.round(o.z / 10)},${o.r}`).sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    const res: Audit = audit(p, mask, placed)
    if (!res.ok) continue
    found.push({ score: res.score, walkArea: res.walkArea, places: Object.fromEntries(placed.map(o => [o.id, { x: Math.round(o.x * 10) / 10, z: Math.round(o.z * 10) / 10, r: o.r }])) })
  }
  // Puanı yüksek ama birbirinden gerçekten farklı düzenleri seç.
  found.sort((x, y) => y.score - x.score)
  const big = [...main].sort((x, y) => y.w * y.d - x.w * x.d).slice(0, 4), out: Layout[] = []
  const differs = (x: Layout, y: Layout, min: number) => big.reduce((s, o) => s + Math.hypot(x.places[o.id].x - y.places[o.id].x, x.places[o.id].z - y.places[o.id].z) + (x.places[o.id].r !== y.places[o.id].r ? 60 : 0), 0) > min
  for (const min of [160, 70, 20]) for (const l of found) { if (out.length >= count) break; if (!out.includes(l) && out.every(o => differs(o, l, min))) out.push(l) }
  return out.sort((x, y) => y.score - x.score)
}
