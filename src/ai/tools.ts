import { FLOORS, KINDS, MAX_ITEMS } from '../core/catalog'
import { boxOf, clamp, norm360, round1, wallsOf } from '../core/geometry'
import { makeItem, newId } from '../core/project'
import { cleanPoints, fitOpening, newOpening, roomError } from '../core/room'
import { audit, footprint, placementError } from '../core/rules'
import { findSpot, type Layout } from '../core/search'
import type { FloorKind, Item, ItemKind, Opening, Project, Pt } from '../core/types'

export interface Step { ok: boolean; text: string }

/* ---------- odanın modele giden özeti ---------- */
export function roomState(p: Project) {
  return JSON.stringify({
    room: { points: p.room.points, height: p.room.height }, walls: wallsOf(p.room).map(w => ({ index: w.index, from: w.a, to: w.b, length: round1(w.length), inward: w.n })),
    openings: p.openings.map(({ color: _c, ...o }) => o),
    items: p.items.map(o => { const b = boxOf(footprint(o)); return { id: o.id, kind: o.kind, name: o.name, w: o.w, d: o.d, h: o.h, x: round1(o.x), z: round1(o.z), rotation: o.r, color: o.color, ...(o.locked ? { locked: true } : {}), bounds: { left: round1(b.l), right: round1(b.r), top: round1(b.t), bottom: round1(b.b) } } }),
    style: { wall_color: p.style.wall, floor: p.style.floor }, top_faces_degrees: p.north, passage_cm: p.passage, problems: audit(p).problems.map(q => q.text),
  })
}

