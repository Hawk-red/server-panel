// Экран MARANTZ по макету владельца «Пульт MARANTZ — макет.html» (18.12.2026): логика без React.
// Раскладка — та же, что у прежней вкладки (pad.marantz, описание marantzDef в features/receiver/marantz-pad.tsx): порядок
// входов и режимов владельца, «Скрытые» режимы, быстрые выборы. Экран меняет в ней только порядок и «Скрытые» своих групп —
// остальные блоки (меню, тонкая настройка, звук) остаются как были, сервер их по-прежнему принимает.
// Название, цвет и значок кнопок — /api/button-looks/marantz (как прежде через PadPage).
import { hide, placeOf, resolvePad, shiftItem, toSaved, unhide, type PadDef, type PadSaved, type ResolvedPad } from '@/lib/pad'
import { BIG_MODES, MODE_TILES } from '@/lib/receiver-modes'
import { sceneHex } from '@/lib/button-looks'
import type { FineRange } from '@/lib/fine-skin'

export const MZ_GROUPS = ['inputs', 'modes', 'quick'] as const
export type MzGroup = (typeof MZ_GROUPS)[number]

/** Цвета восьми режимов владельца — по макету; остальные режимы NR1604 — по своей палитре */
const MODE_HEX: Record<string, string> = {
  MSAUTO: '#36d986',
  MSSTEREO: '#f472b6',
  MSDIRECT: '#a78bfa',
  MSVIRTUAL: '#e5e7eb',
  'MSDOLBY DIGITAL': '#60a5fa',
  'MSDTS SURROUND': '#fb923c',
  'MSMCH STEREO': '#2dd4bf',
  'MSPURE DIRECT': '#facc15',
}
export const modeHex = (cmd: string): string => MODE_HEX[cmd] ?? sceneHex(MODE_TILES.find((m) => m.cmd === cmd)?.color) ?? '#94a3b8'
export const MAIN_MODES = BIG_MODES.map((m) => m.cmd)

/** Обычные значения владельца: к ним ведёт двойной тап по регулятору */
export const USUAL = { dialog: 4, sub: -5.5, delay: 0 } as const
export const DB_RANGE: FineRange = { min: -12, max: 12, step: 0.5 }
export const delayRange = (lipSync: boolean | null | undefined): FineRange => ({ min: 0, max: lipSync ? 100 : 200, step: 10 })

export type MzLayout = { groups: Record<MzGroup, string[]>; hidden: string[] }
export function mzLayout(r: ResolvedPad): MzLayout {
  const groups = Object.fromEntries(MZ_GROUPS.map((g) => [g, r.blocks.find((b) => b.id === g)?.items ?? []])) as Record<MzGroup, string[]>
  return { groups, hidden: r.hidden }
}
export const mzResolved = (def: PadDef, pad: PadSaved | null | undefined) => resolvePad(def, pad)
export const mzWithHidden = (def: PadDef, pad: PadSaved | null | undefined, id: string, hideIt: boolean): PadSaved => {
  const r = resolvePad(def, pad)
  return toSaved(hideIt ? hide(r, id) : unhide(r, def, id))
}
export const mzWithShift = (def: PadDef, pad: PadSaved | null | undefined, id: string, dx: number): PadSaved => toSaved(shiftItem(resolvePad(def, pad), id, dx))
export const mzPlace = (def: PadDef, pad: PadSaved | null | undefined, id: string) => {
  const p = placeOf(resolvePad(def, pad), id)
  return p ? { index: p.index, total: p.total } : undefined
}
/** Группа кнопки на экране (входы / режимы / быстрые выборы) или null */
export const mzGroupOf = (id: string): MzGroup | null => (id.startsWith('in.') ? 'inputs' : id.startsWith('ms.') ? 'modes' : id.startsWith('q.') ? 'quick' : null)

/** Табло, вторая строка: «Саб −5,5 · Диал +4» и «задержка 0 мс» */
const num = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + String(Math.abs(v)).replace('.', ',')
export function lcdLevels(st: { sub?: number | null; dialog?: number | null; delay?: number | null } | undefined): { levels: string | null; delay: string | null } {
  if (!st) return { levels: null, delay: null }
  const parts = [st.sub != null ? `Саб ${num(st.sub)}` : null, st.dialog != null ? `Диал ${num(st.dialog)}` : null].filter(Boolean)
  return { levels: parts.length ? parts.join(' · ') : null, delay: st.delay != null ? `задержка ${st.delay} мс` : null }
}

/**
 * Сторона квадратных плиток iPad: наибольшая, при которой всё помещается. fits(s) — проверка на живой раскладке.
 * Двоичный поиск по пикселям в [lo, hi]; ничего не помещается — lo
 */
export function largestFit(lo: number, hi: number, fits: (s: number) => boolean): number {
  if (!fits(lo)) return lo
  while (hi - lo > 1) {
    const m = Math.floor((lo + hi) / 2)
    if (fits(m)) lo = m
    else hi = m
  }
  return lo
}
