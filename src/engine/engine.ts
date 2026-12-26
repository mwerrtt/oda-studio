import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { boxOf, clamp, convexOverlap, pointInPoly, polyContains, wallsOf } from '../core/geometry'
import { footprint, isFlat, placementError } from '../core/rules'
import { sunAt, sunDirection, type Season } from '../core/sun'
import type { Item, Opening, Project, Pt, Quad, Wall } from '../core/types'
import { buildModel, bulbMat, disposeTree, material, part, S, shadeMat } from './models'
import { floorTexture } from './textures'

export type EngineMode = '3d' | 'walk'
export interface EngineView { selected: string | null; hour: number; season: Season; dark: boolean }
export interface EngineCallbacks {
  select(id: string | null, type?: 'item' | 'opening'): void
  dragStart(id: string): void
  drag(id: string, x: number, z: number): void
  dragEnd(id: string): void
  walkLock(locked: boolean): void
  walkExit(): void
  walkMove(x: number, z: number, yaw: number): void
}
const T = 12, DEG = Math.PI / 180, EYE = 162
const smooth = THREE.MathUtils.smoothstep

export class Engine {
  private renderer: THREE.WebGLRenderer
  private composer: EffectComposer
  private renderPass: RenderPass
  private ao: GTAOPass | null = null
  private scene = new THREE.Scene()
  private persp = new THREE.PerspectiveCamera(34, 1, 0.1, 120)
  private walkCam = new THREE.PerspectiveCamera(68, 1, 0.04, 120)
  private orbit: OrbitControls
  private room = new THREE.Group()
  private walls = new THREE.Group()
  /** Yalnızca gölge düşüren tam boy duvarlar ve tavan. */
  private shell = new THREE.Group()
  private furniture = new THREE.Group()
  private marks = new THREE.Group()
  private ceiling: THREE.Mesh | null = null
  private pendant = new THREE.Group()
  private hemi = new THREE.HemisphereLight()
  private sun = new THREE.DirectionalLight()
  private lamp = new THREE.PointLight('#ffd6a3', 0, 12, 2)
  private ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }))
  private sky = document.createElement('canvas')
  private skyTex: THREE.CanvasTexture
  private envRT: THREE.WebGLRenderTarget
  private tiny = new THREE.WebGLRenderTarget(1, 1)
  private models = new Map<string, { sig: string; group: THREE.Group }>()
  private project!: Project
  private view: EngineView = { selected: null, hour: 14, season: 'spring', dark: false }
  private mode: EngineMode = '3d'
  private sig = { room: '', walls: '', light: '' }
  private dirty = true
  private shadows = true
  private raf = 0
  private last = 0
  private slow = 0
  private tween: { t0: number; ms: number; fn(k: number): void } | null = null
  private drag: { id: string; pointer: number; plane: THREE.Plane; from: THREE.Vector3; ox: number; oz: number; moved: boolean } | null = null
  private ray = new THREE.Raycaster()
  private W = 1
  private H = 1
  private inset = { l: 0, r: 0, t: 0, b: 0 }
  private walk = { x: 0, z: 0, yaw: 0, pitch: 0, keys: new Set<string>(), look: null as null | { id: number; x: number; y: number }, bob: 0, eye: EYE, v: 0 }
  private off: (() => void)[] = []
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(private host: HTMLElement, private cb: EngineCallbacks) {
    const coarse = matchMedia('(pointer: coarse)').matches
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }))
    r.setPixelRatio(Math.min(2, devicePixelRatio || 1))
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.02
    r.domElement.tabIndex = -1
    host.appendChild(r.domElement)
    const pm = new THREE.PMREMGenerator(r); this.envRT = pm.fromScene(new RoomEnvironment(), 0.04); this.scene.environment = this.envRT.texture; pm.dispose()

    this.sky.width = 8; this.sky.height = 256
    this.skyTex = new THREE.CanvasTexture(this.sky); this.skyTex.mapping = THREE.EquirectangularReflectionMapping; this.skyTex.colorSpace = THREE.SRGBColorSpace
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.018; this.sun.shadow.radius = 2.5
    this.lamp.shadow.mapSize.set(1024, 1024); this.lamp.shadow.bias = -0.002; this.lamp.shadow.normalBias = 0.02
