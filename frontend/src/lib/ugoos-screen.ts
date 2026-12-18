// Экран UGOOS SK1 по макету владельца «Пульт UGOOS — макет.html» (18.12.2026): логика без React.
// Устроен как экран SAMSUNG (lib/samsung-screen.ts): сетка квадратных кнопок, плеер слева от крестовины, справа ⏮ ⏭ Субтитры
// Дорожка. Команды — привязки бокса /api/ugoos/remote (ключ ADB или запуск приложения), «Питание TV» — путь питания Samsung,
// как на прежней вкладке. Кнопки макета — только те, что бокс поддерживает (keyevent Android 14 или установленное приложение,
// pm list packages 18.12.2026): SmartTube, Kodi, Netflix не установлены, у «Избранного» нет команды — их на экране нет.
// Прежние кнопки вкладки — все здесь (Питание TV, Питание, Назад, Home, Меню, крестовина; громкость и Mute Marantz — колонной
// или строкой громкости); кнопки бокса без команды (вторая кнопка питания, курсор, стрелки, слоты приложений) и громкость бокса —
// в наборе, «+ Добавить». Порядок и «Скрытые» — pad.ugoos (правила lib/pad.ts), вид — /api/button-looks/ugoos.
import { resolvePad, hide, unhide, shiftItem, placeOf, toSaved, type PadDef, type PadItemDef, type PadSaved, type ResolvedPad } from '@/lib/pad'
import type { UgoosStatus } from '@/lib/ugoos-pad'

export const UGOOS_SCREEN_PAGE = 'ugoos'
export type UgGroup = 'keys' | 'play' | 'side'
export const UG_GROUPS: UgGroup[] = ['keys', 'play', 'side']

/** device — чей ключ: бокс (ugoos) или телевизор (tv, «Питание TV»); button — id кнопки в привязках устройства */
export type UgKeyDef = { id: string; device: 'ugoos' | 'tv'; button: string; label: string; color: string; icon?: string; group: UgGroup; off?: boolean }

const G = '#475569'
const k = (button: string, label: string, color: string, icon: string | undefined, group: UgGroup, extra: Partial<UgKeyDef> = {}): UgKeyDef => ({
  id: `ug.${button}`,
  device: 'ugoos',
  button,
  label,
  color,
  icon,
  group,
  ...extra,
})

/** Набор пульта в порядке по умолчанию (цвета и значки — как в макете). off — на экране по умолчанию нет, только «+ Добавить» */
export const UG_KEYS: UgKeyDef[] = [
  k('power', 'Питание', '#ef4444', 'power', 'keys'),
  k('home', 'Home', '#0ea5c6', 'home', 'keys'),
  k('back', 'Назад', G, 'back', 'keys'),
  k('menu', 'Меню', G, 'menu', 'keys'),
  k('recents', 'Недавние', '#9333ea', 'grid', 'keys'),
  k('settings', 'Настройки', G, 'gear', 'keys'),
  k('youtube', 'YouTube', '#ef4444', 'video', 'keys'),
  k('browser', 'Браузер', '#3b5bfd', 'globe', 'keys'),
  k('files', 'Файлы', G, 'book', 'keys'),
  k('mic', 'Поиск', '#9333ea', 'mic', 'keys'),
  k('info', 'Info', G, 'info', 'keys'),
  k('screenshot', 'Скриншот', '#0ea5c6', 'pic', 'keys'),
  k('sleep', 'Сон', G, 'moon', 'keys'),
  // прежняя вкладка: питание телевизора — путём питания Samsung
  { id: 'tv.power', device: 'tv', button: 'power', label: 'Питание TV', color: '#ef4444', icon: 'tv', group: 'keys' },
  // кнопки бокса без места на макете: в наборе
  k('mute', 'Mute UGOOS', G, 'mute', 'keys', { off: true }),
  k('vol-up', 'Громкость UGOOS +', G, 'spk', 'keys', { off: true }),
  k('vol-down', 'Громкость UGOOS −', G, 'spk', 'keys', { off: true }),
  k('power2', 'Питание 2', G, 'power', 'keys', { off: true }),
  k('cursor', 'Курсор', G, 'pad', 'keys', { off: true }),
  k('arrow-up2', 'Стрелка ↑', G, 'prev', 'keys', { off: true }),
  k('arrow-down2', 'Стрелка ↓', G, 'next', 'keys', { off: true }),
  ...[1, 2, 3, 4, 5, 6].map((n) => k(`app-${n}`, `Приложение ${n}`, G, 'star', 'keys', { off: true })),
  k('rew', 'Назад', G, 'rew', 'play'),
  k('playpause', 'Пуск / пауза', '#16a34a', 'play', 'play'),
  k('ff', 'Вперёд', G, 'ff', 'play'),
  k('stop', 'Стоп', G, 'stop', 'play'),
  k('prev', 'Предыдущий', G, 'prev', 'side'),
  k('next', 'Следующий', G, 'next', 'side'),
  k('subs', 'Субтитры', G, 'cc', 'side'),
  k('audio', 'Дорожка', G, 'lang', 'side'),
]
export const UG_KEY = new Map(UG_KEYS.map((x) => [x.id, x]))
export const UG_OFF = new Set(UG_KEYS.filter((x) => x.off).map((x) => x.id))
/** Крестовина — кнопки бокса */
export const UG_DPAD = { up: 'dpad-up', down: 'dpad-down', left: 'dpad-left', right: 'dpad-right', ok: 'ok' } as const