/* ---------- araçlar: model çıktısı güvenilmez, her alan denetlenir ---------- */
const HEX = /^#[0-9a-f]{6}$/i
const isNum = (v: unknown, lo = -5000, hi = 5000): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
export async function runTool(p: Project, name: string, raw: unknown, search: (p: Project) => Promise<Layout[]>): Promise<{ p: Project; step: Step }> {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const no = (text: string) => ({ p, step: { ok: false, text } }), yes = (q: Project, text: string) => ({ p: q, step: { ok: true, text } })
  const item = p.items.find(o => o.id === a.id), op = p.openings.find(o => o.id === a.id), put1 = (o: Item) => ({ ...p, items: p.items.map(i => (i.id === o.id ? o : i)) })
  const look = (): Partial<Item> | string => {
    const q: Partial<Item> = {}
    for (const k of ['w', 'd', 'h'] as const) if (a[k] !== undefined) { if (!isNum(a[k], 5, k === 'h' ? 400 : 1000)) return `${k} geçersiz.`; q[k] = Math.round(a[k] as number) }
    if (a.color !== undefined) { if (typeof a.color !== 'string' || !HEX.test(a.color)) return 'Renk #rrggbb olmalı.'; q.color = a.color.toLowerCase() }
    if (a.name !== undefined) { if (typeof a.name !== 'string' || !a.name.trim()) return 'Ad boş olamaz.'; q.name = a.name.trim().slice(0, 60) }
    return q
  }
  const place = (o: Item, why: string) => { const e = placementError(p, o); return e ? no(`${o.name} ${why}: ${e.toLocaleLowerCase('tr')}.`) : null }
  if (['move_item', 'rotate_item', 'update_item', 'remove_item'].includes(name)) { if (!item) return no('Bu kimlikte eşya yok.'); if (item.locked) return no(`${item.name} kilitli.`) }
  switch (name) {
    case 'move_item': { if (!isNum(a.x) || !isNum(a.z)) return no('x ve z sayı olmalı.'); const o = { ...item!, x: round1(a.x), z: round1(a.z) }; return place(o, 'oraya taşınamadı') ?? yes(put1(o), `${o.name} taşındı`) }
    case 'rotate_item': {
      if (!isNum(a.rotation, -360, 720)) return no('Açı geçersiz.')
      const o = { ...item!, r: norm360(Math.round(a.rotation / 15) * 15) }
      if (!placementError(p, o)) return yes(put1(o), `${o.name} ${o.r}° döndürüldü`)
      let best: Item | null = null, bd = Infinity
      for (let x = -80; x <= 80; x += 5) for (let z = -80; z <= 80; z += 5) { const d = Math.hypot(x, z), t = { ...o, x: o.x + x, z: o.z + z }; if (d < bd && !placementError(p, t)) { best = t; bd = d } }
      return best ? yes(put1(best), `${o.name} ${o.r}° döndürüldü`) : no(`${o.name} bu açıda sığmıyor.`)
    }
    case 'update_item': { const q = look(); if (typeof q === 'string') return no(q); if (!Object.keys(q).length) return no('Değişecek alan yok.'); const o = { ...item!, ...q }; return (q.w || q.d || q.h ? place(o, 'yeni ölçüsüyle sığmıyor') : null) ?? yes(put1(o), `${o.name} güncellendi`) }
    case 'add_item': {
      if (!(KINDS as unknown[]).includes(a.kind)) return no('Bilinmeyen eşya türü.')
      if (p.items.length >= MAX_ITEMS) return no(`En çok ${MAX_ITEMS} eşya olabilir.`)
      const q = look(); if (typeof q === 'string') return no(q)
      const o = makeItem(a.kind as ItemKind, q)
      if (isNum(a.x) && isNum(a.z)) { Object.assign(o, { x: round1(a.x), z: round1(a.z), r: isNum(a.rotation, -360, 720) ? norm360(Math.round(a.rotation / 15) * 15) : 0 }); const e = place(o, 'oraya konamadı'); if (e) return e }
      else { const s = findSpot(p, o); if (!s) return no(`${o.name} için boş yer yok.`); Object.assign(o, s) }
      return { p: { ...p, items: [...p.items, o] }, step: { ok: true, text: `${o.name} eklendi` } }
    }
    case 'remove_item': return yes({ ...p, items: p.items.filter(o => o !== item) }, `${item!.name} kaldırıldı`)
    case 'set_style': {
      const s = { ...p.style }
      if (a.wall_color !== undefined) { if (typeof a.wall_color !== 'string' || !HEX.test(a.wall_color)) return no('Renk #rrggbb olmalı.'); s.wall = a.wall_color.toLowerCase() }
      if (a.floor !== undefined) { if (typeof a.floor !== 'string' || !Object.hasOwn(FLOORS, a.floor)) return no('Bilinmeyen zemin.'); s.floor = a.floor as FloorKind }
      return yes({ ...p, style: s }, 'Duvar ve zemin güncellendi')
    }
    case 'set_room': {
      const room = { ...p.room }
      if (a.height !== undefined) { if (!isNum(a.height, 180, 600)) return no('Tavan 180-600 cm olmalı.'); room.height = Math.round(a.height) }
      if (a.points !== undefined) {
        if (!Array.isArray(a.points) || !a.points.every(q => Array.isArray(q) && q.length === 2 && isNum(q[0]) && isNum(q[1]))) return no('Köşeler [[x,z],...] olmalı.')
        const pts = cleanPoints((a.points as Pt[]).slice(0, 40).map(([x, z]) => [Math.round(x), Math.round(z)])), e = roomError(pts)
        if (e) return no(e)
        room.points = pts
      }
      return yes({ ...p, room, openings: p.openings.filter(o => o.wall < room.points.length).map(o => fitOpening(o, room)) }, 'Oda ölçüleri güncellendi')
    }
    case 'add_opening': case 'update_opening': {
      const add = name === 'add_opening'
      if (add ? a.type !== 'door' && a.type !== 'window' : !op) return no(add ? 'Tür door veya window olmalı.' : 'Bu kimlikte kapı veya pencere yok.')
      if (a.wall !== undefined && !(Number.isInteger(a.wall) && isNum(a.wall, 0, p.room.points.length - 1))) return no('Bu numarada duvar yok.')
      const o: Opening = { ...(add ? newOpening(a.type as Opening['type'], p, newId('a')) : op!) }
      if (add && a.offset === undefined && typeof a.wall === 'number') o.offset = clamp((wallsOf(p.room)[a.wall].length - o.width) / 2, 0, 5000)
      for (const k of ['wall', 'offset', 'width', 'height', 'bottom'] as const) if (isNum(a[k], 0)) o[k] = Math.round(a[k] as number)
      if (a.hinge === 'start' || a.hinge === 'end') o.hinge = a.hinge
      const f = fitOpening(o, p.room), t = f.type === 'door' ? 'Kapı' : 'Pencere'
      return yes({ ...p, openings: add ? [...p.openings, f] : p.openings.map(q => (q.id === f.id ? f : q)) }, `${t} ${add ? 'eklendi' : 'güncellendi'}`)
    }
    case 'remove_opening': return op ? yes({ ...p, openings: p.openings.filter(o => o !== op) }, `${op.type === 'door' ? 'Kapı' : 'Pencere'} kaldırıldı`) : no('Bu kimlikte kapı veya pencere yok.')
    case 'check_layout': { const q = audit(p); return { p, step: { ok: true, text: q.ok ? 'Denetlendi, sorun yok' : `Denetlendi, ${q.problems.length} sorun var: ${q.problems.map(x => x.text).join(' ')}` } } }
    case 'auto_arrange': { const [best] = await search(p); return best ? yes({ ...p, items: p.items.map(o => (o.locked || !best.places[o.id] ? o : { ...o, ...best.places[o.id] })) }, 'Yeni düzen uygulandı') : no('Bu eşyalarla kurallara uyan düzen bulunamadı.') }
    default: return no('Bilinmeyen işlem.')
  }
}
