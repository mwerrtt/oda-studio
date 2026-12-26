import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react'
import { boxOf, clamp, wallsOf } from '../core/geometry'
import { wallGaps } from '../core/measure'
import { moveWall, openingAt } from '../core/room'
import { blockersOf, footprint, openingZone, placementError } from '../core/rules'
import type { Item, Opening, Pt } from '../core/types'
import { auditOf, begin, cancelPlacing, dragItem, dragItemEnd, dragItemStart, end, liveOpening, liveWall, patchItem, placeOpening, rotateItem, select, toast, useStore } from '../state/store'
import { byLayer, FloorArt, ItemArt, OpeningArt, path, WALL_T, WallArt, outerPoints } from './PlanArt'

const RULER = 26
interface Cam { x: number; z: number; s: number }
type Act =
  | { k: 'pan'; id: number; x: number; y: number; cam: Cam; moved: boolean }
  | { k: 'item'; id: number; item: string; x: number; y: number; ox: number; oz: number; moved: boolean }
  | { k: 'rotate'; id: number; item: string }
  | { k: 'opening'; id: number; opening: string; grab: number; moved: boolean; x: number; y: number }
  | { k: 'place'; id: number }
  | { k: 'wall'; id: number; wall: number; x: number; y: number; points: Pt[]; moved: boolean }