this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -0.123
    this.scene.add(this.room, this.walls, this.shell, this.furniture, this.marks, this.pendant, this.hemi, this.sun, this.sun.target, this.lamp, this.ground)
    this.walkCam.rotation.order = 'YXZ'

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.4, 6), material('#23282c', 'metal')); cord.position.y = -0.2
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.19, 0.15, 48, 1, true), shadeMat); cap.position.y = -0.46
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.034, 16, 12), bulbMat); bulb.position.y = -0.48
    this.pendant.add(cord, cap, bulb)

    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }))
    this.renderPass = new RenderPass(this.scene, this.persp); this.composer.addPass(this.renderPass)
    if (!coarse) {
      const ao = (this.ao = new GTAOPass(this.scene, this.persp, 1, 1))
      ao.updateGtaoMaterial({ radius: 0.26, distanceExponent: 1.6, thickness: 1.2, scale: 1.15, samples: 16, distanceFallOff: 1, screenSpaceRadius: false })
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: 16 })
      ao.blendIntensity = 0.62
      const render = ao.render.bind(ao)
      ao.render = (...a: Parameters<typeof render>) => { const hidden: THREE.Object3D[] = [this.ground, this.marks]; this.walls.traverse(o => { if (o.userData.glass || o.userData.fine) hidden.push(o) }); const was = hidden.map(o => o.visible); hidden.forEach(o => (o.visible = false)); render(...a); hidden.forEach((o, i) => (o.visible = was[i])) }
      this.composer.addPass(ao)
    }
    this.composer.addPass(new OutputPass())

    this.orbit = new OrbitControls(this.persp, r.domElement)
    Object.assign(this.orbit, { enableDamping: !this.reduced, dampingFactor: 0.09, maxPolarAngle: Math.PI * 0.485, minDistance: 1.2, maxDistance: 32 })
    this.orbit.addEventListener('change', () => (this.dirty = true))
    this.bind()
  }

  /* ---------- dışa açık arayüz ---------- */
  update(project: Project, view: EngineView) {
    const first = !this.project
    this.project = project; this.view = view
    const rs = JSON.stringify([project.room, project.style.floor])
    const roomChanged = rs !== this.sig.room
    if (roomChanged) { this.sig.room = rs; this.buildRoom() }
    this.syncWalls(); this.syncItems(); this.syncMarks()
    const ls = JSON.stringify([view.hour, view.season, view.dark, project.north, project.room, project.openings.map(o => o.type), this.mode])
    if (ls !== this.sig.light) { this.sig.light = ls; this.applyLight() }
    this.dirty = true
    if (first) { this.resize(); this.fit(false); this.loop(performance.now()) }
  }
  setMode(m: EngineMode) {
    if (m === this.mode) return
    if (this.mode === 'walk') { this.walk.keys.clear(); if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock() }
    this.mode = m; this.orbit.enabled = m === '3d'; this.host.style.cursor = ''
    if (m === 'walk') this.enterWalk()
    this.renderPass.camera = this.cam; if (this.ao) this.ao.camera = this.cam
    this.sig.walls = ''; this.sig.light = ''
    if (this.project) this.update(this.project, this.view)
  }
  setInset(i: { l: number; r: number; t: number; b: number }) { this.inset = i; this.offsetView() }
  fit(animate = true) {
    if (!this.project) return
    const b = boxOf(this.project.room.points), w = (b.r - b.l) * S, d = (b.b - b.t) * S, h = Math.min(this.project.room.height, 260) * S
    const target = new THREE.Vector3(((b.l + b.r) / 2) * S, h * 0.24, ((b.t + b.b) / 2) * S), off = this.persp.position.clone().sub(this.orbit.target)
    let yaw = 38 * DEG, el = 43 * DEG
    if (animate && off.lengthSq() > 0.01) { yaw = Math.atan2(off.x, off.z); el = clamp(Math.asin(off.y / off.length()), 0.25, 1.4) }
    const aw = Math.max(200, this.W - this.inset.l - this.inset.r), ah = Math.max(180, this.H - this.inset.t - this.inset.b), tan = Math.tan((this.persp.fov / 2) * DEG)
    const dist = (0.5 * Math.hypot(w, d, h * 0.9)) / Math.min((tan * ah) / this.H, (tan * this.persp.aspect * aw) / this.W) * 1.1
    const pos = target.clone().add(new THREE.Vector3(Math.sin(yaw) * Math.cos(el), Math.sin(el), Math.cos(yaw) * Math.cos(el)).multiplyScalar(dist))
    this.fly(pos, target, animate ? 550 : 0)
  }
  turn(deg: number) { const t = this.orbit.target.clone(), o = this.persp.position.clone().sub(t), up = new THREE.Vector3(0, 1, 0); this.play(420, k => this.persp.position.copy(t).add(o.clone().applyAxisAngle(up, deg * DEG * k))) }
  zoom(f: number) { const t = this.orbit.target.clone(), o = this.persp.position.clone().sub(t); this.fly(t.clone().add(o.setLength(clamp(o.length() / f, 1.2, 32))), t, 220) }
  focus(id: string) {
    const o = this.project.items.find(i => i.id === id)
    if (!o || this.mode !== '3d') return
    const t = new THREE.Vector3(o.x * S, o.h * 0.4 * S, o.z * S), off = this.persp.position.clone().sub(this.orbit.target).setLength(clamp(Math.max(o.w, o.d, o.h) * S * 3.4, 2, 10))
    this.fly(t.clone().add(off), t, 600)
  }
  walkKey(k: string, down: boolean) { if (down) this.walk.keys.add(k); else this.walk.keys.delete(k) }
  /** Seçim işaretleri olmadan yüksek çözünürlüklü görüntü. */
  screenshot(width = 1920, height = 1200, type = 'image/png', quality?: number): string {
    const cam = this.cam.clone() as THREE.PerspectiveCamera, pr = this.renderer.getPixelRatio()
    if (this.mode === '3d') { cam.clearViewOffset(); const h = 2 * Math.tan((cam.fov / 2) * DEG), ah = (this.H - this.inset.t - this.inset.b) / this.H, aw = ((this.W - this.inset.l - this.inset.r) / this.W) * this.persp.aspect; cam.fov = (2 * Math.atan((h * Math.max(ah, aw / (width / height))) / 2)) / DEG }
    cam.aspect = width / height; cam.updateProjectionMatrix(); cam.updateMatrixWorld()
    const marks = this.marks.visible; this.marks.visible = false
    this.renderer.setPixelRatio(1); this.composer.setPixelRatio(1); this.renderer.setSize(width, height, false); this.composer.setSize(width, height)
    this.renderPass.camera = cam; if (this.ao) { this.ao.camera = cam; this.ao.enabled = true }
    this.refreshShadows(); this.composer.render()
    const url = this.renderer.domElement.toDataURL(type, quality)
    this.marks.visible = marks; this.renderPass.camera = this.cam; if (this.ao) this.ao.camera = this.cam
    this.renderer.setPixelRatio(pr); this.composer.setPixelRatio(pr); this.resize(); this.composer.render()
    return url
  }
  dispose() {
    cancelAnimationFrame(this.raf); this.off.forEach(f => f()); this.orbit.dispose()
    for (const g of [this.room, this.walls, this.shell, this.furniture, this.marks]) disposeTree(g)
    this.composer.dispose(); this.ao?.dispose(); this.envRT.dispose(); this.tiny.dispose(); this.skyTex.dispose(); this.renderer.dispose(); this.renderer.domElement.remove()
  }

  /* ---------- oda ---------- */
  private get cam() { return this.mode === 'walk' ? this.walkCam : this.persp }
  private clear(g: THREE.Group) { disposeTree(g); g.clear() }
  private shape(pts: Pt[]) { return new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x * S, -z * S))) }
  /** Odanın iç noktalarından sınır kutusu merkezine en yakın olanı. */
  private center(): Pt {
    const pts = this.project.room.points, b = boxOf(pts), cx = (b.l + b.r) / 2, cz = (b.t + b.b) / 2
    let best: Pt = [cx, cz], bd = Infinity
    if (pointInPoly(pts, cx, cz)) return best
    for (let x = b.l + 20; x < b.r; x += 20) for (let z = b.t + 20; z < b.b; z += 20) if (polyContains(pts, square(x, z, 30))) { const d = Math.hypot(x - cx, z - cz); if (d < bd) { bd = d; best = [x, z] } }
    return best
  }
  private buildRoom() {
    this.clear(this.room)
    const { room, style } = this.project, tex = floorTexture(style.floor)
    const floor = new THREE.Mesh(new THREE.ShapeGeometry(this.shape(room.points)), new THREE.MeshStandardMaterial({ map: tex.map, bumpMap: tex.bump, bumpScale: 1.2, roughness: tex.roughness }))
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.room.add(floor)
    const n = room.points.length, walls = wallsOf(room)
    const outer = room.points.map((p, i) => { const a = walls[(i - 1 + n) % n].n, b = walls[i].n; return [p[0] - (a[0] + b[0]) * T, p[1] - (a[1] + b[1]) * T] as Pt })
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(this.shape(outer), { depth: 0.118, bevelEnabled: false }), material('#c3c8ca', 'paint'))
    slab.rotation.x = -Math.PI / 2; slab.position.y = -0.12; slab.receiveShadow = true; this.room.add(slab)
    const c = new THREE.Mesh(new THREE.ShapeGeometry(this.shape(room.points)), new THREE.MeshStandardMaterial({ color: '#fbfaf8', roughness: 1, side: THREE.BackSide }))
    c.rotation.x = -Math.PI / 2; c.position.y = room.height * S; c.receiveShadow = true; this.room.add(c); this.ceiling = c
    const [x, z] = this.center(); this.pendant.position.set(x * S, room.height * S, z * S); this.lamp.position.set(x * S, (room.height - 52) * S, z * S)
    this.groundShadow(outer); this.shadows = true
  }
  private groundShadow(outer: Pt[]) {
    const b = boxOf(outer), pad = 90, w = b.r - b.l + pad * 2, d = b.b - b.t + pad * 2, c = document.createElement('canvas'), k = 512 / Math.max(w, d), g = c.getContext('2d')!
    c.width = Math.round(w * k); c.height = Math.round(d * k)
    // Şekil tuvalin dışında çizilir, yalnızca bulanık gölgesi içeri düşer.
    g.shadowColor = '#000'; g.shadowBlur = 58 * k; g.shadowOffsetX = 4000; g.beginPath(); outer.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo']((x - b.l + pad) * k - 4000, (z - b.t + pad) * k)); g.fill()
    this.ground.material.map?.dispose(); this.ground.material.map = new THREE.CanvasTexture(c); this.ground.material.needsUpdate = true
    this.ground.scale.set(w * S, d * S, 1); this.ground.position.set(((b.l + b.r) / 2) * S, -0.123, ((b.t + b.b) / 2) * S)
  }
  private wallHeights(walls: Wall[]) {
    const h = this.project.room.height
    if (this.mode === 'walk') return walls.map(() => h)
    const dx = this.persp.position.x - this.orbit.target.x, dz = this.persp.position.z - this.orbit.target.z, len = Math.hypot(dx, dz) || 1
    return walls.map(w => ((w.n[0] * dx + w.n[1] * dz) / len > 0.04 ? h : 5))
  }
  private syncWalls() {
    const { room, openings, style } = this.project, walls = wallsOf(room), hs = this.wallHeights(walls)
    const sig = JSON.stringify([hs, room, openings, style.wall, this.mode])
    if (sig === this.sig.walls) return
    this.sig.walls = sig
    this.clear(this.walls); this.clear(this.shell)
    const wall = material(style.wall, 'paint'), cap = material('#1b2430', 'paint'), mats = [wall, wall, cap, wall, wall, wall], skirt = material('#fbfaf7', 'paint')
    const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    const run = (g: THREE.Object3D, w: Wall, hw: number, m: THREE.Material | THREE.Material[], full: boolean) => {
      const ops = openings.filter(o => o.wall === w.index && (!full || o.type === 'window')), cuts = [0, w.length, ...ops.flatMap(o => [o.offset, o.offset + o.width])].sort((a, b) => a - b)
      for (let i = 0; i < cuts.length - 1; i++) {
        const u = cuts[i], v = cuts[i + 1], mid = (u + v) / 2
        if (v - u < 0.01) continue
        const holes = ops.filter(o => o.offset < mid && o.offset + o.width > mid).map(o => [Math.min(hw, o.bottom), Math.min(hw, o.bottom + o.height)]).sort((a, b) => a[0] - b[0])
        let y = 0
        for (const [lo, hi] of [...holes, [hw, hw]]) { if (lo > y) part(g, u, y, -T, v - u, lo - y, T, m, 0, full); y = Math.max(y, hi) }
        if (!full && hw > 20 && !holes.some(q => q[0] < 9)) fine(part(g, u, 0, 0, v - u, 8, 1.3, skirt, 0, false))
      }
      return ops
    }
    walls.forEach((w, i) => {
      const hw = hs[i], g = new THREE.Group(), sg = new THREE.Group()
      for (const q of [g, sg]) { q.position.set(w.a[0] * S, 0, w.a[1] * S); q.rotation.y = Math.atan2(-w.t[1], w.t[0]) }
      this.walls.add(g); this.shell.add(sg); run(sg, w, room.height + 4, ghost, true)
      for (const o of run(g, w, hw, mats, false)) {
        const og = new THREE.Group(); og.position.x = o.offset * S; g.add(og)
        if (hw >= o.bottom + o.height - 1) (o.type === 'door' ? this.door : this.window)(og, o); else this.cutOpening(og, o, hw)
        og.traverse(m => { m.userData.opening = o.id })
      }
      // Dış köşe dolgusu.
      const nx = walls[(i + 1) % walls.length], h = Math.max(hw, hs[(i + 1) % walls.length]), qx = w.b[0] - (w.n[0] + nx.n[0]) * T, qz = w.b[1] - (w.n[1] + nx.n[1]) * T
      for (const [to, hh, m] of [[this.walls, h, mats], [this.shell, room.height + 4, ghost]] as const) part(to, Math.min(w.b[0], qx), 0, Math.min(w.b[1], qz), Math.abs(qx - w.b[0]), hh, Math.abs(qz - w.b[1]), m as THREE.Material, 0, to === this.shell)
    })
    const n = walls.length, rim = room.points.map((p, i) => { const a = walls[(i - 1 + n) % n].n, b = walls[i].n; return [p[0] - (a[0] + b[0]) * T, p[1] - (a[1] + b[1]) * T] as Pt })
    const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(this.shape(rim), { depth: 0.06, bevelEnabled: false }), ghost); roof.rotation.x = -Math.PI / 2; roof.position.y = (room.height + 1) * S; roof.castShadow = true; this.shell.add(roof)
    this.shell.visible = false; this.shadows = true
  }
  private door = (g: THREE.Object3D, o: Opening) => {
    const { width: W, height: H, bottom: b, color } = o, trim = material('#fbfaf7', 'paint'), leaf = material(color, 'wood'), panel = material(color, 'wood', 1.12), knob = material('#b4b8ba', 'metal')
    part(g, 0, b, -T, 2, H, T, trim, 0, false); part(g, W - 2, b, -T, 2, H, T, trim, 0, false); part(g, 0, b + H - 2, -T, W, 2, T, trim, 0, false)
    for (const q of [[-7, b, 7, H + 7], [W, b, 7, H + 7], [-7, b + H, W + 14, 7]]) fine(part(g, q[0], q[1], 0, q[2], q[3], 1.8, trim, 0.4, false))
    part(g, 2, b + 0.6, -6, W - 4, H - 3, 4, leaf, 0.4, false)
    fine(part(g, W * 0.16, b + H * 0.52, -2, W * 0.68, H * 0.38, 0.7, panel, 0.3, false)); fine(part(g, W * 0.16, b + H * 0.09, -2, W * 0.68, H * 0.36, 0.7, panel, 0.3, false))
    const kx = o.hinge === 'start' ? W - 10 : 7; fine(part(g, kx, b + 98, -2, 3, 14, 0.8, knob, 0.3, false)); fine(part(g, o.hinge === 'start' ? kx - 9 : kx, b + 104, -0.6, 12, 1.8, 1.8, knob, 0.8, false))
  }
  private window = (g: THREE.Object3D, o: Opening) => {
    const { width: W, height: H, bottom: b } = o, f = 5, frame = material('#fbfaf7', 'paint')
    for (const [x, y, w, h] of [[0, b, W, f], [0, b + H - f, W, f], [0, b, f, H], [W - f, b, f, H]]) part(g, x, y, -T, w, h, T, frame, 0, false)
    const panes = Math.max(1, Math.round(W / 80)); for (let i = 1; i < panes; i++) part(g, (W / panes) * i - 2.5, b, -8, 5, H, 5, frame, 0, false)
    const glass = new THREE.MeshPhysicalMaterial({ color: '#e8f1f4', roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false })
    const pane = part(g, f, b + f, -6, W - 2 * f, H - 2 * f, 0.6, glass, 0, false); if (pane) { pane.userData.glass = true; pane.receiveShadow = false }
    if (b > 6) part(g, -4, b - 2.6, -1, W + 8, 2.6, 9, frame, 0.6, false)
  }
  private cutOpening(g: THREE.Object3D, o: Opening, hw: number) {
    if (o.type === 'window') { part(g, 0, hw - 0.4, -T, o.width, 1, T, material('#9fc3d3', 'paint'), 0, false); return }
    part(g, 0, 0, -T, o.width, 0.6, T, material(o.color, 'wood', 1.2), 0, false)
  }

  /* ---------- eşyalar ---------- */
  private syncItems() {
    const seen = new Set<string>()
    for (const o of this.project.items) {
      seen.add(o.id)
      const sig = [o.kind, o.w, o.d, o.h, o.color].join()
      let e = this.models.get(o.id)
      if (!e || e.sig !== sig) { if (e) { this.furniture.remove(e.group); disposeTree(e.group) } e = { sig, group: buildModel(o) }; this.models.set(o.id, e); this.furniture.add(e.group); this.sig.light = ''; this.shadows = true }
      const x = o.x * S, z = o.z * S, r = -o.r * DEG
      if (e.group.position.x !== x || e.group.position.z !== z || e.group.rotation.y !== r) { e.group.position.set(x, 0, z); e.group.rotation.y = r; this.shadows = true }
    }
    for (const [id, e] of this.models) if (!seen.has(id)) { this.furniture.remove(e.group); disposeTree(e.group); this.models.delete(id); this.shadows = true }
  }
  private syncMarks() {
    this.clear(this.marks)
    const o = this.project.items.find(i => i.id === this.view.selected)
    if (!o || this.mode === 'walk') return
    const bad = !!placementError(this.project, o), m = new THREE.MeshBasicMaterial({ color: bad ? '#c8281e' : '#ffc61a', toneMapped: false }), g = new THREE.Group(), p = 4, t = 2.2, w = o.w + p * 2, d = o.d + p * 2
    for (const [x, z, a, b] of [[-w / 2, -d / 2, w, t], [-w / 2, d / 2 - t, w, t], [-w / 2, -d / 2, t, d], [w / 2 - t, -d / 2, t, d]]) part(g, x, 0.35, z, a, 0.5, b, m, 0, false)
    g.position.set(o.x * S, 0, o.z * S); g.rotation.y = -o.r * DEG; this.marks.add(g)
  }

  /* ---------- ışık ---------- */
  private applyLight() {
    const { hour, season, dark } = this.view, p = this.project, { elevation: e, azimuth } = sunAt(hour, season), day = smooth(e, -5, 14), walk = this.mode === 'walk'
    const windows = p.openings.some(o => o.type === 'window'), dir = sunDirection(azimuth, p.north), moon = e < -1, el = (moon ? 42 : Math.max(e, 1.5)) * DEG
    const b = boxOf(p.room.points), cx = ((b.l + b.r) / 2) * S, cz = ((b.t + b.b) / 2) * S, half = (Math.hypot(b.r - b.l, b.b - b.t) * S) / 2 + 1, dist = half * 2 + 6
    this.sun.position.set(cx + dir[0] * Math.cos(el) * dist, Math.sin(el) * dist, cz + dir[1] * Math.cos(el) * dist); this.sun.target.position.set(cx, 0.6, cz)
    this.sun.color.set('#ff9a52').lerp(new THREE.Color('#fff1dd'), smooth(e, 3, 32)); this.sun.intensity = moon ? 0.22 : 4.4 * smooth(e, -1, 9)
    if (moon) this.sun.color.set('#9fb6e6')
    const cam = this.sun.shadow.camera; cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.near = 1; cam.far = dist * 2 + 4; cam.updateProjectionMatrix()
    // Pencere yoksa iç mekân yapay ışıkla aydınlanır.
    const lamps = clamp(1 - day * 1.15, 0, 1), indoor = walk && !windows ? Math.max(lamps, 0.6) : lamps
    this.hemi.color.set('#26304a').lerp(new THREE.Color('#f3f7ff'), day); this.hemi.groundColor.set('#16161a').lerp(new THREE.Color('#f6f2ec'), day); this.hemi.intensity = 0.28 + day * 1.5
    this.scene.environmentIntensity = 0.06 + day * 0.5
    this.lamp.intensity = indoor * 7; this.lamp.castShadow = indoor > 0.05; this.pendant.visible = walk
    shadeMat.emissiveIntensity = indoor * 1.5; bulbMat.emissiveIntensity = indoor * 5
    this.furniture.traverse(o => { if (o.userData.lamp) (o as THREE.PointLight).intensity = lamps * 2.6 })
    if (this.ceiling) { this.ceiling.visible = walk }
    this.ground.visible = !walk; this.ground.material.opacity = 0.34 + day * 0.1
    if (walk) { this.paintSky(e, day); this.scene.background = this.skyTex; this.scene.backgroundIntensity = 0.25 + day * 1.1 }
    else this.scene.background = flat(new THREE.Color(dark ? '#12181f' : '#d5dbde').lerp(new THREE.Color(dark ? '#0a0e13' : '#4d5a6b'), (1 - day) * 0.75), this.renderer.toneMappingExposure)
    this.useShell = walk || windows; this.shadows = true
  }
  private useShell = true
  private paintSky(e: number, day: number) {
    const g = this.sky.getContext('2d')!, k = smooth(e, 0, 22), mix = (a: string, b: string, c: string) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), day).lerp(new THREE.Color(c), k).getHexString(), gr = g.createLinearGradient(0, 0, 0, 256)
    gr.addColorStop(0, mix('#0a1024', '#48608f', '#5c93cf')); gr.addColorStop(0.47, mix('#1a2340', '#f3a56b', '#cfe3f0')); gr.addColorStop(0.505, mix('#151b2c', '#8e7a70', '#aeb9b0')); gr.addColorStop(1, mix('#0d111b', '#5a524e', '#87938a'))
    g.fillStyle = gr; g.fillRect(0, 0, 8, 256); this.skyTex.needsUpdate = true
  }
  private refreshShadows() {
    if (!this.shadows) return
    this.shadows = false
    this.shell.visible = this.useShell; this.renderer.shadowMap.needsUpdate = true
    const prev = this.renderer.getRenderTarget()
    this.renderer.setRenderTarget(this.tiny); this.renderer.render(this.scene, this.cam); this.renderer.setRenderTarget(prev); this.shell.visible = false
  }

  /* ---------- kamera ---------- */
  private play(ms: number, fn: (k: number) => void) { if (this.reduced || !ms) { fn(1); this.tween = null; this.dirty = true } else this.tween = { t0: performance.now(), ms, fn } }
  private fly(pos: THREE.Vector3, target: THREE.Vector3, ms: number) { const p0 = this.persp.position.clone(), t0 = this.orbit.target.clone(); this.play(ms, k => { this.persp.position.lerpVectors(p0, pos, k); this.orbit.target.lerpVectors(t0, target, k) }) }
  private offsetView() {
    const sx = (this.inset.l - this.inset.r) / 2, sy = (this.inset.t - this.inset.b) / 2
    this.persp.aspect = this.W / this.H; this.persp.setViewOffset(this.W, this.H, -sx, -sy, this.W, this.H); this.persp.updateProjectionMatrix()
    this.walkCam.aspect = this.W / this.H; this.walkCam.fov = this.W < this.H ? 82 : 68; this.walkCam.updateProjectionMatrix(); this.dirty = true
  }
  private resize = () => {
    this.W = this.host.clientWidth || 1; this.H = this.host.clientHeight || 1
    this.renderer.setSize(this.W, this.H); this.composer.setSize(this.W, this.H); this.offsetView()
  }

  /* ---------- fare ve dokunma ---------- */
  private hit(e: PointerEvent | MouseEvent) {
    const b = this.renderer.domElement.getBoundingClientRect(), ndc = new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1)
    this.ray.setFromCamera(ndc, this.cam)
    const h = this.ray.intersectObjects([this.furniture, this.walls], true)[0]
    return h ? { point: h.point, item: h.object.userData.item as string | undefined, opening: h.object.userData.opening as string | undefined } : null
  }
  private on<K extends keyof HTMLElementEventMap>(el: EventTarget, type: K | string, fn: (e: never) => void, opt?: AddEventListenerOptions | boolean) { el.addEventListener(type, fn as EventListener, opt); this.off.push(() => el.removeEventListener(type, fn as EventListener, opt)) }
  private bind() {
    const el = this.host, dom = this.renderer.domElement
    const ro = new ResizeObserver(this.resize); ro.observe(el); this.off.push(() => ro.disconnect())
    let down: { x: number; y: number; empty: boolean } | null = null
    this.on(el, 'pointerdown', (e: PointerEvent) => {
      if (this.mode === 'walk') { this.lookStart(e); return }
      if (e.button !== 0) return
      const h = this.hit(e); down = { x: e.clientX, y: e.clientY, empty: !h?.item && !h?.opening }
      if (h?.opening) { this.cb.select(h.opening, 'opening'); return }
      const o = h?.item && this.project.items.find(i => i.id === h.item)
      if (!h || !o) return
      this.cb.select(o.id, 'item')
      if (o.locked) return
      e.stopPropagation(); dom.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'
      this.drag = { id: o.id, pointer: e.pointerId, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -h.point.y), from: h.point.clone(), ox: o.x, oz: o.z, moved: false }
    }, true)
    let hover = 0
    this.on(el, 'pointermove', (e: PointerEvent) => {
      if (this.mode === 'walk') { this.lookMove(e); return }
      const d = this.drag
      if (d && d.pointer === e.pointerId) {
        if (!d.moved && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return
        if (!d.moved) { d.moved = true; this.cb.dragStart(d.id) }
        const b = dom.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.persp)
        const q = this.ray.ray.intersectPlane(d.plane, new THREE.Vector3()); if (q) this.cb.drag(d.id, d.ox + (q.x - d.from.x) / S, d.oz + (q.z - d.from.z) / S)
        return
      }
      if (e.buttons || hover || e.pointerType !== 'mouse') return
      hover = requestAnimationFrame(() => { hover = 0; if (this.mode === '3d' && !this.drag) { const h = this.hit(e); el.style.cursor = h?.item ? 'grab' : h?.opening ? 'pointer' : '' } })
    })
    const up = (e: PointerEvent) => {
      if (this.walk.look?.id === e.pointerId) this.walk.look = null
      const d = this.drag
      if (d && d.pointer === e.pointerId) { this.drag = null; el.style.cursor = ''; if (d.moved) this.cb.dragEnd(d.id) }
      else if (this.mode === '3d' && down?.empty && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) this.cb.select(null)
      down = null
    }
    this.on(el, 'pointerup', up); this.on(el, 'pointercancel', up)
    this.on(el, 'dblclick', (e: MouseEvent) => { const h = this.mode === '3d' && this.hit(e); if (h && h.item) this.focus(h.item) })
    this.on(el, 'contextmenu', (e: Event) => e.preventDefault())
    this.on(dom, 'webglcontextlost', (e: Event) => e.preventDefault()); this.on(dom, 'webglcontextrestored', () => { this.shadows = this.dirty = true })
    // Gezinti
    const map: Record<string, string> = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run' }
    this.on(window, 'keydown', (e: KeyboardEvent) => { if (this.mode !== 'walk' || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return; if (e.code === 'Escape') { this.cb.walkExit(); return } if (map[e.code]) { this.walk.keys.add(map[e.code]); e.preventDefault() } })
    this.on(window, 'keyup', (e: KeyboardEvent) => { if (map[e.code]) this.walk.keys.delete(map[e.code]) })
    this.on(window, 'blur', () => this.walk.keys.clear())
    this.on(document, 'pointerlockchange', () => this.cb.walkLock(document.pointerLockElement === dom))
    this.on(document, 'mousemove', (e: MouseEvent) => { if (this.mode === 'walk' && document.pointerLockElement === dom) this.look(e.movementX, e.movementY, 0.0021) })
  }
  private look(dx: number, dy: number, k: number) { this.walk.yaw -= dx * k; this.walk.pitch = clamp(this.walk.pitch - dy * k, -1.35, 1.35) }
  private lookStart(e: PointerEvent) {
    const dom = this.renderer.domElement
    if (e.pointerType === 'mouse' && document.pointerLockElement !== dom) { try { void Promise.resolve(dom.requestPointerLock() as unknown).catch(() => {}) } catch { /* sürükleyerek bakış çalışır */ } }
    this.walk.look = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  private lookMove(e: PointerEvent) { const l = this.walk.look; if (!l || l.id !== e.pointerId || document.pointerLockElement) return; this.look(e.clientX - l.x, e.clientY - l.y, 0.0045); l.x = e.clientX; l.y = e.clientY }

  /* ---------- gezinti ---------- */
  private canStand(x: number, z: number, R = 18): boolean {
    const q = square(x, z, R)
    return polyContains(this.project.room.points, q) && !this.project.items.some(o => !isFlat(o) && convexOverlap(q, footprint(o)))
  }
  private enterWalk() {
    const p = this.project, walls = wallsOf(p.room), [cx, cz] = this.center(), w = this.walk
    let best: { x: number; z: number; yaw: number } | null = null
    for (const o of p.openings) if (o.type === 'door' && !best) { const wl = walls[o.wall], u = o.offset + o.width / 2; for (const v of [35, 55, 80]) { const x = wl.a[0] + wl.t[0] * u + wl.n[0] * v, z = wl.a[1] + wl.t[1] * u + wl.n[1] * v; if (!best && this.canStand(x, z)) best = { x, z, yaw: Math.atan2(x - cx, z - cz) } } }
    if (!best) { const b = boxOf(p.room.points); let far = -1; for (let x = b.l + 30; x < b.r; x += 15) for (let z = b.t + 30; z < b.b; z += 15) { const d = Math.hypot(x - cx, z - cz); if (d > far && this.canStand(x, z, 25)) { far = d; best = { x, z, yaw: Math.atan2(x - cx, z - cz) } } } }
    Object.assign(w, best ?? { x: cx, z: cz, yaw: 0 }, { pitch: -0.1, bob: 0, v: 0, eye: Math.min(EYE, p.room.height - 15) }); w.keys.clear()
  }
  private stepWalk(dt: number) {
    const w = this.walk, k = w.keys; let f = Number(k.has('f')) - Number(k.has('b')), s = Number(k.has('r')) - Number(k.has('l')); const moving = f !== 0 || s !== 0
    w.v += ((moving ? (k.has('run') ? 300 : 150) : 0) - w.v) * Math.min(1, dt * 12)
    if (moving) {
      const l = Math.hypot(f, s); f /= l; s /= l
      const sn = Math.sin(w.yaw), cs = Math.cos(w.yaw), dx = (-sn * f + cs * s) * w.v * dt, dz = (-cs * f - sn * s) * w.v * dt, stuck = !this.canStand(w.x, w.z)
      if (stuck || this.canStand(w.x + dx, w.z)) w.x += dx
      if (stuck || this.canStand(w.x, w.z + dz)) w.z += dz
      w.bob += dt * (k.has('run') ? 13 : 8.5)
    }
    this.walkCam.position.set(w.x * S, (w.eye + (this.reduced ? 0 : Math.sin(w.bob) * 1.3 * Math.min(1, w.v / 150))) * S, w.z * S); this.walkCam.rotation.set(w.pitch, w.yaw, 0)
    this.cb.walkMove(w.x, w.z, w.yaw)
  }

  /* ---------- döngü: yalnızca değişiklik varken çizer ---------- */
  private loop = (t: number) => {
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.min(0.05, (t - this.last) / 1000), raw = t - this.last; this.last = t
    if (this.tween) { const tw = this.tween, k = clamp((t - tw.t0) / tw.ms, 0, 1); tw.fn(1 - (1 - k) ** 3); if (k >= 1) this.tween = null; this.dirty = true }
    if (this.mode === 'walk') { this.stepWalk(dt); this.dirty = true; this.adapt(raw) } else { this.orbit.update(); if (this.dirty) this.syncWalls() }
    if (!this.dirty || this.W < 2) return
    this.dirty = false; this.refreshShadows(); this.composer.render()
  }
  /** Yavaş cihazda önce ortam gölgelemesi, sonra çözünürlük düşürülür. */
  private adapt(ms: number) {
    if (document.hidden || ms > 250) return
    this.slow = clamp(this.slow + (ms > 27 ? 1 : -1), 0, 60)
    if (this.slow < 50) return
    this.slow = 0
    if (this.ao?.enabled) this.ao.enabled = false
    else if (this.renderer.getPixelRatio() > 1) { this.renderer.setPixelRatio(1); this.composer.setPixelRatio(1); this.resize() }
  }
}
/** Ton eşlemesi (Neutral) koyu renkleri kaydırır; zemin sayfa rengiyle birebir kalsın diye tersi uygulanır. */
function flat(c: THREE.Color, exposure: number) { const y = Math.min(c.r, c.g, c.b), off = y < 0.04 ? Math.sqrt(y / 6.25) - y : 0.04; return c.setRGB((c.r + off) / exposure, (c.g + off) / exposure, (c.b + off) / exposure, THREE.LinearSRGBColorSpace) }
const fine = (m: THREE.Object3D | null) => { if (m) m.userData.fine = true }
const square = (x: number, z: number, h: number): Quad => [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]]
export type { Item }
