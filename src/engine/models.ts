import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Item } from '../core/types'
import { cloth, rng, woodGrain } from './textures'

export const S = 0.01
type Finish = 'fabric' | 'wood' | 'paint' | 'metal' | 'gloss' | 'leaf'
const cache = new Map<string, THREE.MeshStandardMaterial>()

export function material(color: string, finish: Finish, shade = 1): THREE.MeshStandardMaterial {
  const key = `${finish}${color}${shade}`
  const hit = cache.get(key)
  if (hit) return hit
  const c = new THREE.Color(color)
  if (shade !== 1) c.setRGB(Math.min(1, c.r * shade), Math.min(1, c.g * shade), Math.min(1, c.b * shade))
  const m = new THREE.MeshStandardMaterial({ color: c })
  if (finish === 'fabric') { m.roughness = 0.96; m.bumpMap = cloth(); m.bumpScale = 0.6 }
  else if (finish === 'wood') { m.roughness = 0.55; m.map = woodGrain() }
  else if (finish === 'metal') { m.roughness = 0.35; m.metalness = 0.85 }
  else if (finish === 'gloss') m.roughness = 0.14
  else if (finish === 'leaf') { m.roughness = 0.7; m.side = THREE.DoubleSide }
  else m.roughness = 0.78
  cache.set(key, m)
  return m
}
export const shadeMat = new THREE.MeshStandardMaterial({ color: '#f1e8d8', emissive: '#ffc980', emissiveIntensity: 0, roughness: 0.9, side: THREE.DoubleSide })
export const bulbMat = new THREE.MeshStandardMaterial({ color: '#fff6e8', emissive: '#ffdca6', emissiveIntensity: 0 })
const black = () => material('#23282c', 'metal'), steel = () => material('#b4b8ba', 'metal'), brass = () => material('#b0935c', 'metal')