const GROUP_TITLE: Record<UgGroup, string> = { keys: 'Кнопки', play: 'Плеер', side: 'Дорожки' }
const box = { x: 0, y: 0, w: 4, h: 4 }
export const UGOOS_SCREEN_DEF: PadDef = {
  page: UGOOS_SCREEN_PAGE,
  blocks: UG_GROUPS.map((id) => ({ id, title: GROUP_TITLE[id], cols: id === 'keys' ? 6 : 4, cell: 64, square: true, wide: box, mid: { w: 4, h: 4 } })),
  items: UG_KEYS.map((x): PadItemDef => ({ id: x.id, title: x.label, home: x.group, size: { w: 1, h: 1 } })),
  hidden: [...UG_OFF],
}

/** Раскладка владельца поверх набора; прежняя раскладка вкладки (блоки nav/btns/vol) не подходит — тогда по умолчанию */
export function ugResolved(pad: PadSaved | null | undefined): ResolvedPad {
  const ours = pad?.blocks?.every((b) => (UG_GROUPS as string[]).includes(b.id)) ? pad : null
  return resolvePad(UGOOS_SCREEN_DEF, ours)
}
export type UgLayout = { groups: Record<UgGroup, UgKeyDef[]>; hidden: UgKeyDef[]; addable: UgKeyDef[] }
export function ugLayout(pad: PadSaved | null | undefined): UgLayout {
  const r = ugResolved(pad)
  const of = (ids: string[]) => ids.map((id) => UG_KEY.get(id)).filter((x): x is UgKeyDef => Boolean(x))
  const groups = Object.fromEntries(UG_GROUPS.map((g) => [g, of(r.blocks.find((b) => b.id === g)?.items ?? [])])) as Record<UgGroup, UgKeyDef[]>
  const hidden = of(r.hidden)
  return { groups, hidden: hidden.filter((x) => !UG_OFF.has(x.id)), addable: hidden }
}
export const ugWithHidden = (pad: PadSaved | null | undefined, id: string, hideIt: boolean): PadSaved => {
  const r = ugResolved(pad)
  return toSaved(hideIt ? hide(r, id) : unhide(r, UGOOS_SCREEN_DEF, id))
}
export const ugWithAdded = (pad: PadSaved | null | undefined, id: string): PadSaved => toSaved(unhide(ugResolved(pad), UGOOS_SCREEN_DEF, id, 'keys'))
export const ugWithShift = (pad: PadSaved | null | undefined, id: string, dx: number): PadSaved => toSaved(shiftItem(ugResolved(pad), id, dx))
export const ugPlace = (pad: PadSaved | null | undefined, id: string) => {
  const p = placeOf(ugResolved(pad), id)
  return p ? { index: p.index, total: p.total } : undefined
}

/** Бокс для табло и ожидания питания: on — бодрствует, off — спит или не в сети; null — не знаем */
export function ugPower(st: Pick<UgoosStatus, 'online' | 'awake'> | undefined, error = false): 'on' | 'off' | null {
  if (!st || error) return null
  if (!st.online) return 'off'
  return st.awake == null ? null : st.awake ? 'on' : 'off'
}

/** «Питание» бокса: ключ POWER переключает — когда состояние известно, шлём явное SLEEP / WAKEUP (без промаха) */
export function ugPowerKey(cmd: string | null, power: 'on' | 'off' | null): string | null {
  if (cmd !== 'POWER' || power === null) return cmd
  return power === 'on' ? 'SLEEP' : 'WAKEUP'
}
