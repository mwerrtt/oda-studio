import { describe, expect, it } from 'vitest'
import { CATALOG } from '../src/core/catalog'
import { boxOf, convexOverlap, polyArea, polyContains, rectQuad, wallsOf } from '../src/core/geometry'
import { fitsDoor, snapItem, wallGaps } from '../src/core/measure'
import { decodeShare, emptyProject, encodeShare, makeItem, parseProject, sampleProject } from '../src/core/project'
import { lRoom, moveWall, newOpening, openingAt, rectRoom, roomError, setWallLength, shapeRoom } from '../src/core/room'
import { audit, blockersOf, footprint, pairSeats, placementError, seatsOf } from '../src/core/rules'
import { findSpot, searchLayouts } from '../src/core/search'
import { sunAt, sunDirection } from '../src/core/sun'

describe('geometri', () => {
  it('kenar paylaşan dikdörtgenler çakışmaz, taşanlar çakışır', () => {
    expect(convexOverlap(rectQuad(0, 0, 100, 100, 0), rectQuad(100, 0, 100, 100, 0))).toBe(false)
    expect(convexOverlap(rectQuad(0, 0, 100, 100, 0), rectQuad(99, 0, 100, 100, 0))).toBe(true)
    // 45° dönmüş kare: kutuları kesişse de kendileri kesişmez.
    expect(convexOverlap(rectQuad(0, 0, 100, 100, 45), rectQuad(90, 90, 60, 60, 0))).toBe(false)
  })
  it('L odada girinti dışarıdadır', () => {
    const l = lRoom(290, 380, 105, 105, 'tl')
    expect(polyContains(l, rectQuad(50, 50, 60, 60, 0))).toBe(false)
    expect(polyContains(l, rectQuad(100, 100, 60, 60, 0))).toBe(false)
    expect(polyContains(l, rectQuad(40, 145, 80, 80, 0))).toBe(true)
    expect(polyArea(l) / 1e4).toBeCloseTo(9.9175)
  })
  it.each(['rect', 'l', 't', 'u'] as const)('%s biçimi geçerli ve normaller içeri bakar', kind => {
    for (const c of ['tl', 'tr', 'bl', 'br'] as const) {
      const pts = shapeRoom(kind, 400, 500, 120, 130, c)
      expect(roomError(pts)).toBe('')
      for (const w of wallsOf({ points: pts })) expect(polyContains(pts, rectQuad((w.a[0] + w.b[0]) / 2 + w.n[0] * 6, (w.a[1] + w.b[1]) / 2 + w.n[1] * 6, 10, 10, 0))).toBe(true)
    }
  })
  it('duvar taşıma ve uzunluk verme', () => {
    const r = rectRoom(300, 400)
    expect(boxOf(moveWall(r, 1, -50)).r).toBe(350)
    const longer = setWallLength(r, 0, 360)
    expect(wallsOf({ points: longer })[0].length).toBe(360)
    expect(wallsOf({ points: longer })[1].length).toBe(400)
    const l = lRoom(290, 380, 105, 105, 'tl')
    for (let i = 0; i < 6; i++) { const n = setWallLength(l, i, wallsOf({ points: l })[i].length + 20); expect(wallsOf({ points: n })[i].length).toBeCloseTo(wallsOf({ points: l })[i].length + 20); expect(roomError(n)).toBe('') }
    expect(roomError(moveWall(l, 4, 400))).not.toBe('')
  })
})

