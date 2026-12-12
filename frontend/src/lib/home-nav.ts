// Боковое меню «как экран Домой» (чистая логика без React): id разделов, цвета значков, короткие подписи,
// какие разделы на рейке, а какие в папке «Ещё». Хранится общим механизмом порядка страниц: /api/layout/sidebar —
// список id, где всё до маркера «more» — на рейке (по порядку), после — в «Ещё». Одинаково на iPad, телефоне и десктопе.
// Новые разделы (которых нет в сохранённом списке) попадают в «Ещё»; пустой список — вид по умолчанию.
import { applyOrder } from './layout-order'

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
