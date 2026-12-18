// Экран SAMSUNG по макету владельца «Пульт TV (Samsung) — макет.html» (18.12.2026): логика без React.
// Кнопки — те же, что у прежней вкладки (раскладка SAMSUNG простого пульта, id «tv.<кнопка>», команды — привязки ТВ
// /api/tv/remote, «Команды»), плюс кнопки макета (18.12.2026: HDMI, Голос, Дорожка, Картинка, Звук TV, Игра, Экран выкл, Сон,
// Справка, Избранное; приложения Netflix и YouTube — установлены на ТВ, Prime Video и браузера нет). Ничего не потеряно:
// прежние кнопки, которых нет в макете (Контент, Пауза, ⏮/⏭, AD), — в наборе, «+ Добавить». Три группы: сетка кнопок, плеер, цветные A B C D; крестовина — отдельно.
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
  k('netflix', 'Netflix', '#dc2626', 'film', 'keys'),
  k('youtube', 'YouTube', '#ef4444', 'video', 'keys'),
  k('apps', 'Apps', '#9333ea', 'grid', 'keys'),
  k('voice', 'Голос', '#9333ea', 'mic', 'keys'),
  k('hdmi1', 'HDMI 1', '#9333ea', 'input', 'keys'),
  k('hdmi2', 'HDMI 2', '#16a34a', 'input', 'keys'),
  k('hdmi3', 'HDMI 3', '#f97316', 'input', 'keys'),
  k('info', 'Info', G, 'info', 'keys'),
  k('tools', 'Tools', G, 'tools', 'keys'),
  k('mute', 'Mute TV', '#c026d3', 'mute', 'keys'),
  k('caption', 'Субтитры', G, 'cc', 'keys'),
  k('mts', 'Дорожка', G, 'lang', 'keys'),
  k('pmode', 'Картинка', '#0ea5c6', 'pic', 'keys'),
  k('tv-sound', 'Звук TV', '#0ea5c6', 'spk', 'keys'),
  k('psize', 'Формат', G, 'aspect', 'keys'),
  k('game', 'Игра', '#22c55e', 'pad', 'keys'),
  k('screen-off', 'Экран выкл', G, 'moon', 'keys'),
  k('sleep', 'Сон', G, 'clock', 'keys'),
  k('help', 'Справка', G, 'book', 'keys'),
  k('fav', 'Избранное', '#f97316', 'star', 'keys'),
  // прежние кнопки вкладки, которых нет в макете: в наборе, на экран — через «+ Добавить»
  k('content', 'Контент', G, 'film', 'keys', { off: true }),
  k('pause', 'Пауза', G, 'pause', 'keys', { off: true }),
  k('prev', 'Пред.', G, 'prev', 'keys', { off: true }),
  k('next', 'След.', G, 'next', 'keys', { off: true }),
  k('ad', 'AD / SUBT.', G, 'cc', 'keys', { off: true }),
  k('appletv', 'Apple TV', G, 'tv', 'keys', { off: true }),
  k('spotify', 'Spotify', '#16a34a', 'music', 'keys', { off: true }),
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

/** Квадратные плитки сетки кнопок по месту: сколько колонок и какая сторона, чтобы n плиток влезли в w×h. Перебор колонок
 *  в порядке cols (первая — основная: при равенстве берётся она), сторона не больше maxSide. null — места нет вовсе */
export function fitSquares(w: number, h: number, n: number, gap: number, cols: number[], maxSide = Infinity): { cols: number; side: number } | null {
  if (w <= 0 || h <= 0 || n <= 0) return null
  let best: { cols: number; side: number } | null = null
  for (const c of cols) {
    const rows = Math.ceil(n / c)
    const side = Math.floor(Math.min((w - gap * (c - 1)) / c, (h - gap * (rows - 1)) / rows, maxSide))
    if (side > 0 && (!best || side > best.side)) best = { cols: c, side }
  }
  return best
}