/** Doku ölçeği parçadan bağımsız kalsın diye UV'ler metre cinsine çevrilir; damar uzun kenarı izler. */
function meterUV(geo: THREE.BufferGeometry, w: number, h: number, d: number) {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute, faces: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], per = uv.count / 6
  for (let f = 0; f < 6; f++) {
    const [a, b] = faces[f], turn = b > a, off = f * 0.37
    for (let i = f * per; i < (f + 1) * per; i++) { const u = uv.getX(i) * a * S, v = uv.getY(i) * b * S; if (turn) uv.setXY(i, v + off, u); else uv.setXY(i, u + off, v) }
  }
}
/** Sol-alt-arka köşesi (x,y,z) olan kutu; ölçüler cm. */
export function part(g: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material | THREE.Material[], round = 0, shadow = true) {
  if (!(w > 0 && h > 0 && d > 0)) return null
  const r = Math.min(round, w / 2, h / 2, d / 2) * 0.96
  const geo = r > 0.25 ? new RoundedBoxGeometry(w * S, h * S, d * S, r > 2 ? 4 : 2, r * S) : new THREE.BoxGeometry(w * S, h * S, d * S)
  meterUV(geo, w, h, d)
  const mesh = new THREE.Mesh(geo, m)
  mesh.position.set((x + w / 2) * S, (y + h / 2) * S, (z + d / 2) * S)
  mesh.castShadow = shadow; mesh.receiveShadow = true
  g.add(mesh)
  return mesh
}
function cyl(g: THREE.Object3D, x: number, y: number, z: number, rt: number, rb: number, h: number, m: THREE.Material, seg = 28) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt * S, rb * S, h * S, seg), m)
  mesh.position.set(x * S, (y + h / 2) * S, z * S); mesh.castShadow = mesh.receiveShadow = true
  g.add(mesh)
  return mesh
}
/** İki nokta arasında çubuk (eğik ayaklar için). */
function rod(g: THREE.Object3D, a: [number, number, number], b: [number, number, number], ra: number, rb: number, m: THREE.Material) {
  const p = new THREE.Vector3(...a).multiplyScalar(S), q = new THREE.Vector3(...b).multiplyScalar(S), len = p.distanceTo(q)
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rb * S, ra * S, len, 14), m)
  mesh.position.copy(p).add(q).multiplyScalar(0.5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize()); mesh.castShadow = mesh.receiveShadow = true
  g.add(mesh)
}
function lampHead(g: THREE.Object3D, y: number, z: number, r: number, h: number) {
  const s = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78 * S, r * S, h * S, 40, 1, true), shadeMat); s.position.set(0, (y + h / 2) * S, z * S); g.add(s)
  const b = new THREE.Mesh(new THREE.SphereGeometry(2.6 * S, 16, 12), bulbMat); b.position.set(0, (y + h * 0.4) * S, z * S); g.add(b)
  const l = new THREE.PointLight('#ffc78a', 0, 4, 2); l.position.copy(b.position); l.userData.lamp = true; g.add(l)
}
function bedding(g: THREE.Object3D, o: Item, pillows: number) {
  const { w, d, h, color } = o, x = -w / 2, z = -d / 2, hb = Math.min(9, d * 0.05), base = Math.min(30, h * 0.32), mat = 22, top = base + mat
  for (const lx of [x + 6, x + w - 11]) for (const lz of [z + hb + 6, z + d - 12]) part(g, lx, 0, lz, 5, 8, 5, material('#4a3a2e', 'wood'))
  part(g, x + 1, 8, z + hb, w - 2, base - 8, d - hb - 1, material(color, 'fabric', 0.8), 2)
  part(g, x + 2, base, z + hb, w - 4, mat, d - hb - 3, material('#f3f1ec', 'fabric'), 6)
  // Başlık: dikişli iki panel.
  for (let i = 0; i < 2; i++) part(g, x + (i * w) / 2 + 0.4, 6, z, w / 2 - 0.8, h - 6, hb, material(color, 'fabric'), 3)
  part(g, x - 1.5, base + 5, z + d * 0.36, w + 3, mat - 1, d * 0.64 - 1, material('#e9e6df', 'fabric'), 6)
  part(g, x - 2, base + 6, z + d * 0.33, w + 4, mat - 0.5, 20, material('#f7f5f0', 'fabric'), 6)
  part(g, x - 2.5, base + 4, z + d * 0.7, w + 5, mat + 1.5, d * 0.2, material(color, 'fabric', 1.12), 5)
  const pw = Math.min(66, (w - 14) / pillows)
  for (let i = 0; i < pillows; i++) {
    const m = part(g, x + (w / pillows) * (i + 0.5) - pw / 2, top - 2, z + hb + 3, pw, 15, 40, material('#fbfaf7', 'fabric'), 7.4)
    if (m) m.rotation.x = 0.16
  }
}

