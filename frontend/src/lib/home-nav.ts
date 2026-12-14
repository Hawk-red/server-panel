// Боковое меню (чистая логика без React): id разделов, цвета значков, короткие подписи; группы, порядок и скрытые
// (меню по группам — ниже, «меню по группам»). Прежний формат — какие разделы на рейке, а какие в папке «Ещё» — остался
// для переноса сохранённого владельцем. Хранится общим механизмом порядка страниц: /api/layout/sidebar —
// список id, где всё до маркера «more» — на рейке (по порядку), после — в «Ещё». Одинаково на iPad, телефоне и десктопе.
// Новые разделы (которых нет в сохранённом списке) попадают в «Ещё»; пустой список — вид по умолчанию.
import { applyOrder, moveItem } from './layout-order'

export const NAV_LAYOUT_PAGE = 'sidebar'
export const MORE = 'more'

/** id раздела: вкладки «Пульта» — tab-<вкладка>, «Обзор» — overview, остальные — адрес без «/» */
export const navId = (item: { id?: string; url: string }) => (item.id ? `tab-${item.id}` : item.url === '/' ? 'overview' : item.url.slice(1).replace(/[^a-z0-9-]/g, '-'))

// На рейке по умолчанию — «Пульт» и самые частые разделы; остальное в «Ещё». Без подписей значок с шагом 50 px:
// на iPad 11″ (окно 1194×810…834, рейка с 104 px) без прокрутки помещается 14 значков — 13 разделов и «Ещё»
export const DEFAULT_VISIBLE = ['tab-universal', 'tab-marantz', 'tab-samsung', 'tab-ugoos', 'tab-volume', 'tab-deye', 'tab-tower', 'overview', 'smarthome', 'media', 'torrents', 'system', 'docker']

// Цвет контурного значка: from — в тёмной теме (светлее), to — в светлой (темнее, контраст на белом); подпись — во всплывающей подсказке
export const NAV_STYLE: Record<string, { from: string; to: string; short: string }> = {
  'tab-universal': { from: '#ff9f0a', to: '#ff2d55', short: 'Universal' },
  'tab-samsung': { from: '#409cff', to: '#0040dd', short: 'TV' },
  'tab-marantz': { from: '#d9a86c', to: '#8a5a2b', short: 'Marantz' },
  'tab-ugoos': { from: '#3ddc84', to: '#0b7a3e', short: 'Ugoos' },
  'tab-volume': { from: '#c77dff', to: '#6a1fd1', short: 'Volume' },
  'tab-deye': { from: '#ffd60a', to: '#c77700', short: 'Deye' },
  'tab-tower': { from: '#5ee0d0', to: '#0f8a7e', short: 'TOWER' },
  overview: { from: '#7d7aff', to: '#3634a3', short: 'Обзор' },
  system: { from: '#64d2ff', to: '#0a6cff', short: 'Система' },
  disks: { from: '#ffd60a', to: '#ff8a00', short: 'Диски' },
  updates: { from: '#4cd964', to: '#1f8a3a', short: 'Обновления' },
  backups: { from: '#bf5af2', to: '#7a2ea8', short: 'Бэкапы' },
  git: { from: '#ff9f0a', to: '#e0452b', short: 'Git' },
  notifications: { from: '#ff6961', to: '#d70015', short: 'Уведомления' },
  media: { from: '#ff5e8a', to: '#c2185b', short: 'Медиа' },
  smarthome: { from: '#ffd84d', to: '#f59e0b', short: 'Умный дом' },
  homeassistant: { from: '#5bc8f5', to: '#0277bd', short: 'Home Assist.' },
  torrents: { from: '#34d399', to: '#047857', short: 'Торренты' },
  adguard: { from: '#6ee7b7', to: '#0f766e', short: 'AdGuard' },
  docker: { from: '#38bdf8', to: '#1d4ed8', short: 'Docker' },
  ai: { from: '#f0abfc', to: '#7c3aed', short: 'AI' },
  sites: { from: '#5ac8fa', to: '#5856d6', short: 'Сайты' },
  telegram: { from: '#4fc3f7', to: '#1e88e5', short: 'Telegram' },
  internet: { from: '#22d3ee', to: '#0369a1', short: 'Интернет' },
  wireless: { from: '#818cf8', to: '#4338ca', short: 'Беспров.' },
  access: { from: '#fbbf24', to: '#b45309', short: 'SSH' },
  security: { from: '#4ade80', to: '#166534', short: 'Защита' },
  network: { from: '#a78bfa', to: '#6d28d9', short: 'Сеть' },
  audit: { from: '#a1a1aa', to: '#52525b', short: 'Журнал' },
}
const FALLBACK = { from: '#a1a1aa', to: '#52525b' }
export const navStyle = (id: string, title: string) => NAV_STYLE[id] ?? { ...FALLBACK, short: title }