export function PlanEditor({ inset, held, api }: { inset: { l: number; r: number; t: number; b: number }; held: boolean; api: { current: { fit(): void; zoom(f: number): void } | null } }) {
  const project = useStore(s => s.project), sel = useStore(s => s.selection), guides = useStore(s => s.guides), prefs = useStore(s => s.prefs), tab = useStore(s => s.tab), gesture = useStore(s => s.gesture), placing = useStore(s => s.placing)
  const svg = useRef<SVGSVGElement>(null), act = useRef<Act | null>(null), putAt = useRef(-1e4), touches = useRef(new Map<number, Pt>()), pinch = useRef<{ d: number; cam: Cam; mid: Pt } | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 }), [cam, setCam] = useState<Cam | null>(null), [cursor, setCursor] = useState<Pt | null>(null), [ghost, setGhost] = useState<Opening | null>(null)
  const shift = useRef(0), insetRef = useRef(inset); insetRef.current = inset

  const fit = useCallback(() => {
    const { room } = useStore.getState().project, b = boxOf(room.points), i = insetRef.current, el = svg.current
    if (!el || !el.clientWidth) return
    const W = el.clientWidth, H = el.clientHeight, pad = 58, w = b.r - b.l + 2 * WALL_T, d = b.b - b.t + 2 * WALL_T
    const s = clamp(Math.min((W - i.l - i.r - RULER - pad * 2) / w, (H - i.t - i.b - RULER - pad * 2) / d), 0.12, 4)
    shift.current = 0
    setCam({ s, x: (b.l + b.r) / 2 - (i.l - i.r + RULER) / 2 / s, z: (b.t + b.b) / 2 - (i.t - i.b + RULER) / 2 / s })
  }, [])
  useEffect(() => { const ro = new ResizeObserver(() => { const el = svg.current; if (el) setSize({ w: el.clientWidth, h: el.clientHeight }) }); ro.observe(svg.current!); return () => ro.disconnect() }, [])
  const ready = size.w > 0
  useEffect(() => { if (ready) fit() }, [ready, project.id, fit, inset.l, inset.b])
  // Oda ekrandan taşacak kadar değiştiyse görünümü topla (sürüklerken dokunma).
  useEffect(() => {
    if (gesture || !cam || !size.w) return
    const b = boxOf(project.room.points), i = insetRef.current, X = (x: number) => size.w / 2 + (x - cam.x) * cam.s, Z = (z: number) => size.h / 2 + (z - cam.z) * cam.s
    if (X(b.l) < 0 || X(b.r) > size.w || Z(b.t) < 0 || Z(b.b) > size.h - i.b) fit()
  }, [project.room, gesture])
  const zoomAt = useCallback((f: number, px?: number, py?: number) => { shift.current = 0; setCam(c => {
    const el = svg.current; if (!c || !el) return c
    const s = clamp(c.s * f, 0.12, 8), dx = (px ?? el.clientWidth / 2) - el.clientWidth / 2, dy = (py ?? el.clientHeight / 2) - el.clientHeight / 2
    return { s, x: c.x + dx / c.s - dx / s, z: c.z + dy / c.s - dy / s }
  }) }, [])
  useEffect(() => { api.current = { fit, zoom: f => zoomAt(f) }; return () => { api.current = null } }, [api, fit, zoomAt])
  useEffect(() => {
    const el = svg.current!, wheel = (e: WheelEvent) => {
      e.preventDefault(); const b = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 40 && e.deltaX === 0 && e.deltaMode === 0 && Number.isInteger(e.deltaY) || e.deltaMode === 1) zoomAt(Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 30 : 1), -120, 120) * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX - b.left, e.clientY - b.top)
      else { shift.current = 0; setCam(c => c && { ...c, x: c.x + e.deltaX / c.s, z: c.z + e.deltaY / c.s }) }
    }
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel)
  }, [zoomAt])

  const c = cam ?? { x: 0, z: 0, s: 1 }, sx = (x: number) => size.w / 2 + (x - c.x) * c.s, sz = (z: number) => size.h / 2 + (z - c.z) * c.s
  const world = (e: { clientX: number; clientY: number }): Pt => { const b = svg.current!.getBoundingClientRect(); return [c.x + (e.clientX - b.left - size.w / 2) / c.s, c.z + (e.clientY - b.top - size.h / 2) / c.s] }
  const walls = useMemo(() => wallsOf(project.room), [project.room]), audit = auditOf(project), bounds = boxOf(project.room.points)
  const item = sel?.type === 'item' ? project.items.find(i => i.id === sel.id) : undefined
  const bad = useMemo(() => new Set(audit.problems.filter(p => p.level === 'error').flatMap(p => p.items)), [audit])
  const items = useMemo(() => byLayer(project.items), [project.items])

  // Ayar paneli planın üstüne açılınca seçilen şey altında kalmasın diye plan sola kayar; panel kapanınca geri gelir.
  useEffect(() => {
    if (held || !cam || !size.w) return
    if (!inset.r) { const d = shift.current; shift.current = 0; if (d) setCam({ ...cam, x: cam.x - d }); return }
    const o = sel?.type === 'opening' ? project.openings.find(q => q.id === sel.id) : undefined, w = sel?.type === 'wall' ? walls[sel.id] : undefined, q = o && openingZone({ ...o, clearance: Math.max(1, o.clearance) }, walls)
    const b = item ? boxOf(footprint(item)) : q ? boxOf(q) : w ? boxOf([w.a, w.b]) : null
    if (!b) return
    const right = size.w - inset.r - 40, left = RULER + 40, need = Math.max(Math.min(sx(bounds.r) - right, sx(bounds.l) - left), Math.min(sx(b.r) - right, sx(b.l) - left))
    if (need > 1) { shift.current += need / cam.s; setCam({ ...cam, x: cam.x + need / cam.s }) }
  }, [held, inset.r, sel, size.w])

  // Kapı veya pencere eklerken önizleme imleci izler; klavyede oklar duvar değiştirir, Enter yerleştirir.
  const aim = (e: RPE) => { const o = placing && openingAt(placing, project, world(e), 'yeni', e.altKey ? 1 : 5); setGhost(o); return o }
  // Dokunuştan sonra tarayıcı odağı alttaki eşyaya verir; o odak yeni kapının seçimini bozmasın.
  const put = (o: Opening | null) => { putAt.current = performance.now(); setGhost(null); if (o) placeOpening(o); else { cancelPlacing(); toast('Duvarlarda boş yer kalmadı. Önce bir kapı veya pencereyi sil.') } }
  useEffect(() => { setGhost(null); if (act.current?.k === 'place') act.current = null }, [placing, project.room, project.openings])
  useEffect(() => {
    if (!placing) return
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, turn = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key]
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('.place-bar') && e.key === 'Enter') return
      if (e.key === 'Escape') cancelPlacing()
      else if (e.key === 'Enter' && ghost) put(ghost)
      else if (turn) {
        const n = walls.length
        for (let k = 1, i = ghost ? ghost.wall : turn > 0 ? -1 : 0; k <= n; k++) { i = (i + turn + n) % n; const w = walls[i], o = openingAt(placing, project, [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], 'yeni'); if (o?.wall === i) { setGhost(o); break } }
      } else return
      e.preventDefault(); e.stopPropagation()
    }
    addEventListener('keydown', on, true); return () => removeEventListener('keydown', on, true)
  })

  const start = (e: RPE, a: Act) => { act.current = a; svg.current!.setPointerCapture(e.pointerId) }
  const downBg = (e: RPE) => { if (e.button > 1) return; start(e, { k: 'pan', id: e.pointerId, x: e.clientX, y: e.clientY, cam: c, moved: false }) }
  const downItem = (e: RPE, o: Item) => { if (e.button) return; e.stopPropagation(); select({ type: 'item', id: o.id }); start(e, { k: 'item', id: e.pointerId, item: o.id, x: e.clientX, y: e.clientY, ox: o.x, oz: o.z, moved: false }) }
  const capture = (e: RPE) => {
    if (placing && !e.button && !touches.current.size) { e.stopPropagation(); start(e, { k: 'place', id: e.pointerId }); aim(e) }
    if (e.pointerType !== 'touch') return
    touches.current.set(e.pointerId, [e.clientX, e.clientY])
    if (touches.current.size === 2) { const [a, b] = [...touches.current.values()]; if (act.current?.k !== 'pan') end(true); act.current = null; setGhost(null); pinch.current = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), cam: c, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; e.stopPropagation() }
  }
  const move = (e: RPE) => {
    if (e.pointerType === 'mouse') setCursor(world(e))
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, [e.clientX, e.clientY])
    if (pinch.current && touches.current.size === 2) {
      const [a, b] = [...touches.current.values()], p = pinch.current, r = svg.current!.getBoundingClientRect(), s = clamp((p.cam.s * Math.hypot(a[0] - b[0], a[1] - b[1])) / p.d, 0.12, 8)
      const m0x = p.mid[0] - r.left - size.w / 2, m0y = p.mid[1] - r.top - size.h / 2, m1x = (a[0] + b[0]) / 2 - r.left - size.w / 2, m1y = (a[1] + b[1]) / 2 - r.top - size.h / 2
      shift.current = 0; setCam({ s, x: p.cam.x + m0x / p.cam.s - m1x / s, z: p.cam.z + m0y / p.cam.s - m1y / s }); return
    }
    const a = act.current
    if (placing && (a ? a.k === 'place' && a.id === e.pointerId : e.pointerType === 'mouse')) { aim(e); return }
    if (!a || a.id !== e.pointerId || a.k === 'place') return
    if (a.k === 'rotate') {
      const o = useStore.getState().project.items.find(i => i.id === a.item); if (!o) return
      const [x, z] = world(e), deg = (Math.atan2(-(x - o.x), z - o.z) * 180) / Math.PI, step = e.shiftKey ? 1 : 15
      patchLive(o.id, (Math.round(deg / step) * step + 360) % 360); return
    }
    const dx = e.clientX - a.x, dy = e.clientY - a.y
    if (!a.moved) { if (Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 3)) return; a.moved = true; if (a.k === 'item') { const o = project.items.find(i => i.id === a.item); if (o?.locked) { toast(`${o.name} kilitli. Taşımak için kilidi aç.`); act.current = null; return } dragItemStart(a.item) } else if (a.k !== 'pan') begin() }
    if (a.k === 'pan') { shift.current = 0; setCam({ ...a.cam, x: a.cam.x - dx / a.cam.s, z: a.cam.z - dy / a.cam.s }) }
    else if (a.k === 'item') dragItem(a.item, a.ox + dx / c.s, a.oz + dy / c.s, e.altKey)
    else if (a.k === 'wall') { const w = wallsOf({ points: a.points })[a.wall], raw = (dx * w.n[0] + dy * w.n[1]) / c.s, st = e.altKey ? 1 : 5; liveWall(a.wall, moveWall(a.points, a.wall, Math.round(raw / st) * st)) }
    else {
      const [x, z] = world(e), o = useStore.getState().project.openings.find(q => q.id === a.opening); if (!o) return
      let best = { d: Infinity, wall: o.wall, u: 0 }
      for (const w of walls) { const u = (x - w.a[0]) * w.t[0] + (z - w.a[1]) * w.t[1], v = Math.abs((x - w.a[0]) * w.n[0] + (z - w.a[1]) * w.n[1]), d = Math.hypot(v, u < 0 ? -u : u > w.length ? u - w.length : 0) - (w.index === o.wall ? 14 : 0); if (w.length >= 50 && d < best.d) best = { d, wall: w.index, u } }
      const st = e.altKey ? 1 : 5; liveOpening(o.id, { wall: best.wall, offset: Math.round((best.u - (best.wall === o.wall ? a.grab : o.width / 2)) / st) * st })
    }
  }
  const up = (e: RPE) => {
    touches.current.delete(e.pointerId); if (touches.current.size < 2) pinch.current = null
    const a = act.current; if (!a || a.id !== e.pointerId) return
    act.current = null
    if (a.k === 'place') { if (e.type === 'pointercancel') setGhost(null); else put(aim(e)) } else if (a.k === 'pan') { if (!a.moved) select(null) } else if (a.k === 'item') { if (a.moved) dragItemEnd(a.item) } else end()
  }

  const step = c.s * 10 >= 5 ? 10 : c.s * 50 >= 6 ? 50 : 100, big = c.s * 50 >= 34 ? 50 : c.s * 100 >= 34 ? 100 : 500
  const showWalk = tab === 'layout'
  const walkPath = useMemo(() => {
    if (!showWalk) return ''
    const g = audit.grid; let d = ''
    for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) { if (!g.mask[j * g.nx + i]) continue; let k = i; while (k + 1 < g.nx && g.mask[j * g.nx + k + 1]) k++; d += `M${g.l + i * g.step - 5} ${g.t + j * g.step - 5}h${(k - i + 1) * g.step}v${g.step}h${-(k - i + 1) * g.step}z`; i = k }
    return d
  }, [audit, showWalk])
  const box = item && boxOf(footprint(item)), gaps = item && wallGaps(project, item), rot = item && !item.locked ? [item.x - Math.sin((item.r * Math.PI) / 180) * (item.d / 2 + 24 / c.s), item.z + Math.cos((item.r * Math.PI) / 180) * (item.d / 2 + 24 / c.s)] : null
  const dragging = !!gesture, dims: { x1: number; z1: number; x2: number; z2: number; v: number }[] = []
  if (box && gaps && item) {
    if (gaps.left) dims.push({ x1: box.l - gaps.left, z1: item.z, x2: box.l, z2: item.z, v: gaps.left })
    if (gaps.right) dims.push({ x1: box.r, z1: item.z, x2: box.r + gaps.right, z2: item.z, v: gaps.right })
    if (gaps.top) dims.push({ x1: item.x, z1: box.t - gaps.top, x2: item.x, z2: box.t, v: gaps.top })
    if (gaps.bottom) dims.push({ x1: item.x, z1: box.b, x2: item.x, z2: box.b + gaps.bottom, v: gaps.bottom })
  }
  // Kapı ve pencerede duvarın iki ucuna uzaklık.
  const op = ghost ?? (sel?.type === 'opening' ? project.openings.find(o => o.id === sel.id) : undefined), opWall = op && walls[op.wall], blocked = ghost ? blockersOf(project, ghost) : []
  if (op && opWall) for (const [s, e] of [[0, op.offset], [op.offset + op.width, opWall.length]]) {
    const at = (u: number): Pt => [opWall.a[0] + opWall.t[0] * u + opWall.n[0] * 14 / c.s, opWall.a[1] + opWall.t[1] * u + opWall.n[1] * 14 / c.s], p = at(s), q = at(e)
    if (e - s > 0.5) dims.push({ x1: Math.min(p[0], q[0]), z1: Math.min(p[1], q[1]), x2: Math.max(p[0], q[0]), z2: Math.max(p[1], q[1]), v: e - s })
  }
  const ghostZone = ghost && openingZone(ghost, walls)
  return <svg ref={svg} className={'plan' + (placing ? ' placing' : '')} role="application" aria-label="Oda planı. Eşyaları Tab ile gez, ok tuşlarıyla taşı."
    onPointerDownCapture={capture} onPointerDown={downBg} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { setCursor(null); if (!act.current) setGhost(null) }}>
    {cam && <>
      <g transform={`translate(${size.w / 2} ${size.h / 2}) scale(${c.s}) translate(${-c.x} ${-c.z})`}>
        <FloorArt project={project} />
        {prefs.grid && <g className="plan-grid">
          <clipPath id="floorclip"><path d={path(project.room.points)} /></clipPath>
          <path clipPath="url(#floorclip)" d={Array.from({ length: Math.floor((bounds.r - bounds.l) / 50) }, (_, i) => `M${bounds.l + (i + 1) * 50} ${bounds.t}V${bounds.b}`).join('') + Array.from({ length: Math.floor((bounds.b - bounds.t) / 50) }, (_, i) => `M${bounds.l} ${bounds.t + (i + 1) * 50}H${bounds.r}`).join('')} />
        </g>}
        {walkPath && <path className="walkable" d={walkPath} />}
        {project.openings.map(o => { const q = openingZone(o, walls); return q && (sel?.id === o.id || dragging || showWalk) ? <path key={o.id} className="keepclear" d={path(q)} /> : null })}
        {showWalk && audit.zones.map((z, i) => <path key={i} className="usezone" d={path(z.quad)} />)}
        {items.map(o => <g key={o.id} className={'plan-item' + (o.locked ? ' locked' : '')} tabIndex={0} role="button" aria-pressed={item?.id === o.id} aria-label={`${o.name}, ${o.w} × ${o.d} cm${bad.has(o.id) ? ', sorunlu' : ''}`} onPointerDown={e => downItem(e, o)} onFocus={() => { if (!act.current && performance.now() - putAt.current > 700) select({ type: 'item', id: o.id }) }}>
          <ItemArt o={o} stroke={bad.has(o.id) ? '#c8281e' : '#1b2430'} width={bad.has(o.id) ? 2.5 : 1.25} />
        </g>)}
        <WallArt project={project} ink="var(--wall-ink)" />
        {walls.map(w => <path key={w.index} className={'plan-wall' + (sel?.type === 'wall' && sel.id === w.index ? ' on' : '')} d={`M${w.a[0] - w.n[0] * WALL_T / 2} ${w.a[1] - w.n[1] * WALL_T / 2}L${w.b[0] - w.n[0] * WALL_T / 2} ${w.b[1] - w.n[1] * WALL_T / 2}`} strokeWidth={Math.max(WALL_T, 16 / c.s)} style={{ cursor: Math.abs(w.n[0]) > 0.5 ? 'ew-resize' : 'ns-resize' }}
          onPointerDown={e => { if (e.button) return; e.stopPropagation(); select({ type: 'wall', id: w.index }); start(e, { k: 'wall', id: e.pointerId, wall: w.index, x: e.clientX, y: e.clientY, points: project.room.points, moved: false }) }} />)}
        {project.openings.map(o => <g key={o.id} className="plan-opening" tabIndex={0} role="button" aria-label={`${o.type === 'door' ? 'Kapı' : 'Pencere'}, ${o.width} cm`} onFocus={() => { if (!act.current && performance.now() - putAt.current > 700) select({ type: 'opening', id: o.id }) }}
          onPointerDown={e => { if (e.button) return; e.stopPropagation(); select({ type: 'opening', id: o.id }); const w = walls[o.wall], [x, z] = world(e); start(e, { k: 'opening', id: e.pointerId, opening: o.id, x: e.clientX, y: e.clientY, grab: (x - w.a[0]) * w.t[0] + (z - w.a[1]) * w.t[1] - o.offset, moved: false }) }}>
          <OpeningArt o={o} project={project} ink="#1b2430" paper="#ffffff" active={sel?.id === o.id} />
          <rect className="hit" transform={`matrix(${walls[o.wall].t[0]} ${walls[o.wall].t[1]} ${walls[o.wall].n[0]} ${walls[o.wall].n[1]} ${walls[o.wall].a[0]} ${walls[o.wall].a[1]})`} x={o.offset} y={-Math.max(WALL_T, 20 / c.s)} width={o.width} height={Math.max(WALL_T, 20 / c.s) + 4} />
        </g>)}
        {ghost && <g className="ghost">{ghostZone && <path className={'keepclear' + (blocked.length ? ' bad' : '')} d={path(ghostZone)} />}<OpeningArt o={ghost} project={project} ink="#1b2430" paper="#ffffff" active /></g>}
      </g>
      {/* Ekran koordinatında çizilenler: yazılar ve tutamaçlar yakınlaştırmadan etkilenmez. */}
      {prefs.labels && items.map(o => { const b = boxOf(footprint(o)), w = (b.r - b.l) * c.s, h = (b.b - b.t) * c.s, on = item?.id === o.id; return on || (o.kind !== 'rug' && h > 20 && fitText(o.name, w - 8) === o.name) ? <text key={o.id} className={'plan-label' + (on ? ' on' : '')} x={sx(o.x)} y={sz(o.z) + 4}>{on ? fitText(o.name, 200) : o.name}</text> : null })}
      {walls.map((w, i) => { const o = outerPoints(project, WALL_T + 15 / c.s), a = o[i], b = o[(i + 1) % o.length], x = (sx(a[0]) + sx(b[0])) / 2, y = (sz(a[1]) + sz(b[1])) / 2, vert = Math.abs(w.t[1]) > 0.5; return w.length * c.s > 30 && (prefs.labels || sel?.type === 'wall') ? <text key={i} className={'plan-dim' + (sel?.type === 'wall' && sel.id === i ? ' on' : '')} transform={`translate(${x} ${y}) rotate(${vert ? -90 : 0})`} dy={4}>{Math.round(w.length * 10) / 10}</text> : null })}
      {guides.map((g, i) => g.axis === 'x' ? <line key={i} className="guide" x1={sx(g.at)} x2={sx(g.at)} y1={sz(g.from) - 14} y2={sz(g.to) + 14} /> : <line key={i} className="guide" y1={sz(g.at)} y2={sz(g.at)} x1={sx(g.from) - 14} x2={sx(g.to) + 14} />)}
      {item && <>
        <path className={'sel' + (placementError(project, item) ? ' bad' : '')} d={path(footprint(item).map(p => [sx(p[0]), sz(p[1])] as Pt))} />
        {rot && !(dragging && act.current?.k === 'item') && <g className="rot" onPointerDown={e => { e.stopPropagation(); begin(); start(e, { k: 'rotate', id: e.pointerId, item: item.id }) }} onDoubleClick={() => rotateItem(item.id, 90)}>
          <line x1={sx(item.x - Math.sin((item.r * Math.PI) / 180) * item.d / 2)} y1={sz(item.z + Math.cos((item.r * Math.PI) / 180) * item.d / 2)} x2={sx(rot[0])} y2={sz(rot[1])} />
          <circle className="hit" cx={sx(rot[0])} cy={sz(rot[1])} r={18} /><circle cx={sx(rot[0])} cy={sz(rot[1])} r={7} /><title>Döndürmek için sürükle</title>
        </g>}
      </>}
      {dims.map((d, i) => { const vert = d.x1 === d.x2, len = vert ? d.z2 - d.z1 : d.x2 - d.x1; return len * c.s > 16 ? <g key={i} className="gap"><line x1={sx(d.x1)} y1={sz(d.z1)} x2={sx(d.x2)} y2={sz(d.z2)} />{len * c.s > 34 && <text x={sx((d.x1 + d.x2) / 2)} y={sz((d.z1 + d.z2) / 2) + 4}>{Math.round(d.v)}</text>}</g> : null })}
      <Ruler axis="x" len={size.w} at={v => sx(v)} origin={bounds.l} from={c.x - size.w / 2 / c.s} to={c.x + size.w / 2 / c.s} step={step} big={big} mark={box && [box.l, box.r]} cursor={cursor?.[0]} />
      <Ruler axis="z" len={size.h} at={v => sz(v)} origin={bounds.t} from={c.z - size.h / 2 / c.s} to={c.z + size.h / 2 / c.s} step={step} big={big} mark={box && [box.t, box.b]} cursor={cursor?.[1]} />
      <g className="ruler-corner"><rect width={RULER} height={RULER} /><text x={RULER / 2} y={RULER / 2 + 4}>cm</text></g>
    </>}
  </svg>
}
function patchLive(id: string, r: number) { const { project } = useStore.getState(), o = project.items.find(i => i.id === id); if (o && o.r !== r) useStore.setState({ project: { ...project, items: project.items.map(i => (i.id === id ? { ...i, r } : i)) } }) }
export { patchItem }
function fitText(t: string, px: number) { const max = Math.floor(px / 6.1); return t.length <= max ? t : max < 4 ? '' : t.slice(0, max - 1).trimEnd() + '…' }

