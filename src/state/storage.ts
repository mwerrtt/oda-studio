import { newId, parseProject } from '../core/project'
import type { Project } from '../core/types'

export interface Meta { id: string; name: string; updated: number }
const P = 'oda:p:', INDEX = 'oda:projeler', LAST = 'oda:son', PREFS = 'oda:tercihler'
const read = (k: string): unknown => { try { const v = localStorage.getItem(k); return v === null ? null : JSON.parse(v) } catch { return null } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true } catch { return false } }

export function listProjects(): Meta[] {
  const v = read(INDEX)
  return Array.isArray(v) ? v.filter((m): m is Meta => !!m && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.updated === 'number').sort((a, b) => b.updated - a.updated) : []
}
export function saveProject(p: Project): boolean {
  const ok = write(P + p.id, p) && write(INDEX, [{ id: p.id, name: p.name, updated: Date.now() }, ...listProjects().filter(m => m.id !== p.id)])
  if (ok) write(LAST, p.id)
  return ok
}
export const loadProject = (id: string) => parseProject(read(P + id))
export function removeProject(id: string) { try { localStorage.removeItem(P + id) } catch { /* depolama kapalı */ } write(INDEX, listProjects().filter(m => m.id !== id)) }
export function lastProject(): Project | null {
  const id = read(LAST), list = listProjects()
  for (const k of [typeof id === 'string' ? id : '', ...list.map(m => m.id)]) { const p = k && loadProject(k); if (p) return p }
  return null
}
export const loadPrefs = () => read(PREFS)
export const savePrefs = (v: unknown) => write(PREFS, v)

/** Önceki sürümlerin kaydını ve favorilerini proje olarak içe alır; eski API anahtarlarını tarayıcıdan siler. */
export function migrateLegacy() {
  try {
    for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith('oda-studio-ai-')) s.removeItem(k)
    if (localStorage.getItem('oda:goc')) return
    const favs = read('oda-studio-favorites-v1')
    if (Array.isArray(favs)) for (const f of [...favs].reverse()) { const p = parseProject({ ...f?.project, name: f?.name }); if (p) { p.id = newId('p'); saveProject(p) } }
    for (const k of ['oda-studio-v7', 'oda-studio-v5', 'oda-studio-v2', 'oda-studio-v1']) { const p = parseProject({ ...(read(k) as object), name: 'Önceki odam' }); if (p) { p.id = newId('p'); saveProject(p); break } }
    localStorage.setItem('oda:goc', '1')
  } catch { /* depolama kapalı */ }
}
