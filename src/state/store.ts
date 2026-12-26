import { create } from 'zustand'
import { CATALOG, MAX_ITEMS } from '../core/catalog'
import { boxOf, norm360 } from '../core/geometry'
import { snapItem, type Guide } from '../core/measure'
import { makeItem, newId, sampleProject } from '../core/project'
import { fitOpening, roomError, setWallLength } from '../core/room'
import { audit, blockersOf, footprint, placementError, type Audit } from '../core/rules'
import { findSpot, type Layout } from '../core/search'
import type { Season } from '../core/sun'
import type { Item, ItemKind, Opening, Project, Pt } from '../core/types'
import { lastProject, listProjects, loadPrefs, loadProject, migrateLegacy, removeProject, saveProject, savePrefs, type Meta } from './storage'

export type Mode = 'plan' | '3d' | 'walk'
export type Tab = 'room' | 'items' | 'layout' | 'ai'
export type Selection = { type: 'item' | 'opening'; id: string } | { type: 'wall'; id: number } | null
export interface Prefs { hour: number; season: Season; theme: 'system' | 'light' | 'dark'; snap: boolean; grid: boolean; labels: boolean }

interface State {
  project: Project
  past: Project[]
  future: Project[]
  selection: Selection
  mode: Mode
  tab: Tab | null
  prefs: Prefs
  library: Meta[]
  guides: Guide[]
  gesture: Project | null
  /** Yeri seçilmeyi bekleyen kapı veya pencere. */
  placing: Opening['type'] | null
  toast: { id: number; text: string; undo?: boolean } | null
  saved: boolean
  dialog: 'projects' | 'new' | 'help' | null
  firstRun: boolean
}
const defaults: Prefs = { hour: 14, season: 'spring', theme: 'system', snap: true, grid: true, labels: true }
function readPrefs(): Prefs {
  const v = loadPrefs() as Partial<Prefs> | null, p = { ...defaults }
  if (!v || typeof v !== 'object') return p
  if (typeof v.hour === 'number' && v.hour >= 0 && v.hour <= 24) p.hour = v.hour
  if (v.season === 'winter' || v.season === 'spring' || v.season === 'summer') p.season = v.season
  if (v.theme === 'light' || v.theme === 'dark') p.theme = v.theme
  for (const k of ['snap', 'grid', 'labels'] as const) if (typeof v[k] === 'boolean') p[k] = v[k]!
  return p
}

migrateLegacy()
const last = lastProject(), wide = innerWidth > 860

export const useStore = create<State>(() => ({
  project: last ?? sampleProject(), past: [], future: [], selection: null, mode: 'plan', tab: wide ? (last ? 'items' : 'room') : null,
  prefs: readPrefs(), library: listProjects(), guides: [], gesture: null, placing: null, toast: null, saved: true, dialog: last ? null : 'new', firstRun: !last,
}))
const get = useStore.getState, set = useStore.setState

/* ---------- kayıt ---------- */
let timer = 0
const flush = () => { if (!timer) return; clearTimeout(timer); timer = 0; const ok = saveProject(get().project); set({ saved: ok, library: listProjects() }); if (!ok) toast('Tarayıcı kaydı dolu veya kapalı. Projeni dosya olarak indir.') }
useStore.subscribe((s, p) => {
  if (s.prefs !== p.prefs) savePrefs(s.prefs)
  if (s.project === p.project || s.gesture || s.firstRun) return
  clearTimeout(timer); timer = window.setTimeout(flush, 350)
})
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush() })

/* ---------- temel ---------- */
let toastId = 0
export function toast(text: string, undo = false) { set({ toast: { id: ++toastId, text, undo } }) }
const push = (before: Project) => ({ past: [...get().past.slice(-99), before], future: [] as Project[], firstRun: false })
export function edit(fn: (p: Project) => Project) { const before = get().project, next = fn(before); if (next !== before) set({ project: next, ...push(before) }) }
/** Sürükleme gibi sürekli işlemler tek geri alma adımı olur. */
export function begin() { if (!get().gesture) set({ gesture: get().project }) }
export function live(p: Project, guides: Guide[] = []) { set({ project: p, guides }) }
export function end(cancel = false) { const g = get().gesture; if (!g) return; if (cancel || g === get().project) set({ project: g, gesture: null, guides: [] }); else { const project = get().project; set({ gesture: null, guides: [], ...push(g) }); set({ project: { ...project } }) } }
export function undo() { const { past, project, future, gesture } = get(); if (!past.length || gesture) return; set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future], ...keepSelection(past[past.length - 1]) }) }
export function redo() { const { past, project, future, gesture } = get(); if (!future.length || gesture) return; set({ project: future[0], future: future.slice(1), past: [...past, project], ...keepSelection(future[0]) }) }
function keepSelection(p: Project) { const s = get().selection; if (!s) return {}; const ok = s.type === 'item' ? p.items.some(i => i.id === s.id) : s.type === 'opening' ? p.openings.some(o => o.id === s.id) : (s.id as number) < p.room.points.length; return ok ? {} : { selection: null } }
export const select = (selection: Selection) => set({ selection })
export const setPrefs = (p: Partial<Prefs>) => set({ prefs: { ...get().prefs, ...p } })
export const setMode = (mode: Mode) => set({ mode, guides: [], placing: null })
export const setTab = (tab: Tab | null) => set({ tab })
export const openDialog = (dialog: State['dialog']) => set({ dialog })