/** Çelik şerit metre: her 10 cm çentik, metre başları kırmızı. */
function Ruler({ axis, len, at, origin, from, to, step, big, mark, cursor }: { axis: 'x' | 'z'; len: number; at: (v: number) => number; origin: number; from: number; to: number; step: number; big: number; mark?: [number, number]; cursor?: number }) {
  const ticks = []
  for (let v = Math.floor((from - origin) / step) * step; v <= to - origin; v += step) ticks.push(v)
  const h = axis === 'x', p = (v: number) => Math.round(at(v + origin)) + 0.5
  return <g className="ruler">
    <rect width={h ? len : RULER} height={h ? RULER : len} />
    {mark && <rect className="ruler-mark" {...(h ? { x: at(mark[0]), width: Math.max(0, at(mark[1]) - at(mark[0])), height: RULER } : { y: at(mark[0]), height: Math.max(0, at(mark[1]) - at(mark[0])), width: RULER })} />}
    <path d={ticks.map(v => { const l = v % big === 0 ? 11 : v % 50 === 0 ? 8 : 5; return h ? `M${p(v)} ${RULER}v${-l}` : `M${RULER} ${p(v)}h${-l}` }).join('')} />
    {ticks.filter(v => v % big === 0).map(v => <text key={v} className={v % 100 === 0 ? 'm' : ''} {...(h ? { x: p(v), y: 12 } : { transform: `translate(12 ${p(v)}) rotate(-90)` })}>{v}</text>)}
    {cursor !== undefined && <path className="ruler-cursor" d={h ? `M${at(cursor)} 0v${RULER}` : `M0 ${at(cursor)}h${RULER}`} />}
  </g>
}