/** Eşya modeli; ön yüz yerel +z yönündedir. */
export function buildModel(o: Item): THREE.Group {
  const g = new THREE.Group(), { w, d, h, color } = o, x = -w / 2, z = -d / 2
  const F = material(color, 'fabric'), Fl = material(color, 'fabric', 1.1), Fd = material(color, 'fabric', 0.72)
  const W = material(color, 'wood'), Wl = material(color, 'wood', 1.08), Wd = material(color, 'wood', 0.8)
  const legs = (inset: number, size: number, hh: number, m: THREE.Material) => { for (const lx of [x + inset, x + w - inset - size]) for (const lz of [z + inset, z + d - inset - size]) part(g, lx, 0, lz, size, hh, size, m, 0.4) }
  switch (o.kind) {
    case 'bed': bedding(g, o, 2); break
    case 'single': bedding(g, o, 1); break
    case 'nightstand': {
      const leg = Math.min(12, h * 0.25), n = h > 38 ? 2 : 1, dh = (h - leg - 2) / n
      legs(3, 3, leg, black()); part(g, x, leg, z, w, h - leg, d - 1.6, W, 0.8)
      for (let i = 0; i < n; i++) { part(g, x + 1, leg + 1 + i * dh, z + d - 2, w - 2, dh - 1, 1.8, Wl, 0.4); part(g, -5, leg + dh * (i + 0.8), z + d - 0.4, 10, 1, 1.6, brass(), 0.4) }
      if (w >= 30 && d >= 28) { cyl(g, 0, h, -d * 0.08, 6, 6.5, 2, brass()); cyl(g, 0, h + 2, -d * 0.08, 0.7, 0.7, 16, brass(), 10); lampHead(g, h + 16, -d * 0.08, Math.min(12, w * 0.28), 16) }
      break
    }
    case 'closet': {
      const n = Math.max(2, Math.round(w / 55)), dw = w / n
      part(g, x, 0, z, w, h, d - 2.2, Wd, 0.5); part(g, x + 1, 0, z + d - 5, w - 2, 7, 2, black())
      for (let i = 0; i < n; i++) { part(g, x + i * dw + 0.25, 7.5, z + d - 2, dw - 0.5, h - 8, 2, material(color, 'paint'), 0.4); part(g, i % 2 ? x + i * dw + 3 : x + (i + 1) * dw - 4.4, h * 0.42, z + d, 1.4, Math.min(34, h * 0.18), 2.4, black(), 0.6) }
      break
    }
    case 'dresser': {
      const leg = Math.min(14, h * 0.16), rows = Math.max(2, Math.round((h - leg) / 24)), cols = w > 100 ? 2 : 1, dh = (h - leg - 3) / rows, cw = (w - 2) / cols
      legs(3, 3.4, leg, black()); part(g, x, leg, z, w, h - leg, d - 1.6, W, 0.8)
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { part(g, x + 1 + c * cw + 0.3, leg + 1 + r * dh, z + d - 2, cw - 0.6, dh - 0.8, 1.8, Wl, 0.4); part(g, x + 1 + (c + 0.5) * cw - 7, leg + 1 + (r + 0.78) * dh, z + d - 0.4, 14, 1, 1.6, brass(), 0.4) }
      cyl(g, x + w * 0.22, h, 0, 3, 5.5, 20, material('#e7e2d8', 'gloss')); part(g, x + w * 0.5, h, z + d * 0.3, 24, 3, 17, material('#54708c', 'paint'), 0.3); part(g, x + w * 0.5 + 1.5, h + 3, z + d * 0.3 + 1, 21, 2.4, 15, material('#c98b5e', 'paint'), 0.3)
      break
    }
    case 'desk': {
      const t = 3; legs(3, 3.4, h - t, black()); part(g, x, h - t, z, w, t, d, W, 0.8); part(g, x + 5, h - t - 6, z + 4, w - 10, 6, 2, black())
      if (w >= 100 && d >= 50) { const uw = 38; part(g, x + w - uw - 8, h - t - 13, z + 8, uw, 12.5, d - 12, Wd, 0.5); part(g, x + w - uw - 7.5, h - t - 12.5, z + d - 4.2, uw - 1, 11.5, 1.4, Wl, 0.4) }
      if (w >= 80 && d >= 45) {
        const mw = Math.min(56, w * 0.5); part(g, -10, h, z + 9, 20, 1, 14, black(), 0.4); part(g, -1.5, h, z + 13, 3, 14, 2, black()); part(g, -mw / 2, h + 11, z + 15, mw, mw * 0.58, 2, material('#15181b', 'gloss'), 0.6)
        part(g, -17, h, z + d - 24, 34, 1.4, 12, material('#d9dbdc', 'paint'), 0.6); part(g, 21, h, z + d - 22, 6, 2.4, 9.5, material('#d9dbdc', 'paint'), 1.1); cyl(g, x + 13, h, z + 18, 4, 3.4, 9.5, material('#c98b5e', 'gloss'))
      }
      break
    }
    case 'office': {
      const seat = h * 0.44; cyl(g, 0, 8, 0, 2.4, 2.4, seat - 10, steel(), 16)
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3, R = Math.min(w, d) * 0.46; rod(g, [0, 9, 0], [Math.cos(a) * R, 6, Math.sin(a) * R], 2.2, 1.4, black()); const c = new THREE.Mesh(new THREE.SphereGeometry(2.8 * S, 12, 10), black()); c.position.set(Math.cos(a) * R * S, 2.8 * S, Math.sin(a) * R * S); c.castShadow = true; g.add(c) }
      part(g, x + 5, seat - 4, z + 8, w - 10, 8, d - 13, F, 3.8); const b = part(g, x + 7, seat + 9, z + 3, w - 14, h - seat - 9, 6, F, 3); if (b) b.rotation.x = -0.1
      part(g, -2, seat - 3, z + 3, 4, 20, 2, black())
      for (const s of [x + 1, x + w - 5]) { part(g, s + 1, seat, -2, 2, 16, 3, black()); part(g, s, seat + 16, -10, 4, 2.4, 22, black(), 1) }
      break
    }
    case 'bookshelf': {
      const t = 2, n = Math.max(2, Math.round(h / 36)), sh = (h - t) / n, R = rng(o.id), pal = ['#54708c', '#c98b5e', '#5f8557', '#d8cfbd', '#b4524a', '#3f4a55', '#e6dcc8', '#8d9aa3']
      part(g, x, 0, z, t, h, d, W); part(g, x + w - t, 0, z, t, h, d, W); part(g, x + t, 0, z, w - 2 * t, h, 1, Wd)
      for (let i = 0; i <= n; i++) part(g, x + t, Math.min(i * sh, h - t), z + 1, w - 2 * t, t, d - 1, W)
      for (let i = 0; i < n; i++) {
        const y = i * sh + t, room = sh - t - 3, end = x + w - t - 2
        if (room < 8) continue
        let bx = x + t + 1.5
        const stop = R() < 0.4 ? bx + (end - bx) * (0.45 + R() * 0.25) : end
        while (bx < stop - 3) { const bw = 2.2 + R() * 3; if (bx + bw > stop) break; part(g, bx, y, z + 2, bw, room * (0.62 + R() * 0.32), Math.min(d - 5, 15 + R() * 5), material(pal[Math.floor(R() * pal.length)], 'paint'), 0.2); bx += bw + 0.15 }
        if (stop < end - 12) { if (R() < 0.5) cyl(g, (stop + end) / 2, y, 2, 3.4, 5, Math.min(16, room * 0.6), material('#e7e2d8', 'gloss')); else for (let k = 0; k < 3; k++) part(g, stop + 2, y + k * 3, z + 5, Math.min(20, end - stop - 4), 2.8, 15, material(pal[(k * 3 + i) % pal.length], 'paint'), 0.2) }
      }
      break
    }
    case 'sofa': case 'armchair': {
      const arm = Math.min(18, w * 0.17), leg = 9, seat = h * 0.5, back = Math.min(20, d * 0.24), n = Math.max(1, Math.round((w - 2 * arm) / 78)), cw = (w - 2 * arm) / n
      for (const lx of [x + 9, x + w - 9]) for (const lz of [z + 9, z + d - 9]) rod(g, [lx + Math.sign(lx) * 2, 0, lz + Math.sign(lz) * 2], [lx, leg, lz], 1.2, 2, material('#6d4c35', 'wood'))
      part(g, x + 1, leg, z + 1, w - 2, seat - leg - 13, d - 3, Fd, 3); part(g, x, leg, z, w, h - leg - 5, back, F, 6)
      for (const ax of [x, x + w - arm]) part(g, ax, leg, z + 0.5, arm, h * 0.68 - leg, d - 1, F, 6)
      for (let i = 0; i < n; i++) {
        part(g, x + arm + i * cw + 0.4, seat - 14, z + back - 2, cw - 0.8, 17, d - back, Fl, 5)
        const b = part(g, x + arm + i * cw + 1, seat + 2, z + back - 3, cw - 2, h - seat - 1, 17, Fl, 7); if (b) b.rotation.x = -0.14
      }
      if (o.kind === 'sofa') { const p = part(g, x + arm + 3, seat + 3, z + back + 11, 42, 40, 13, material('#c98b5e', 'fabric'), 6.4); if (p) { p.rotation.x = -0.32; p.rotation.y = 0.18 } }
      break
    }
    case 'table': {
      part(g, x, h - 3, z, w, 3, d, W, 1.4)
      for (const lx of [x + 8, x + w - 8]) for (const lz of [z + 8, z + d - 8]) rod(g, [lx + Math.sign(lx) * 4, 0, lz + Math.sign(lz) * 4], [lx, h - 3, lz], 1.3, 2.2, Wd)
      if (w >= 50 && d >= 35) { part(g, x + w * 0.16, h, z + d * 0.28, 27, 2.6, 19, material('#54708c', 'paint'), 0.3); part(g, x + w * 0.16 + 2, h + 2.6, z + d * 0.28 + 1, 23, 2, 16, material('#e6dcc8', 'paint'), 0.3); cyl(g, w * 0.24, h, 0, 9, 6, 6, material('#e7e2d8', 'gloss')) }
      break
    }
    case 'tvunit': {
      const leg = Math.min(12, h * 0.24), n = Math.max(2, Math.round(w / 55)), pw = (w - 2) / n
      legs(5, 3, leg, black()); part(g, x, leg, z, w, h - leg, d - 1.4, W, 0.6)
      for (let i = 0; i < n; i++) part(g, x + 1 + i * pw + 0.3, leg + 1, z + d - 1.8, pw - 0.6, h - leg - 2, 1.6, Wl, 0.4)
      if (w >= 80) { const tw = Math.min(w * 0.84, 145), th = tw * 0.565; for (const s of [-1, 1]) part(g, s * tw * 0.3 - 1, h, -8, 2, 6, 16, black()); part(g, -tw / 2, h + 5, -2, tw, th, 2.4, material('#0f1214', 'gloss'), 0.6) }
      break
    }
    case 'dining': {
      part(g, x, h - 3.4, z, w, 3.4, d, W, 1.4)
      for (const lx of [x + 9, x + w - 9]) for (const lz of [z + 9, z + d - 9]) rod(g, [lx + Math.sign(lx) * 4, 0, lz + Math.sign(lz) * 4], [lx, h - 3.4, lz], 1.6, 3, Wd)
      cyl(g, 0, h, 0, 14, 9, 7, material('#e7e2d8', 'gloss')); for (const [a, b, c] of [[-4, 2, '#c98b5e'], [4, -2, '#b4524a'], [1, 5, '#a4ad5c']] as const) { const f = new THREE.Mesh(new THREE.SphereGeometry(4 * S, 18, 14), material(c, 'paint')); f.position.set(a * S, (h + 8) * S, b * S); f.castShadow = true; g.add(f) }
      break
    }
    case 'chair': {
      const seat = h * 0.53, wood = material('#a9794f', 'wood')
      for (const s of [-1, 1]) { rod(g, [s * (w / 2 - 2), 0, z + d - 3], [s * (w / 2 - 6), seat, z + d - 7], 1.1, 1.7, wood); rod(g, [s * (w / 2 - 2), 0, z + 2], [s * (w / 2 - 5), seat, z + 7], 1.1, 1.7, wood); rod(g, [s * (w / 2 - 5), seat, z + 7], [s * (w / 2 - 5), h - 4, z + 2.5], 1.7, 1.2, wood) }
      part(g, x + 1, seat - 2, z + 5, w - 2, 5, d - 7, F, 2.4); const b = part(g, x + 2, h - 22, z + 1, w - 4, 20, 3.4, F, 1.6); if (b) b.rotation.x = -0.09
      break
    }
    case 'rug': {
      const hh = Math.max(0.8, Math.min(h, 2)); part(g, x, 0.15, z, w, hh, d, material(color, 'fabric', 0.82), 0.4, false)
      part(g, x + 7, hh * 0.3, z + 7, w - 14, hh * 0.9, d - 14, F, 0.3, false)
      for (const lz of [z + 12, z + d - 14]) part(g, x + 12, hh * 0.35, lz, w - 24, hh * 0.92, 2, Fl, 0, false)
      break
    }
    case 'floorlamp': {
      const r = Math.min(w, d) / 2; cyl(g, 0, 0, 0, r * 0.75, r * 0.78, 2, black()); cyl(g, 0, 2, 0, 1, 1, h - 26, black(), 12); lampHead(g, h - 27, 0, r, 27)
      break
    }
    case 'plant': {
      const R = rng(o.id), pr = Math.min(w, d) * 0.3, ph = Math.min(36, h * 0.28), leafs = 13
      cyl(g, 0, 0, 0, pr, pr * 0.8, ph, material('#e7e2d8', 'paint')); cyl(g, 0, ph - 3, 0, pr * 0.9, pr * 0.9, 1.4, material('#4a3a2e', 'paint'))
      for (let i = 0; i < leafs; i++) {
        const a = i * 2.4 + R() * 0.5, t = (i + 1) / leafs, len = Math.min(w, d) * (0.36 + 0.24 * (1 - t)) + 6, y = ph + (h - ph) * (0.2 + 0.62 * t), out = (Math.min(w, d) / 2) * (0.62 - 0.3 * t)
        const tip: [number, number, number] = [Math.cos(a) * out, y, Math.sin(a) * out]
        rod(g, [0, ph - 2, 0], tip, 0.7, 0.4, material('#4f6b45', 'leaf'))
        const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(len * 0.42 * S, len * 0.25 * S, len * 0.3 * S, len * 0.8 * S, 0, len * S); s.bezierCurveTo(-len * 0.3 * S, len * 0.8 * S, -len * 0.42 * S, len * 0.25 * S, 0, 0)
        const geo = new THREE.ShapeGeometry(s, 8), pos = geo.getAttribute('position') as THREE.BufferAttribute
        for (let k = 0; k < pos.count; k++) { const u = pos.getY(k) / (len * S); pos.setZ(k, -u * u * len * 0.32 * S + Math.abs(pos.getX(k)) * 0.35) }
        geo.computeVertexNormals()
        const leaf = new THREE.Mesh(geo, material(color, 'leaf', 0.8 + R() * 0.45)); leaf.position.set(tip[0] * S, tip[1] * S, tip[2] * S); leaf.rotation.set(0.85 - t * 0.55, Math.PI / 2 - a, 0, 'YXZ'); leaf.castShadow = leaf.receiveShadow = true; g.add(leaf)
      }
      break
    }
    case 'mirror': {
      const m = new THREE.Group(); part(m, x, 0, -2, w, h, 3, W, 0.8); part(m, x + 3, 3, 0.6, w - 6, h - 6, 0.8, material('#dfe6e8', 'metal', 1), 0); m.position.z = (z + d - 4) * S; m.rotation.x = -Math.min(0.08, (d - 4) / h); g.add(m)
      const glass = m.children[1] as THREE.Mesh | undefined
      if (glass) glass.material = new THREE.MeshStandardMaterial({ color: '#eef2f3', metalness: 1, roughness: 0.04 })
      break
    }
    default: part(g, x, 0, z, w, h, d, material(color, 'paint'), Math.min(2, w / 10, h / 10, d / 10)); part(g, x - 0.1, h * 0.86, z - 0.1, w + 0.2, 0.6, d + 0.2, material(color, 'paint', 0.7))
  }
  g.traverse(m => { m.userData.item = o.id })
  return g
}
export function disposeTree(root: THREE.Object3D) { root.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose() }) }
