import { clamp, norm360 } from './geometry'

export type Season = 'winter' | 'spring' | 'summer'
export const SEASONS: Record<Season, { name: string; day: number }> = {
  winter: { name: 'Kış', day: 355 }, spring: { name: 'Bahar', day: 80 }, summer: { name: 'Yaz', day: 172 },
}
/** Güneşin yüksekliği ve kuzeyden saat yönündeki azimutu (derece). Yerel güneş saati, 39° K (Türkiye ortası). */
export function sunAt(hour: number, season: Season, lat = 39): { elevation: number; azimuth: number } {
  const rad = Math.PI / 180, dec = 23.45 * Math.sin(rad * (360 / 365) * (284 + SEASONS[season].day)), H = 15 * (hour - 12)
  const sinE = Math.sin(lat * rad) * Math.sin(dec * rad) + Math.cos(lat * rad) * Math.cos(dec * rad) * Math.cos(H * rad), e = Math.asin(clamp(sinE, -1, 1))
  const cosA = (Math.sin(dec * rad) - sinE * Math.sin(lat * rad)) / (Math.cos(e) * Math.cos(lat * rad) || 1), a = Math.acos(clamp(cosA, -1, 1)) / rad
  return { elevation: e / rad, azimuth: norm360(H > 0 ? 360 - a : a) }
}
/** Azimutu plan düzlemindeki birim yöne çevirir (x sağ, z aşağı); north: plan üst kenarının pusula yönü. */
export function sunDirection(azimuth: number, north: number): [number, number] {
  const a = ((azimuth - north) * Math.PI) / 180
  return [Math.sin(a), -Math.cos(a)]
}
const NAMES = ['kuzeye', 'kuzeydoğuya', 'doğuya', 'güneydoğuya', 'güneye', 'güneybatıya', 'batıya', 'kuzeybatıya']
export const compassTo = (deg: number) => NAMES[Math.round(norm360(deg) / 45) % 8]
export const formatHour = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`