describe('kapı ve pencere yerleştirme', () => {
  const room = () => emptyProject(rectRoom(400, 300))
  it('gösterilen noktaya en yakın duvara oturur', () => {
    const p = room()
    expect(openingAt('door', p, [200, 10], 'x')).toMatchObject({ wall: 0, offset: 155, width: 90 })
    expect(openingAt('door', p, [390, 150], 'x')).toMatchObject({ wall: 1, offset: 105 })
    expect(openingAt('window', p, [100, 295], 'x')).toMatchObject({ wall: 2, offset: 240, width: 120 })
    // Duvarın dışına ve köşenin ötesine bakmak da en yakın uca oturtur.
    expect(openingAt('door', p, [-30, -5], 'x')!.offset).toBeGreaterThanOrEqual(0)
    expect(openingAt('door', p, [390, -20], 'x')).toMatchObject({ wall: 0, offset: 310 })
  })
  it('var olan kapının üstüne binmez, yer yoksa null döner', () => {
    const p = room(); p.openings = [{ ...openingAt('door', p, [200, 0], 'a')! }]
    const o = openingAt('window', p, [180, 0], 'b')!
    expect(o.wall).toBe(0); expect(o.offset + o.width <= 155 || o.offset >= 245).toBe(true)
    p.openings = wallsOf(p.room).map(w => ({ ...p.openings[0], id: 'k' + w.index, wall: w.index, offset: 0, width: w.length }))
    expect(openingAt('door', p, [200, 0], 'c')).toBeNull()
  })
  it('önünü kapatan eşyayı bulur', () => {
    const p = room(), o = openingAt('door', p, [200, 0], 'x')!
    p.items = [makeItem('closet', { x: 200, z: 40 }), makeItem('rug', { x: 200, z: 100 })]
    expect(blockersOf(p, o).map(i => i.kind)).toEqual(['closet'])
  })
})

describe('kurallar', () => {
  const base = () => { const p = emptyProject(rectRoom(400, 400)); p.openings = [{ ...newOpening('door', p, 'd'), wall: 0, offset: 20 }]; return p }
  it('kapı önü, sınır ve çakışma yakalanır', () => {
    const p = base()
    expect(placementError(p, makeItem('closet', { x: 60, z: 30 }))).toMatch(/Kapının/)
    expect(placementError(p, makeItem('closet', { x: 10, z: 200 }))).toMatch(/sınır/)
    p.items = [makeItem('bed', { x: 200, z: 300, r: 180 })]
    expect(placementError(p, makeItem('desk', { x: 200, z: 300 }))).toMatch(/çakışıyor/)
    expect(placementError(p, makeItem('rug', { x: 200, z: 280 }))).toBe('')
  })
  it('alçak eşya pencere önünde durabilir, yüksek eşya duramaz', () => {
    const p = emptyProject(rectRoom(400, 400))
    p.openings = [{ id: 'w', type: 'window', wall: 0, offset: 100, width: 150, height: 130, bottom: 90, clearance: 40, color: '#ffffff', hinge: 'start' }]
    expect(placementError(p, makeItem('desk', { x: 180, z: 35 }))).toBe('')
    expect(placementError(p, makeItem('closet', { x: 180, z: 30 }))).toMatch(/Pencerenin/)
  })
  it('sandalye masayla eşleşir ve çakışma sayılmaz', () => {
    const p = base(), desk = makeItem('desk', { x: 200, z: 365, r: 180 }), office = makeItem('office')
    Object.assign(office, seatsOf(desk, office)[0]); p.items = [desk, office]
    expect(pairSeats(p.items).get(office.id)).toBe(desk.id)
    expect(audit(p).problems).toEqual([])
  })
  it('yolu kapanan eşya bildirilir', () => {
    const p = base()
    p.items = [makeItem('sofa', { w: 400, x: 200, z: 200, r: 180 }), makeItem('closet', { x: 200, z: 370, r: 180 })]
    expect(audit(p).problems.some(q => /yol yok/.test(q.text))).toBe(true)
  })
  it('örnek oda sorunsuzdur', () => expect(audit(sampleProject()).problems).toEqual([]))
})

describe('ölçüm', () => {
  it('duvar uzaklıkları L odada en yakın duvara göredir', () => {
    const p = emptyProject(lRoom(290, 380, 105, 105, 'tl'))
    expect(wallGaps(p, makeItem('nightstand', { x: 200, z: 50 }))).toEqual({ left: 72.5, right: 67.5, top: 30, bottom: 310 })
  })
  it('duvara ve komşuya yapışır', () => {
    const p = emptyProject(rectRoom(400, 400)); p.items = [makeItem('bed', { x: 200, z: 300, r: 180 })]
    const s = snapItem(p, makeItem('nightstand', { x: 98, z: 377 }), 8, 1)
    expect(s.x).toBeCloseTo(97.5); expect(s.z).toBe(380)
  })
  it('kapıdan geçiş', () => {
    const p = emptyProject(), door = newOpening('door', p, 'd')
    expect(fitsDoor(makeItem('sofa'), [door])!.ok).toBe(true)
    expect(fitsDoor(makeItem('custom', { w: 120, d: 100, h: 110 }), [door])!.ok).toBe(false)
  })
})

