// Экран SAMSUNG по макету владельца «Пульт TV (Samsung) — макет.html» (18.12.2026): логика без React.
// Кнопки — те же, что у прежней вкладки (раскладка SAMSUNG простого пульта, id «tv.<кнопка>», команды — привязки ТВ
// /api/tv/remote, «Настроить пульт»): ничего не потеряно. Три группы: сетка кнопок, плеер, цветные A B C D; крестовина — отдельно.
// Порядок и «Скрытые» — там же, где у прежней вкладки (pad.samsung, общие правила движка lib/pad.ts), название, цвет и
// значок — /api/button-looks/samsung. Каналов на экране нет (макет): цифры, P±, список каналов, гид, TTX, PRE-CH и
// громкость ТВ (звук идёт через Marantz) — в наборе, их можно вернуть «+ Добавить».
import { resolvePad, hide, unhide, shiftItem, placeOf, toSaved, type PadDef, type PadItemDef, type PadSaved, type ResolvedPad } from '@/lib/pad'
import type { TvStatus } from '@/lib/tv-pad'

export const SAMSUNG_SCREEN_PAGE = 'samsung'
export type TvGroup = 'keys' | 'play' | 'abcd'
export const TV_GROUPS: TvGroup[] = ['keys', 'play', 'abcd']

/** Исходный вид кнопки: подпись, цвет (палитра редактора), значок (lib/button-icons.ts) или буква */
export type TvKeyDef = { id: string; button: string; label: string; color: string; icon?: string; text?: string; group: TvGroup; off?: boolean }

const G = '#475569'
const k = (button: string, label: string, color: string, icon: string | undefined, group: TvGroup, extra: Partial<TvKeyDef> = {}): TvKeyDef => ({ id: `tv.${button}`, button, label, color, icon, group, ...extra })

/** Набор пульта в порядке по умолчанию (цвета и значки — как в макете). off — на экране по умолчанию нет, только «+ Добавить» */
export const TV_KEYS: TvKeyDef[] = [
  k('power', 'Питание', '#ef4444', 'power', 'keys'),
  k('source', 'Источник', '#3b5bfd', 'input', 'keys'),
  k('home', 'Home', '#0ea5c6', 'home', 'keys'),
  k('return', 'Назад', G, 'back', 'keys'),
  k('exit', 'Выход', G, 'exit', 'keys'),
  k('menu', 'Меню TV', G, 'gear', 'keys'),
  k('apps', 'Apps', '#9333ea', 'grid', 'keys'),
  k('info', 'Info', G, 'info', 'keys'),
  k('tools', 'Tools', G, 'tools', 'keys'),
  k('mute', 'Mute TV', '#c026d3', 'mute', 'keys'),
  k('ad', 'Субтитры', G, 'cc', 'keys'),
  k('psize', 'Формат', G, 'aspect', 'keys'),
  k('content', 'Контент', G, 'film', 'keys'),
  k('pause', 'Пауза', G, 'pause', 'keys'),
  k('prev', 'Пред.', G, 'prev', 'keys'),
  k('next', 'След.', G, 'next', 'keys'),
  k('rew', 'Назад', G, 'rew', 'play'),
  k('play', 'Пуск', '#16a34a', 'play', 'play'),
  k('ff', 'Вперёд', G, 'ff', 'play'),
  k('stop', 'Стоп', G, 'stop', 'play'),
  k('color-a', 'A', '#ef4444', undefined, 'abcd', { text: 'A' }),
  k('color-b', 'B', '#16a34a', undefined, 'abcd', { text: 'B' }),
  k('color-c', 'C', '#eab308', undefined, 'abcd', { text: 'C' }),
  k('color-d', 'D', '#3b5bfd', undefined, 'abcd', { text: 'D' }),
  // каналов на экране нет — в наборе остаются
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => k(`num-${n}`, String(n), G, undefined, 'keys', { text: String(n), off: true })),
  k('p-up', 'Канал +', G, 'tv', 'keys', { off: true }),
  k('p-down', 'Канал −', G, 'tv', 'keys', { off: true }),
  k('ch-list', 'Каналы', G, 'list', 'keys', { off: true }),
  k('guide', 'Гид', G, 'guide', 'keys', { off: true }),
  k('prech', 'PRE-CH', G, 'back', 'keys', { off: true }),
  k('ttx', 'TTX', G, 'book', 'keys', { off: true }),
  k('vol-up', 'Громкость TV +', G, 'spk', 'keys', { off: true }),
  k('vol-down', 'Громкость TV −', G, 'spk', 'keys', { off: true }),
]
export const TV_KEY = new Map(TV_KEYS.map((x) => [x.id, x]))
/** Не на экране по умолчанию: в правке не показываются как «скрытые», доступны через «+ Добавить» */
export const TV_OFF = new Set(TV_KEYS.filter((x) => x.off).map((x) => x.id))
/** Стрелки и OK — крестовина (кнопки набора ТВ) */
export const TV_DPAD = { up: 'nav-up', down: 'nav-down', left: 'nav-left', right: 'nav-right', ok: 'enter' } as const

