import * as THREE from 'three'
import type { FloorKind } from '../core/types'

function rng(seed: string) {
  let s = 7
  for (const ch of seed) s = (Math.imul(s, 31) + ch.charCodeAt(0)) | 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296 }
}
export { rng }

const N = 1024
function canvas(size = N): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = c.height = size
  return [c, c.getContext('2d')!]
}
function texture(c: HTMLCanvasElement, meters: number, srgb = true) {
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1 / meters, 1 / meters)
  t.anisotropy = 8
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** Kenarları birleşen damar çizgileri; sin fazı tam periyotludur. */
function grain(g: CanvasRenderingContext2D, R: () => number, x: number, y: number, w: number, h: number, count: number, color: string) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.strokeStyle = color
  for (let k = 0; k < count; k++) {
    const gy = y + R() * h, amp = 1 + R() * 3, cyc = 1 + Math.floor(R() * 3), ph = R() * 6.28
    g.globalAlpha = 0.25 + R() * 0.75; g.lineWidth = 0.5 + R() * 1.6; g.beginPath()
    for (let t = 0; t <= w; t += 12) { const py = gy + Math.sin((t / w) * 6.2832 * cyc + ph) * amp; if (t) g.lineTo(x + t, py); else g.moveTo(x, py) }
    g.stroke()
  }
  g.restore()
}

export interface FloorTex { map: THREE.Texture; bump: THREE.Texture; roughness: number }
const floors = new Map<FloorKind, FloorTex>()
export function floorTexture(kind: FloorKind): FloorTex {
  const hit = floors.get(kind)
  if (hit) return hit
  const [c, g] = canvas(), [bc, b] = canvas(), R = rng(kind)
  let meters = 2.2, roughness = 0.62
  b.fillStyle = '#808080'; b.fillRect(0, 0, N, N)
  if (kind === 'oak' || kind === 'walnut') {
    // Balıksırtı değil, düz lamel: 12 sıra, şaşırtmalı ekler.
    const rows = 12, rh = N / rows, dark = kind === 'walnut', base = dark ? [118, 84, 60] : [205, 174, 134]
    for (let r = 0; r < rows; r++) {
      const cuts = [0.12 + R() * 0.28, 0.58 + R() * 0.3].map(v => ((v + r * 0.37) % 1) * N).sort((p, q) => p - q)
      const spans = [[cuts[0], cuts[1] - cuts[0]], [cuts[1], N - cuts[1] + cuts[0]]]
      for (const [x, w] of spans) {
        const f = 0.88 + R() * 0.2, col = `rgb(${base.map(v => Math.round(Math.min(255, v * f))).join(',')})`, S = R() * 1e6
        for (const dx of [0, -N]) {
          if (x + dx + w < 0 || x + dx > N) continue
          g.fillStyle = col; g.fillRect(x + dx, r * rh, w, rh)
          grain(g, rng(String(S)), x + dx, r * rh, w, rh, 26, dark ? 'rgba(38,20,10,.32)' : 'rgba(120,78,40,.24)')
          g.fillStyle = 'rgba(45,28,14,.4)'; g.fillRect(x + dx, r * rh, 1.5, rh); b.fillStyle = '#3a3a3a'; b.fillRect(x + dx, r * rh, 2.5, rh)
        }
      }
      g.fillStyle = dark ? 'rgba(20,10,5,.55)' : 'rgba(90,58,30,.4)'; g.fillRect(0, r * rh, N, 1.5); b.fillStyle = '#3a3a3a'; b.fillRect(0, r * rh, N, 2.5)
    }
  } else if (kind === 'concrete') {
    meters = 3; roughness = 0.85; g.fillStyle = '#b9b8b3'; g.fillRect(0, 0, N, N)
    for (let i = 0; i < 700; i++) {
      const x = R() * N, y = R() * N, r = 20 + R() * 130, a = 0.02 + R() * 0.03, l = R() < 0.5 ? '255,255,252' : '70,70,68'
      for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) {
        if (x + dx + r < 0 || x + dx - r > N || y + dy + r < 0 || y + dy - r > N) continue
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); gr.addColorStop(0, `rgba(${l},${a})`); gr.addColorStop(1, `rgba(${l},0)`)
        g.fillStyle = gr; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2)
      }
    }
  } else {
    meters = 1.2; roughness = 0.3
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = 226 + Math.round(R() * 10); g.fillStyle = `rgb(${v},${v},${v - 3})`; g.fillRect(i * 512, j * 512, 512, 512); grain(g, R, i * 512, j * 512, 512, 512, 7, 'rgba(120,120,118,.1)') }
    g.strokeStyle = '#b8b8b3'; b.strokeStyle = '#303030'; g.lineWidth = b.lineWidth = 6
    for (const k of [0, 512, 1024]) for (const x of [g, b]) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k, N); x.moveTo(0, k); x.lineTo(N, k); x.stroke() }
  }
  const out = { map: texture(c, meters), bump: texture(bc, meters, false), roughness }
  floors.set(kind, out)
  return out
}

let woodTex: THREE.Texture | null = null, clothTex: THREE.Texture | null = null
/** Renkle çarpılan açık tonlu ahşap damarı; damar u ekseni boyunca uzanır. */
export function woodGrain() {
  if (woodTex) return woodTex
  const [c, g] = canvas(512), R = rng('damar')
  g.fillStyle = '#f3f0ec'; g.fillRect(0, 0, 512, 512)
  grain(g, R, 0, 0, 512, 512, 130, 'rgba(120,88,58,.3)')
  return (woodTex = texture(c, 1))
}
/** Kumaş dokusu için kabartma. */
export function cloth() {
  if (clothTex) return clothTex
  const [c, g] = canvas(128), img = g.createImageData(128, 128), R = rng('kumaş')
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const v = 128 + 58 * Math.sin(x * 0.785) * Math.sin(y * 0.785) + (R() - 0.5) * 70, i = (y * 128 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255 }
  g.putImageData(img, 0, 0)
  return (clothTex = texture(c, 0.12, false))
}