describe('düzen araması', () => {
  it('bulunan her düzen kurallara uyar, kilitli eşya oynamaz', () => {
    const p = sampleProject(); p.items.find(i => i.kind === 'closet')!.locked = true
    const res = searchLayouts(p, 2500, 6, 7), closet = p.items.find(i => i.kind === 'closet')!
    expect(res.length).toBeGreaterThan(1)
    for (const l of res) {
      const items = p.items.map(o => ({ ...o, ...l.places[o.id] }))
      expect(audit({ ...p, items }).problems).toEqual([])
      expect(l.places[closet.id]).toMatchObject({ x: closet.x, z: closet.z })
    }
  }, 10000)
  it('dar odada sonuç uydurmaz', () => {
    const p = emptyProject(rectRoom(200, 200)); p.items = [makeItem('bed'), makeItem('closet'), makeItem('sofa')]
    expect(searchLayouts(p, 300, 6, 1)).toEqual([])
  })
  it('katalogdaki her eşya boş odada sorunsuz yer bulur', () => {
    const p = emptyProject(rectRoom(500, 500)); p.openings = [newOpening('door', p, 'd')]
    for (const kind of Object.keys(CATALOG) as (keyof typeof CATALOG)[]) {
      const it0 = makeItem(kind), s = findSpot(p, it0)
      expect(s, kind).not.toBeNull()
      expect(audit({ ...p, items: [{ ...it0, ...s! }] }).problems, kind).toEqual([])
    }
  })
})

describe('kayıt', () => {
  it('v7 projesi içe alınır', () => {
    const p = parseProject({ room: { w: 290, d: 380, nw: 105, nd: 105, h: 255 }, objects: [{ id: 'bed', name: 'Yatak', kind: 'bed', w: 150, d: 200, h: 90, x: 210, z: 275, r: 180, color: '#688e81' }], openings: [{ id: 'k', type: 'door', segment: 1, offset: 15, width: 90, height: 210, bottom: 0, clearance: 90, color: '#9d6f43' }], style: { wall: '#ebe6de', floor: 'walnut' }, preferences: { walkWidth: 70 } })!
    expect(p.room.points).toHaveLength(6); expect(p.items[0]).toMatchObject({ x: 210, w: 150 }); expect(p.openings[0].wall).toBe(1); expect(p.passage).toBe(70); expect(p.style.floor).toBe('walnut')
  })
  it('bozuk veri reddedilir veya düzeltilir', () => {
    expect(parseProject(null)).toBeNull(); expect(parseProject({ room: { points: [[0, 0], [1, 1]] } })).toBeNull()
    expect(parseProject({ room: { points: [[0, 0], [300, 0], [300, 300], [0, 300]] }, items: [{ kind: 'yok', w: 1e9, color: 'red', id: '<x>' }, 5] })!.items[0]).toMatchObject({ kind: 'custom', w: 1000, color: CATALOG.custom.color })
  })
  it('paylaşım bağlantısı gidip gelir', async () => {
    const p = sampleProject(), code = await encodeShare(p), q = await decodeShare(code)
    expect(code.length).toBeLessThan(2000)
    expect({ ...q, id: 0 }).toEqual({ ...p, id: 0 }); expect(await decodeShare('bozuk')).toBeNull()
  })
})

describe('güneş', () => {
  it('sabah doğuda, öğlen güneyde, akşam batıda', () => {
    expect(sunAt(9, 'spring').azimuth).toBeLessThan(180); expect(sunAt(12, 'spring').azimuth).toBeCloseTo(180, 0); expect(sunAt(16, 'spring').azimuth).toBeGreaterThan(180)
    expect(sunAt(12, 'spring').elevation).toBeCloseTo(51, 0); expect(sunAt(12, 'winter').elevation).toBeCloseTo(27.6, 0); expect(sunAt(2, 'summer').elevation).toBeLessThan(0)
    const [x, z] = sunDirection(180, 0); expect(x).toBeCloseTo(0); expect(z).toBeCloseTo(1)
  })
  it('ayak izi 90° dönünce en ve derinlik yer değiştirir', () => {
    const b = boxOf(footprint(makeItem('desk', { r: 90 }))); expect(b.r - b.l).toBe(70); expect(b.b - b.t).toBe(120)
  })
})
