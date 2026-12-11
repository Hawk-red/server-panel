// Активный пункт бокового меню с параметрами адреса (вкладки «Пульта»: /media-control?tab=…). Без React — для тестов.
import { parseMediaTab } from './media-tabs'

/** Пункт url+search активен на href («/media-control?tab=marantz»). Для /media-control вкладка берётся как у самой
 *  страницы (parseMediaTab): без ?tab= — UNIVERSAL, старые значения (tv, receiver…) — их новые вкладки */
export function isSearchItemActive(href: string, url: string, search: Record<string, string>): boolean {
  const [path, query = ''] = href.split('?')
  if (path !== url) return false
  const have = new URLSearchParams(query)
  return Object.entries(search).every(([k, v]) => (url === '/media-control' && k === 'tab' ? parseMediaTab(have.get(k) ?? undefined) === v : have.get(k) === v))
}