/* ---------- eşyalar ---------- */
const mapItem = (p: Project, id: string, fn: (o: Item) => Item): Project => ({ ...p, items: p.items.map(o => (o.id === id ? fn(o) : o)) })
export const getItem = (id: string) => get().project.items.find(o => o.id === id)
export function patchItem(id: string, patch: Partial<Item>) { edit(p => mapItem(p, id, o => ({ ...o, ...patch }))) }
export function addItem(kind: ItemKind, over: Partial<Item> = {}): Item | null {
  const p = get().project
  if (p.items.length >= MAX_ITEMS) { toast(`Bir odaya en çok ${MAX_ITEMS} eşya eklenebilir.`); return null }
  const o = makeItem(kind, over), spot = findSpot(p, o)
  if (spot) Object.assign(o, spot); else { const b = boxOf(p.room.points); o.x = (b.l + b.r) / 2; o.z = (b.t + b.b) / 2 }
  edit(q => ({ ...q, items: [...q.items, o] })); select({ type: 'item', id: o.id })
  toast(spot ? `${o.name} eklendi` : `${o.name} için boş yer yok, ortaya kondu. Yer açıp taşı.`, true)
  return o
}
export function duplicateItem(id: string) {
  const p = get().project, src = getItem(id)
  if (!src) return
  if (p.items.length >= MAX_ITEMS) { toast(`Bir odaya en çok ${MAX_ITEMS} eşya eklenebilir.`); return }
  const o: Item = { ...src, id: newId('e'), locked: undefined }, spot = findSpot(p, o, src)
  if (!spot) { toast('Kopya için boş yer yok.'); return }
  Object.assign(o, spot); edit(q => ({ ...q, items: [...q.items, o] })); select({ type: 'item', id: o.id }); toast(`${o.name} çoğaltıldı`, true)
}
export function removeSelected() {
  const s = get().selection
  if (!s || s.type === 'wall') return
  if (s.type === 'item') { const o = getItem(s.id); if (!o) return; if (o.locked) { toast(`${o.name} kilitli. Silmek için önce kilidi aç.`); return } edit(p => ({ ...p, items: p.items.filter(i => i.id !== s.id) })); toast(`${o.name} silindi`, true) }
  else { const o = get().project.openings.find(i => i.id === s.id); edit(p => ({ ...p, openings: p.openings.filter(i => i.id !== s.id) })); toast(`${o?.type === 'door' ? 'Kapı' : 'Pencere'} silindi`, true) }
  select(null)
}
export function nudge(dx: number, dz: number) { const s = get().selection; if (s?.type !== 'item') return; const o = getItem(s.id); if (o && !o.locked) patchItem(o.id, { x: o.x + dx, z: o.z + dz }) }
/** Döndürürken duvara taşarsa eşya içeri kaydırılır. */
export function rotateItem(id: string, deg: number) {
  const p = get().project, o = getItem(id)
  if (!o || o.locked) return
  const c = { ...o, r: norm360(o.r + deg) }
  if (placementError(p, c) && !placementError(p, o)) {
    let best: Item | null = null, bd = 120
    for (let dx = -80; dx <= 80; dx += 5) for (let dz = -80; dz <= 80; dz += 5) { const d = Math.hypot(dx, dz); if (d < bd) { const t = { ...c, x: c.x + dx, z: c.z + dz }; if (!placementError(p, t)) { best = t; bd = d } } }
    if (best) { patchItem(id, { r: best.r, x: best.x, z: best.z }); return }
  }
  patchItem(id, { r: c.r })
}
/* Sürükleme: eşya serbestçe izler, geçersiz yere bırakılırsa son geçerli yerine döner. */
let lastGood: Item | null = null
export function dragItemStart(id: string) { const o = getItem(id); if (!o || o.locked) return; begin(); lastGood = placementError(get().project, o) ? null : o }
export function dragItem(id: string, x: number, z: number, precise = false) {
  const { gesture, project, prefs } = get(), o = project.items.find(i => i.id === id)
  if (!gesture || !o) return
  const s = prefs.snap && !precise ? snapItem(project, { ...o, x, z }, 9, 5) : { x: Math.round(x), z: Math.round(z), guides: [] }, next = { ...o, x: s.x, z: s.z }
  if (!placementError(project, next)) lastGood = next
  live(mapItem(project, id, () => next), s.guides)
}
export function dragItemEnd(id: string) {
  const { gesture, project } = get(), o = project.items.find(i => i.id === id)
  if (!gesture || !o) return
  const err = placementError(project, o)
  if (err && lastGood) { const good = lastGood; live(mapItem(project, id, () => good)); toast(`${err}. ${o.name} son uygun yerine döndü.`) }
  lastGood = null; end()
}