export type NavSplit = { visible: string[]; more: string[] }

/**
 * Что на рейке и что в «Ещё». all — все разделы в порядке меню; saved — /layout/sidebar; mediaOrder — прежний порядок
 * вкладок «Пульта» (/layout/media-tabs), он задаёт их порядок в виде по умолчанию.
 */
export function resolveNav(all: string[], saved: string[], mediaOrder: string[] = []): NavSplit {
  const known = new Set(all)
  const cut = saved.indexOf(MORE)
  if (saved.length > 0 && cut >= 0) {
    const visible = saved.slice(0, cut).filter((id, i, a) => known.has(id) && a.indexOf(id) === i)
    const more = saved.slice(cut + 1).filter((id, i, a) => known.has(id) && !visible.includes(id) && a.indexOf(id) === i)
    const placed = new Set([...visible, ...more])
    return { visible, more: [...more, ...all.filter((id) => !placed.has(id))] }
  }
  const tabs = applyOrder(
    all.filter((id) => id.startsWith('tab-')).map((id) => ({ id })),
    mediaOrder.map((t) => `tab-${t}`)
  ).map((t) => t.id)
  const rest = DEFAULT_VISIBLE.filter((id) => known.has(id) && !id.startsWith('tab-'))
  const visible = [...tabs.filter((id) => DEFAULT_VISIBLE.includes(id)), ...rest]
  return { visible, more: all.filter((id) => !visible.includes(id)) }
}

/** Для сохранения: совпадает с видом по умолчанию — пустой список (тогда новые значения по умолчанию подхватятся сами) */
export function encodeNav(split: NavSplit, all: string[], mediaOrder: string[] = []): string[] {
  const d = resolveNav(all, [], mediaOrder)
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
  return same(split.visible, d.visible) && same(split.more, d.more) ? [] : [...split.visible, MORE, ...split.more]
}

/** Перенос раздела: на рейку (в конец) или в «Ещё» (в начало, чтобы был на виду при открытии папки) */
export function moveNav(split: NavSplit, id: string, to: 'visible' | 'more'): NavSplit {
  const visible = split.visible.filter((x) => x !== id)
  const more = split.more.filter((x) => x !== id)
  return to === 'visible' ? { visible: [...visible, id], more } : { visible, more: [id, ...more] }
}

/* ---------- меню по группам (с 2026-12-14): столбец строк, подгруппы со сворачиванием ----------
   Хранится в /api/nav-menu (ключ nav.menu): { v: 2, groups: [{ id, title, items }], hidden }. Пока его не сохраняли —
   переносится прежний /layout/sidebar: «Ещё» → скрытые, порядок рейки — порядок внутри групп. Скрытые — папка «Ещё»
   внизу меню (свёрнута по умолчанию), из неё разделы так же открываются. */

