// Стили Center/Bass экрана MARANTZ (чистая логика без React), по макету владельца 18.12.2026: «1» — пилюли (как громкость
// UNIVERSAL), «2» — DJ (фейдер с рисками, металлическая ручка, LED-шкала), «3» — ручки (аналоговая ручка, тянуть вверх/вниз).
// До 18.12 номера значили «Крутилки / Микшер / Рэк» — сохранённый номер теперь открывает новый стиль с тем же номером.
// Выбор общий для устройств — настройка receiver.fineSkin (GET/PUT /api/receiver/fine/skin).

export const FINE_SKINS = ['1', '2', '3'] as const
export type FineSkin = (typeof FINE_SKINS)[number]
export const FINE_SKIN_TITLE: Record<FineSkin, string> = { '1': 'пилюли', '2': 'DJ', '3': 'ручки' }
/** По умолчанию — «пилюли» (как в макете) */
export const DEFAULT_FINE_SKIN: FineSkin = '1'
export const parseFineSkin = (v: unknown): FineSkin => ((FINE_SKINS as readonly unknown[]).includes(v) ? (v as FineSkin) : DEFAULT_FINE_SKIN)

export type FineRange = { min: number; max: number; step: number }
/** Значение → доля 0..1 шкалы */
export const fracOf = (v: number, r: FineRange) => Math.min(1, Math.max(0, (v - r.min) / Math.max(1e-9, r.max - r.min)))
/** Доля 0..1 (место пальца на шкале) → ближайшее значение шкалы с её шагом */
export function valueAtFrac(f: number, r: FineRange): number {
  const raw = r.min + Math.min(1, Math.max(0, f)) * (r.max - r.min)
  return Math.min(r.max, Math.max(r.min, Math.round(Math.round(raw / r.step) * r.step * 10) / 10))
}

/** Подписи шкалы фейдера: дБ — каждые 6 (−12, −6, 0, +6, +12), мс — каждые 50 и верх шкалы */
export function fineTicks(r: FineRange): number[] {
  // по шагу, не по длине: задержка при Auto Lip Sync — 0…100 мс, подписи всё равно через 50
  const every = r.step >= 5 ? 50 : 6
  const out: number[] = []
  for (let v = Math.ceil(r.min / every) * every; v <= r.max + 1e-9; v += every) out.push(v)
  if (out[out.length - 1] !== r.max) out.push(r.max)
  return out
}

export type LedSeg = { lit: boolean; zone: 'low' | 'mid' | 'hot' }
/**
 * Сегменты LED-шкалы («Рэк / DJ»). Шкала с нулём внутри (дБ: −12…+12) горит ОТ НУЛЯ к значению — как индикатор
 * баланса/поправки на DJ-пульте; шкала от нуля (задержка) — слева до значения. Цвет — зона: у краёв диапазона
 * (|доля от нуля| > 0.75) — «горячая», после 0.45 — жёлтая.
 */
export function ledSegments(v: number | null, r: FineRange, n: number): LedSeg[] {
  const zero = fracOf(Math.min(r.max, Math.max(r.min, 0)), r)
  const at = v === null ? zero : fracOf(v, r)
  const lo = Math.min(zero, at)
  const hi = Math.max(zero, at)
  return Array.from({ length: n }, (_, i) => {
    const c = (i + 0.5) / n // центр сегмента
    const side = c >= zero ? (c - zero) / Math.max(1e-9, 1 - zero) : (zero - c) / Math.max(1e-9, zero)
    const zone: LedSeg['zone'] = side > 0.75 ? 'hot' : side > 0.45 ? 'mid' : 'low'
    return { lit: v !== null && hi - lo > 1e-9 && c >= lo && c <= hi, zone }
  })
}