const GROUP_TITLE: Record<TvGroup, string> = { keys: 'Кнопки', play: 'Плеер', abcd: 'Цветные' }
const box = { x: 0, y: 0, w: 4, h: 4 }
export const SAMSUNG_SCREEN_DEF: PadDef = {
  page: SAMSUNG_SCREEN_PAGE,
  blocks: TV_GROUPS.map((id) => ({ id, title: GROUP_TITLE[id], cols: id === 'keys' ? 6 : 4, cell: 64, square: true, wide: box, mid: { w: 4, h: 4 } })),
  items: TV_KEYS.map((x): PadItemDef => ({ id: x.id, title: x.label, home: x.group, size: { w: 1, h: 1 } })),
  hidden: [...TV_OFF],
}

/** Раскладка: порядок и «Скрытые» владельца поверх набора по умолчанию. Прежняя раскладка вкладки (блоки top/nav/…,
 *  если её когда-то сохраняли) не подходит — тогда по умолчанию; кнопки, которых нет в наборе, отбрасываются */
export function tvResolved(pad: PadSaved | null | undefined): ResolvedPad {
  const ours = pad?.blocks?.every((b) => (TV_GROUPS as string[]).includes(b.id)) ? pad : null
  return resolvePad(SAMSUNG_SCREEN_DEF, ours)
}
export type TvLayout = { groups: Record<TvGroup, TvKeyDef[]>; hidden: TvKeyDef[]; addable: TvKeyDef[] }
export function tvLayout(pad: PadSaved | null | undefined): TvLayout {
  const r = tvResolved(pad)
  const of = (ids: string[]) => ids.map((id) => TV_KEY.get(id)).filter((x): x is TvKeyDef => Boolean(x))
  const groups = Object.fromEntries(TV_GROUPS.map((g) => [g, of(r.blocks.find((b) => b.id === g)?.items ?? [])])) as Record<TvGroup, TvKeyDef[]>
  const hidden = of(r.hidden)
  return { groups, hidden: hidden.filter((x) => !TV_OFF.has(x.id)), addable: hidden }
}
export const tvWithHidden = (pad: PadSaved | null | undefined, id: string, hideIt: boolean): PadSaved => {
  const r = tvResolved(pad)
  return toSaved(hideIt ? hide(r, id) : unhide(r, SAMSUNG_SCREEN_DEF, id))
}
/** «+ Добавить»: кнопка из набора — в сетку кнопок (в конец), откуда бы ни была */
export const tvWithAdded = (pad: PadSaved | null | undefined, id: string): PadSaved => toSaved(unhide(tvResolved(pad), SAMSUNG_SCREEN_DEF, id, 'keys'))
export const tvWithShift = (pad: PadSaved | null | undefined, id: string, dx: number): PadSaved => toSaved(shiftItem(tvResolved(pad), id, dx))
export const tvPlace = (pad: PadSaved | null | undefined, id: string) => {
  const p = placeOf(tvResolved(pad), id)
  return p ? { index: p.index, total: p.total } : undefined
}

/** Состояние ТВ для табло и ожидания питания: on / off; null — не знаем (нет связи с HA, сущность ТВ не найдена) */
export function tvPower(st: Pick<TvStatus, 'online' | 'paired' | 'driver'> | undefined, error = false): 'on' | 'off' | null {
  if (!st || error) return null
  if (st.driver === 'ha' && !st.paired) return null
  return st.online ? 'on' : 'off'
}