export type NavGroup = { id: string; title: string; items: string[] }
export type Menu = { groups: NavGroup[]; hidden: string[] }
export type StoredMenu = { v: 2; groups?: NavGroup[]; hidden?: string[] }
/** id «контейнера» скрытых разделов (в перетаскивании и в состоянии свёрнутости) */
export const HIDDEN = 'hidden'
export const HIDDEN_TITLE = 'Ещё'

// Группы по умолчанию. «Пульт» — все вкладки /media-control (порядок — /layout/media-tabs); раздел, которого здесь
// нет (новый), попадает в «Прочее»
export const DEFAULT_GROUPS: NavGroup[] = [
  { id: 'pult', title: 'Пульт', items: [] },
  { id: 'media', title: 'Медиа', items: ['media', 'torrents'] },
  { id: 'server', title: 'Сервер', items: ['overview', 'system', 'disks', 'docker', 'updates', 'backups', 'git', 'sites'] },
  { id: 'net', title: 'Сеть', items: ['internet', 'wireless', 'network', 'adguard'] },
  { id: 'security', title: 'Безопасность и доступ', items: ['access', 'security', 'audit'] },
  { id: 'misc', title: 'Прочее', items: ['smarthome', 'homeassistant', 'notifications', 'telegram', 'ai'] },
]
const MISC = 'misc'

/** Группа раздела по умолчанию (туда он возвращается из «Ещё» переключателем) */
export const homeGroup = (id: string) => (id.startsWith('tab-') ? 'pult' : (DEFAULT_GROUPS.find((g) => g.items.includes(id))?.id ?? MISC))

export function defaultMenu(all: string[], mediaOrder: string[] = []): Menu {
  const tabs = applyOrder(
    all.filter((id) => id.startsWith('tab-')).map((id) => ({ id })),
    mediaOrder.map((t) => `tab-${t}`)
  ).map((t) => t.id)
  const known = new Set(all)
  const groups = DEFAULT_GROUPS.map((g) => ({ ...g, items: g.id === 'pult' ? tabs : g.items.filter((id) => known.has(id)) }))
  const placed = new Set(groups.flatMap((g) => g.items))
  const misc = groups.find((g) => g.id === MISC)!
  misc.items.push(...all.filter((id) => !placed.has(id)))
  return { groups, hidden: [] }
}

/** Новые разделы (нет нигде) — в конец своей группы по умолчанию, если её нет — в последнюю */
function placeNew(m: Menu, all: string[]): Menu {
  const placed = new Set([...m.groups.flatMap((g) => g.items), ...m.hidden])
  const groups = m.groups.map((g) => ({ ...g, items: [...g.items] }))
  for (const id of all) {
    if (placed.has(id)) continue
    const g = groups.find((x) => x.id === homeGroup(id)) ?? groups[groups.length - 1]
    g.items.push(id)
  }
  return { groups, hidden: m.hidden }
}

/**
 * Меню для показа. all — все разделы; stored — /api/nav-menu (null — ещё не сохраняли); oldSaved — прежний
 * /layout/sidebar (рейка, маркер «more», «Ещё»); mediaOrder — /layout/media-tabs.
 */
export function resolveMenu(all: string[], stored: StoredMenu | null | undefined, oldSaved: string[] = [], mediaOrder: string[] = []): Menu {
  const known = new Set(all)
  if (stored?.groups?.length) {
    const seen = new Set<string>()
    const keep = (ids: string[] = []) => ids.filter((id) => known.has(id) && !seen.has(id) && (seen.add(id), true))
    const ids = new Set<string>()
    const groups = stored.groups
      .filter((g) => g.id && !ids.has(g.id) && g.id !== HIDDEN && (ids.add(g.id), true))
      .map((g) => ({ id: g.id, title: g.title.trim() || DEFAULT_GROUPS.find((d) => d.id === g.id)?.title || 'Группа', items: keep(g.items) }))
    return placeNew({ groups, hidden: keep(stored.hidden) }, all)
  }
  const def = defaultMenu(all, mediaOrder)
  // Перенос прежнего меню (рейка/«Ещё»): только если новое ещё не сохраняли (сброс сохраняет { v: 2 })
  if (!stored && oldSaved.includes(MORE)) {
    const old = resolveNav(all, oldSaved, mediaOrder)
    const rank = new Map(old.visible.map((id, i) => [id, i]))
    const hidden = new Set(old.more)
    const groups = def.groups.map((g) => ({
      ...g,
      items: g.items.filter((id) => !hidden.has(id)).sort((a, b) => (rank.get(a) ?? 1e3) - (rank.get(b) ?? 1e3)),
    }))
    return { groups, hidden: old.more }
  }
  return def
}

