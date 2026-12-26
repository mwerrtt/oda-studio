import type { FloorKind, ItemKind } from './types.js'

export type Side = 'front' | 'back' | 'left' | 'right'
export interface Spec {
  name: string
  group: 'Yatak odası' | 'Çalışma' | 'Salon' | 'Yemek' | 'Aksesuar'
  w: number
  d: number
  h: number
  color: string
  /** Kullanmak için bu kenarlardan en az birinin önü boş olmalı. */
  access: { sides: Side[]; depth: number; span: number } | null
  /** Sırtı duvara dayanması tercih edilir. */
  wall?: boolean
  /** Üstüne eşya konabilen düz zemin öğesi. */
  flat?: boolean
  /** Masaya oturan sandalye. */
  seat?: boolean
  words?: string
}

export const CATALOG: Record<ItemKind, Spec> = {
  bed: { name: 'Çift kişilik yatak', group: 'Yatak odası', w: 160, d: 200, h: 100, color: '#8d9aa3', access: { sides: ['left', 'right'], depth: 55, span: 110 }, wall: true, words: 'baza' },
  single: { name: 'Tek kişilik yatak', group: 'Yatak odası', w: 90, d: 200, h: 90, color: '#7f93a8', access: { sides: ['left', 'right'], depth: 55, span: 110 }, wall: true, words: 'baza' },
  nightstand: { name: 'Komodin', group: 'Yatak odası', w: 45, d: 40, h: 50, color: '#c39b72', access: null, wall: true },
  closet: { name: 'Gardırop', group: 'Yatak odası', w: 120, d: 60, h: 210, color: '#d9d4ca', access: { sides: ['front'], depth: 65, span: 90 }, wall: true, words: 'dolap' },
  dresser: { name: 'Şifonyer', group: 'Yatak odası', w: 90, d: 45, h: 85, color: '#c9ab86', access: { sides: ['front'], depth: 55, span: 90 }, wall: true },
  desk: { name: 'Çalışma masası', group: 'Çalışma', w: 120, d: 70, h: 75, color: '#c39b72', access: { sides: ['front'], depth: 75, span: 90 }, wall: true },
  office: { name: 'Ofis koltuğu', group: 'Çalışma', w: 60, d: 60, h: 105, color: '#3f4a55', access: { sides: ['front', 'left', 'right'], depth: 45, span: 50 }, seat: true, words: 'sandalye' },
  bookshelf: { name: 'Kitaplık', group: 'Çalışma', w: 80, d: 30, h: 180, color: '#b88f66', access: { sides: ['front'], depth: 55, span: 80 }, wall: true, words: 'raf' },
  sofa: { name: 'Kanepe', group: 'Salon', w: 200, d: 90, h: 82, color: '#7d8c86', access: { sides: ['front'], depth: 50, span: 120 }, wall: true, words: 'koltuk çekyat' },
  armchair: { name: 'Tekli koltuk', group: 'Salon', w: 80, d: 85, h: 82, color: '#c98b5e', access: { sides: ['front'], depth: 50, span: 60 }, words: 'berjer' },
  table: { name: 'Orta sehpa', group: 'Salon', w: 90, d: 55, h: 42, color: '#a9794f', access: { sides: ['front', 'back', 'left', 'right'], depth: 45, span: 60 } },
  tvunit: { name: 'TV ünitesi', group: 'Salon', w: 160, d: 40, h: 50, color: '#4c5359', access: { sides: ['front'], depth: 60, span: 90 }, wall: true, words: 'televizyon' },
  dining: { name: 'Yemek masası', group: 'Yemek', w: 140, d: 80, h: 75, color: '#b88f66', access: { sides: ['front', 'back', 'left', 'right'], depth: 70, span: 80 }, words: 'mutfak' },
  chair: { name: 'Sandalye', group: 'Yemek', w: 45, d: 50, h: 85, color: '#5d6b62', access: { sides: ['front', 'left', 'right'], depth: 45, span: 45 }, seat: true },
  rug: { name: 'Halı', group: 'Aksesuar', w: 160, d: 230, h: 1, color: '#b7a48c', access: null, flat: true, words: 'kilim' },
  floorlamp: { name: 'Lambader', group: 'Aksesuar', w: 35, d: 35, h: 160, color: '#e6dcc8', access: null, words: 'lamba abajur' },
  plant: { name: 'Salon bitkisi', group: 'Aksesuar', w: 45, d: 45, h: 130, color: '#5f8557', access: null, words: 'çiçek saksı' },
  mirror: { name: 'Boy aynası', group: 'Aksesuar', w: 60, d: 12, h: 175, color: '#a9794f', access: { sides: ['front'], depth: 60, span: 60 }, wall: true },
  custom: { name: 'Özel eşya', group: 'Aksesuar', w: 60, d: 60, h: 75, color: '#a3aab0', access: { sides: ['front', 'back', 'left', 'right'], depth: 45, span: 60 }, words: 'kutu makine beyaz eşya' },
}
export const KINDS = Object.keys(CATALOG) as ItemKind[]
export const GROUPS = ['Yatak odası', 'Çalışma', 'Salon', 'Yemek', 'Aksesuar'] as const
export const FLOORS: Record<FloorKind, string> = { oak: 'Meşe', walnut: 'Ceviz', concrete: 'Beton', tile: 'Seramik' }
export const WALL_COLORS = ['#f4f3ef', '#e3e6e6', '#d6dccf', '#c9d5dc', '#e6d3c3', '#cbb9a6', '#8fa099', '#3f4a55']
export const ITEM_COLORS = ['#f1eee7', '#d9d4ca', '#c39b72', '#a9794f', '#6d4c35', '#8d9aa3', '#7d8c86', '#5f8557', '#c98b5e', '#b4524a', '#54708c', '#3f4a55']
export const MAX_ITEMS = 40