/* ---------- kapı, pencere, duvar ---------- */
/** Yeri kullanıcı seçer: planda duvarı gösterene kadar hiçbir şey eklenmez. */
export function startPlacing(type: Opening['type']) { if (get().placing === type) { cancelPlacing(); return } set({ placing: type, mode: 'plan', selection: null, guides: [], ...(innerWidth > 860 ? {} : { tab: null }) }) }
export const cancelPlacing = () => set({ placing: null })
export function placeOpening(o: Opening) {
  const p = get().project, name = o.type === 'door' ? 'Kapı' : 'Pencere', front = blockersOf(p, o)
  edit(q => ({ ...q, openings: [...q.openings, { ...o, id: newId('a') }] }))
  set({ placing: null, selection: { type: 'opening', id: get().project.openings.at(-1)!.id } })
  toast(front.length ? `${name} eklendi ama önünde ${front[0].name} duruyor.` : `${name} eklendi`, true)
}
const withOpening = (p: Project, id: string, patch: Partial<Opening>): Project => ({ ...p, openings: p.openings.map(o => (o.id === id ? fitOpening({ ...o, ...patch }, p.room) : o)) })
export const patchOpening = (id: string, patch: Partial<Opening>) => edit(p => withOpening(p, id, patch))
export const liveOpening = (id: string, patch: Partial<Opening>) => live(withOpening(get().project, id, patch))

const withPoints = (p: Project, points: Pt[]): Project => { const room = { ...p.room, points }; return { ...p, room, openings: p.openings.map(o => fitOpening(o, room)) } }
/** Oda sınırını değiştirir; hata varsa uygulamadan metnini döner. */
export function setPoints(points: Pt[]): string { const e = roomError(points); if (!e) edit(p => withPoints({ ...p, openings: p.openings.filter(o => o.wall < points.length) }, points)); return e }
/** Duvar sürüklerken o duvara dayalı eşyalar duvarla birlikte gider. */
export function liveWall(index: number, points: Pt[]): boolean {
  const base = get().gesture
  if (!base || roomError(points)) return false
  const a = base.room.points[index], b = base.room.points[(index + 1) % base.room.points.length], vertical = Math.abs(a[0] - b[0]) < 0.01, dx = points[index][0] - a[0], dz = points[index][1] - a[1]
  const lo = Math.min(vertical ? a[1] : a[0], vertical ? b[1] : b[0]), hi = Math.max(vertical ? a[1] : a[0], vertical ? b[1] : b[0])
  live(withPoints({ ...base, items: base.items.map(o => {
    const q = boxOf(footprint(o)), touch = vertical ? Math.min(Math.abs(q.l - a[0]), Math.abs(q.r - a[0])) < 1.5 && q.b > lo && q.t < hi : Math.min(Math.abs(q.t - a[1]), Math.abs(q.b - a[1])) < 1.5 && q.r > lo && q.l < hi
    return touch && !o.locked ? { ...o, x: o.x + dx, z: o.z + dz } : o
  }) }, points))
  return true
}

/** Uzunluk yazılınca bitişteki komşu duvar kayar; dayalı eşyalar onunla gider. */
export function resizeWall(index: number, length: number): string {
  const pts = setWallLength(get().project.room.points, index, length), e = roomError(pts)
  if (e) return e
  begin(); liveWall((index + 1) % pts.length, pts); end(); return ''
}

/* ---------- düzenler ---------- */
export function applyLayout(l: Layout) { edit(p => ({ ...p, items: p.items.map(o => (l.places[o.id] && !o.locked ? { ...o, ...l.places[o.id] } : o)) })) }

/* ---------- projeler ---------- */
export function openProject(p: Project, dialog: State['dialog'] = null) { flush(); set({ project: p, past: [], future: [], selection: null, gesture: null, placing: null, guides: [], dialog, firstRun: false }); saveProject(p); set({ library: listProjects(), saved: true }) }
export function openStored(id: string) { const p = loadProject(id); if (p) openProject(p); else toast('Bu proje okunamadı.') }
export function deleteStored(id: string) {
  removeProject(id)
  if (id === get().project.id) { clearTimeout(timer); timer = 0; const next = lastProject(); if (next) openProject(next, 'projects'); else set({ project: sampleProject(), past: [], future: [], selection: null, firstRun: true, dialog: 'new' }) }
  set({ library: listProjects() })
}
export function copyProject() { const p = get().project; openProject({ ...p, id: newId('p'), name: `${p.name} (kopya)`.slice(0, 80) }); toast('Kopya oluşturuldu. Aslı projelerinde duruyor.') }

/* ---------- denetim: proje değişince bir kez hesaplanır ---------- */
let cached: { p: Project; a: Audit } | null = null
export function auditOf(p: Project): Audit { if (cached?.p !== p) cached = { p, a: audit(p) }; return cached.a }
export { CATALOG }