const sameMenu = (a: Menu, b: Menu) => JSON.stringify(a) === JSON.stringify(b)

/** Для сохранения: совпадает с видом по умолчанию — { v: 2 } (новые значения по умолчанию подхватятся сами) */
export function encodeMenu(m: Menu, all: string[], mediaOrder: string[] = []): StoredMenu {
  return sameMenu(m, defaultMenu(all, mediaOrder)) ? { v: 2 } : { v: 2, groups: m.groups, hidden: m.hidden }
}

/** Где лежит раздел: id группы или HIDDEN; undefined — нигде */
export function containerOf(m: Menu, id: string): string | undefined {
  if (m.hidden.includes(id)) return HIDDEN
  return m.groups.find((g) => g.items.includes(id))?.id
}

const itemsOf = (m: Menu, c: string) => (c === HIDDEN ? m.hidden : m.groups.find((g) => g.id === c)?.items)

/** Переставить раздел в контейнер (группу или HIDDEN) на место index (за пределами — в конец) */
export function moveTo(m: Menu, id: string, to: string, index = Infinity): Menu {
  if (!itemsOf(m, to)) return m
  const strip = (ids: string[]) => ids.filter((x) => x !== id)
  const insert = (ids: string[]) => {
    const out = strip(ids)
    out.splice(Math.max(0, Math.min(index, out.length)), 0, id)
    return out
  }
  return {
    groups: m.groups.map((g) => ({ ...g, items: g.id === to ? insert(g.items) : strip(g.items) })),
    hidden: to === HIDDEN ? insert(m.hidden) : strip(m.hidden),
  }
}

/** Переключатель «показывать в меню»: скрыть — в конец «Ещё»; показать — в конец своей группы (или первой) */
export function setShown(m: Menu, id: string, shown: boolean): Menu {
  if (!shown) return moveTo(m, id, HIDDEN)
  if (!m.hidden.includes(id)) return m
  const home = m.groups.find((g) => g.id === homeGroup(id)) ?? m.groups[0]
  return home ? moveTo(m, id, home.id) : m
}

export function moveGroup(m: Menu, from: number, to: number): Menu {
  return { ...m, groups: moveItem(m.groups, from, to) }
}

export const NAV_GROUP_TITLE_MAX = 40
/** Переименовать группу; пустое название — прежнее */
export function renameGroup(m: Menu, id: string, title: string): Menu {
  // eslint-disable-next-line no-control-regex -- убрать управляющие символы (сервер их не примет)
  const t = title.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, NAV_GROUP_TITLE_MAX)
  return t ? { ...m, groups: m.groups.map((g) => (g.id === id ? { ...g, title: t } : g)) } : m
}

/* ---------- свёрнутые группы: на каждом устройстве свои (localStorage), «Ещё» по умолчанию свёрнута ---------- */
export const NAV_COLLAPSED_KEY = 'nav.collapsed'
export type Collapsed = Record<string, boolean>
export function parseCollapsed(raw: string | null): Collapsed {
  try {
    const v = raw ? JSON.parse(raw) : {}
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => typeof x === 'boolean' && /^[a-z0-9-]{1,40}$/.test(k))) as Collapsed
  } catch {
    return {}
  }
}
export const isCollapsed = (c: Collapsed, id: string) => c[id] ?? id === HIDDEN
