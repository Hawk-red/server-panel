import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applyOrder } from './layout-order.ts'
import { RECEIVER_BLOCKS, RECEIVER_GRID_BLOCKS, RECEIVER_GRID_SIZES, RECEIVER_LAYOUT_PAGE } from './receiver-layout.ts'
import { sidebarData } from '../components/layout/data/sidebar-data.ts'

const here = (p: string) => new URL(p, import.meta.url)

describe('вкладка «Marantz»: блоки', () => {
  it('порядок по умолчанию и уникальные id, допустимые серверу (a-z0-9-, до 40); «Громкости» нет', () => {
    assert.deepEqual(RECEIVER_BLOCKS.map((b) => b.id), ['inputs', 'modes', 'nav', 'quick', 'sound', 'fine', 'links'])
    assert.equal(new Set(RECEIVER_BLOCKS.map((b) => b.id)).size, RECEIVER_BLOCKS.length)
    for (const b of RECEIVER_BLOCKS) assert.match(b.id, /^[a-z0-9-]{1,40}$/)
  })
  it('блоков power и volume нет: 6 блоков сетки и блок ссылок последним', () => {
    assert.ok(!RECEIVER_BLOCKS.some((b) => (b.id as string) === 'power' || (b.id as string) === 'volume'))
    assert.deepEqual(RECEIVER_GRID_BLOCKS.map((b) => b.id), ['inputs', 'modes', 'nav', 'quick', 'sound', 'fine'])
    assert.equal(RECEIVER_BLOCKS.at(-1)?.id, 'links')
    assert.ok(!/id: 'power'/.test(readFileSync(here('../features/receiver/index.tsx'), 'utf8')))
  })
  it('сохранённый порядок с неизвестными id (power, volume) не ломается: они игнорируются, остальные на местах', () => {
    const r = applyOrder(RECEIVER_BLOCKS.map((b) => ({ id: b.id })), ['power', 'nav', 'volume', 'links']).map((b) => b.id)
    assert.deepEqual(r, ['nav', 'links', 'inputs', 'modes', 'quick', 'sound', 'fine'])
  })
  it('ключ порядка — marantz (на сервере layout.marantz) и проходит проверку имени страницы', () => {
    assert.equal(RECEIVER_LAYOUT_PAGE, 'marantz')
    assert.match(RECEIVER_LAYOUT_PAGE, /^[a-z0-9-]{1,30}$/)
  })
  it('код блоков с теми же id на месте, на сетке BlockGrid со своим ключом и размерами; вкладка Marantz включает «Изменить»', () => {
    const src = readFileSync(here('../features/receiver/index.tsx'), 'utf8')
    assert.match(src, /<BlockGrid page=\{RECEIVER_LAYOUT_PAGE\} blocks=\{blocks\} sizes=\{RECEIVER_GRID_SIZES\} \/>/)
    for (const b of RECEIVER_GRID_BLOCKS) assert.ok(src.includes(`id: '${b.id}'`), b.id)
    assert.deepEqual(Object.keys(RECEIVER_GRID_SIZES).sort(), RECEIVER_GRID_BLOCKS.map((b) => b.id).sort())
    assert.ok(!src.includes("id: 'volume'"))
    const hub = readFileSync(here('../features/media-hub/index.tsx'), 'utf8')
    assert.match(hub, /universal: UNIVERSAL_SCREEN_PAGE, marantz: RECEIVER_LAYOUT_PAGE/)
  })
})

