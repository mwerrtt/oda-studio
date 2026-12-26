export type Pt = [number, number]
/** Saat yönünde dışbükey dörtgen (cm). */
export type Quad = [Pt, Pt, Pt, Pt]
export type FloorKind = 'oak' | 'walnut' | 'concrete' | 'tile'
export type ItemKind =
  | 'bed' | 'single' | 'nightstand' | 'closet' | 'dresser'
  | 'desk' | 'office' | 'bookshelf'
  | 'sofa' | 'armchair' | 'table' | 'tvunit'
  | 'dining' | 'chair'
  | 'rug' | 'floorlamp' | 'plant' | 'mirror' | 'custom'

export interface Room {
  /** Dik açılı oda sınırı; x sağa, z aşağı artar, saat yönünde sıralıdır. */
  points: Pt[]
  height: number
}
export interface Item {
  id: string
  name: string
  kind: ItemKind
  w: number
  d: number
  h: number
  /** Ayak izinin merkezi (cm). */
  x: number
  z: number
  /** Derece. 0: ön yüz +z, 90: -x, 180: -z, 270: +x. */
  r: number
  color: string
  locked?: boolean
}
export interface Opening {
  id: string
  type: 'door' | 'window'
  wall: number
  offset: number
  width: number
  height: number
  bottom: number
  /** Önünde boş kalması gereken derinlik. */
  clearance: number
  color: string
  /** Kapı menteşesi: duvar başlangıcında mı, sonunda mı. */
  hinge: 'start' | 'end'
}
export interface Project {
  id: string
  name: string
  room: Room
  items: Item[]
  openings: Opening[]
  style: { wall: string; floor: FloorKind }
  /** Plan üst kenarının baktığı pusula yönü (derece, 0 = kuzey). */
  north: number
  /** En dar yürüyüş yolu (cm). */
  passage: number
}
export interface Wall {
  index: number
  a: Pt
  b: Pt
  length: number
  /** Duvar boyunca birim vektör. */
  t: Pt
  /** Odanın içine bakan birim normal. */
  n: Pt
}
export interface Placement { x: number; z: number; r: number }