describe('кнопка питания', () => {
  const src = readFileSync(here('../features/receiver/index.tsx'), 'utf8')
  it('диалога подтверждения выключения нет, PWSTANDBY уходит сразу', () => {
    assert.doesNotMatch(src, /ConfirmDialog|Выключить ресивер\?/)
    assert.match(src, /send\(on \? 'PWSTANDBY' : 'PWON'\)/)
  })
  it('красная только при подтверждённом standby, зелёная при включённом, иначе серая', () => {
    assert.match(src, /standby && 'bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500'/)
    assert.match(src, /on && 'bg-emerald-700/)
    assert.match(src, /!on && !standby && 'bg-muted/)
  })
  it('кнопка заблокирована, пока идёт любая команда, и без данных о питании', () => {
    assert.match(src, /disabled=\{\(!on && !standby\) \|\| pending !== null\}/)
  })
  it('подсказки: «Включить ресивер» в standby, «Выключить ресивер» при включённом', () => {
    assert.match(src, /on \? 'Выключить ресивер' : standby \? 'Включить ресивер'/)
  })
})

describe('главное меню: группа «Пульт» и «Медиа-серверы»', () => {
  const all = sidebarData.navGroups.flatMap((g) => g.items.map((i) => ({ group: g.title, i })))
  it('отдельного пункта «Ресивер» нет', () => {
    assert.ok(!all.some((x) => x.i.url === '/receiver' || x.i.title === 'Ресивер'))
  })
  it('группа «Пульт» сразу за «Главное»: семь вкладок /media-control?tab=… со значками, порядок — /layout/media-tabs', () => {
    const groups = sidebarData.navGroups.map((g) => g.title)
    assert.deepEqual(groups.slice(0, 3), ['Главное', 'Пульт', 'Сервисы'])
    const g = sidebarData.navGroups.find((x) => x.title === 'Пульт')!
    assert.equal(g.orderKey, 'media-tabs')
    assert.deepEqual(g.items.map((i) => [i.url, 'search' in i ? i.search?.tab : null, i.title]), [
      ['/media-control', 'universal', 'UNIVERSAL'],
      ['/media-control', 'marantz', 'MARANTZ'],
      ['/media-control', 'samsung', 'TV'],
      ['/media-control', 'ugoos', 'UGOOS'],
      ['/media-control', 'volume', 'VOLUME'],
      ['/media-control', 'deye', 'Deye'],
      ['/media-control', 'tower', 'TOWER'],
    ])
    for (const i of g.items) assert.ok(i.icon, i.title)
  })
  it('в «Сервисах» прежнего пункта «ПУЛЬТ» нет, первыми — «Медиа-серверы» (/media)', () => {
    const items = sidebarData.navGroups.find((g) => g.title === 'Сервисы')!.items
    assert.ok(!items.some((i) => i.url === '/media-control'))
    assert.equal(items[0].url, '/media')
    assert.equal(items[0].title, 'Медиа-серверы')
  })
  it('«Умный дом» на месте, сразу за ним «Home Assistant»', () => {
    const items = sidebarData.navGroups.find((g) => g.title === 'Сервисы')!.items
    const i = items.findIndex((x) => x.url === '/smarthome')
    assert.ok(i >= 0 && items[i].title === 'Умный дом')
    assert.equal(items[i + 1].url, '/homeassistant')
    assert.equal(items[i + 1].title, 'Home Assistant')
    assert.ok(items[i + 1].icon)
  })
  it('адреса пунктов (с параметрами) уникальны (меню не ломается дублем)', () => {
    const urls = all.map((x) => `${x.i.url}?${new URLSearchParams('search' in x.i ? x.i.search : {})}`)
    assert.equal(new Set(urls).size, urls.length)
  })
  it('страница серверов называется «Медиа-серверы», маршрут /media прежний', () => {
    assert.match(readFileSync(here('../features/media/index.tsx'), 'utf8'), /<Page title='Медиа-серверы'/)
    assert.match(readFileSync(here('../routes/_authenticated/media/index.tsx'), 'utf8'), /'\/_authenticated\/media\/'/)
  })
})

describe('редиректы старых адресов', () => {
  it('/receiver ведёт на /media-control с переносом вкладки, /media/remote — на «Marantz»', () => {
    const r = readFileSync(here('../routes/_authenticated/receiver/index.tsx'), 'utf8')
    assert.match(r, /redirect\(\{ to: '\/media-control', search: \{ tab: legacyReceiverTab\(search\.tab\) \}/)
    const old = readFileSync(here('../routes/_authenticated/media/remote.tsx'), 'utf8')
    assert.match(old, /to: '\/media-control', search: \{ tab: 'marantz' \}/)
    const tree = readFileSync(here('../routeTree.gen.ts'), 'utf8')
    assert.match(tree, /'\/_authenticated\/receiver\/'/)
    assert.match(tree, /'\/_authenticated\/media-control\/'/)
  })
  it('внутренних ссылок на /receiver и /media/remote не осталось', () => {
    for (const f of ['../features/media/index.tsx', '../features/receiver/index.tsx', '../features/media-hub/index.tsx', '../lib/palette.ts', '../components/layout/data/sidebar-data.ts']) {
      const t = readFileSync(here(f), 'utf8')
      assert.doesNotMatch(t, /media\/remote/, f)
      assert.doesNotMatch(t, /to: '\/receiver'|url: '\/receiver'|to='\/receiver'/, f)
    }
  })
})
