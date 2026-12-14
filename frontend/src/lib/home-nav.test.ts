// Боковое меню: id разделов; прежний формат (рейка/«Ещё») — для переноса; группы по умолчанию, перенос старого
// сохранённого, защита от мусора, перестановки внутри и между группами, скрытие, группы, свёрнутость.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEFAULT_GROUPS,
  DEFAULT_VISIBLE,
  defaultMenu,
  encodeMenu,
  encodeNav,
  HIDDEN,
  homeGroup,
  isCollapsed,
  MORE,
  moveGroup,
  moveNav,
  moveTo,
  NAV_STYLE,
  navId,
  parseCollapsed,
  renameGroup,
  resolveMenu,
  resolveNav,
  setShown,
} from './home-nav.ts'
import { sidebarData } from '../components/layout/data/sidebar-data.ts'

const items = sidebarData.navGroups.flatMap((g) => g.items) as { id?: string; url: string; title: string }[]
const all = items.map(navId)

describe('меню: разделы', () => {
  it('у каждого раздела свой id (как требует сервер), цвет и короткая подпись', () => {
    assert.equal(new Set(all).size, all.length)
    for (const id of all) {
      assert.match(id, /^[a-z0-9-]{1,40}$/)
      assert.ok(NAV_STYLE[id], id)
      assert.ok(NAV_STYLE[id].short.length <= 12, id)
    }
    assert.equal(navId({ url: '/' }), 'overview')
    assert.equal(navId({ id: 'marantz', url: '/media-control' }), 'tab-marantz')
    // весь список с маркером помещается в ограничение сервера (60)
    assert.ok(all.length + 1 <= 60)
  })
  it('цвета подложек различаются', () => {
    const pairs = Object.values(NAV_STYLE).map((s) => `${s.from}${s.to}`)
    assert.equal(new Set(pairs).size, pairs.length)
  })
})

describe('меню: что на рейке', () => {
  it('по умолчанию — «Пульт» (5 вкладок) и частые разделы, примерно половина; остальное в «Ещё» в порядке меню', () => {
    const r = resolveNav(all, [])
    assert.deepEqual(r.visible, DEFAULT_VISIBLE)
    assert.ok(r.visible.length <= Math.ceil(all.length / 2), `${r.visible.length} из ${all.length}`)
    assert.deepEqual(r.visible.slice(0, 5), ['tab-universal', 'tab-marantz', 'tab-samsung', 'tab-ugoos', 'tab-volume'])
    assert.deepEqual([...r.visible, ...r.more].sort(), [...all].sort())
    assert.deepEqual(r.more, all.filter((id) => !DEFAULT_VISIBLE.includes(id)))
  })
  it('прежний порядок вкладок «Пульта» (media-tabs) сохраняется в виде по умолчанию', () => {
    assert.deepEqual(resolveNav(all, [], ['volume', 'marantz']).visible.slice(0, 5), ['tab-volume', 'tab-marantz', 'tab-universal', 'tab-samsung', 'tab-ugoos'])
  })
  it('сохранённое: рейка до маркера, «Ещё» после; мусор и повторы отброшены, новые разделы — в «Ещё»', () => {
    const r = resolveNav(all, ['docker', 'zzz', 'tab-marantz', 'docker', MORE, 'git', 'tab-marantz', 'old'])
    assert.deepEqual(r.visible, ['docker', 'tab-marantz'])
    assert.equal(r.more[0], 'git')
    assert.deepEqual([...r.visible, ...r.more].sort(), [...all].sort())
  })
  it('список без маркера (испорчен) — вид по умолчанию', () => {
    assert.deepEqual(resolveNav(all, ['docker']).visible, DEFAULT_VISIBLE)
  })
})

describe('меню: правка', () => {
  it('убрать в «Ещё» — в начало папки; вернуть — в конец рейки', () => {
    const d = resolveNav(all, [])
    const a = moveNav(d, 'docker', 'more')
    assert.ok(!a.visible.includes('docker'))
    assert.equal(a.more[0], 'docker')
    const b = moveNav(a, 'git', 'visible')
    assert.equal(b.visible.at(-1), 'git')
    assert.ok(!b.more.includes('git'))
  })
  it('вид по умолчанию сохраняется пустым списком («Сбросить»), изменённый — с маркером', () => {
    const d = resolveNav(all, [])
    assert.deepEqual(encodeNav(d, all), [])
    const enc = encodeNav(moveNav(d, 'docker', 'more'), all)
    assert.equal(enc.indexOf(MORE), DEFAULT_VISIBLE.length - 1)
    assert.deepEqual(resolveNav(all, enc), moveNav(d, 'docker', 'more'))
  })
})

const flat = (m: { groups: { items: string[] }[]; hidden: string[] }) => [...m.groups.flatMap((g) => g.items), ...m.hidden]

describe('меню по группам: вид по умолчанию', () => {
  it('Пульт первым, все разделы ровно по разу, ничего не скрыто', () => {
    const m = defaultMenu(all)
    assert.deepEqual(m.groups.map((g) => g.title), ['Пульт', 'Медиа', 'Сервер', 'Сеть', 'Безопасность и доступ', 'Прочее'])
    assert.deepEqual(m.groups[0].items, ['tab-universal', 'tab-marantz', 'tab-samsung', 'tab-ugoos', 'tab-volume', 'tab-deye', 'tab-tower'])
    assert.deepEqual(flat(m).sort(), [...all].sort())
    assert.deepEqual(m.hidden, [])
  })
  it('каждый раздел, кроме вкладок Пульта, явно в одной из групп (не в «Прочее» случайно)', () => {
    const listed = DEFAULT_GROUPS.flatMap((g) => g.items)
    for (const id of all) if (!id.startsWith('tab-')) assert.ok(listed.includes(id), id)
    assert.equal(new Set(listed).size, listed.length)
  })
  it('порядок вкладок Пульта — из /layout/media-tabs', () => {
    assert.deepEqual(defaultMenu(all, ['volume', 'marantz']).groups[0].items.slice(0, 3), ['tab-volume', 'tab-marantz', 'tab-universal'])
  })
  it('без сохранённого и без прежнего — вид по умолчанию; { v: 2 } (сброс) — тоже, прежний не переносится', () => {
    assert.deepEqual(resolveMenu(all, null), defaultMenu(all))
    assert.deepEqual(resolveMenu(all, { v: 2 }, ['docker', MORE, 'git']), defaultMenu(all))
  })
})

describe('меню по группам: перенос прежнего меню (layout.sidebar)', () => {
  it('«Ещё» → скрытые, порядок рейки — порядок внутри групп', () => {
    const old = ['docker', 'system', 'tab-volume', 'tab-universal', MORE, 'git', 'overview']
    const m = resolveMenu(all, null, old)
    const o = resolveNav(all, old)
    assert.deepEqual(m.hidden, o.more)
    const server = m.groups.find((g) => g.id === 'server')!
    assert.deepEqual(server.items, ['docker', 'system'])
    assert.deepEqual(m.groups[0].items, ['tab-volume', 'tab-universal'])
    assert.deepEqual(flat(m).sort(), [...all].sort())
  })
  it('прежний вид по умолчанию (пустой список) не переносится — новый вид по умолчанию', () => {
    assert.deepEqual(resolveMenu(all, null, []), defaultMenu(all))
  })
})

describe('меню по группам: сохранённое', () => {
  const saved = {
    v: 2 as const,
    groups: [
      { id: 'server', title: 'Мой сервер', items: ['docker', 'zzz', 'tab-deye', 'docker'] },
      { id: 'pult', title: '  ', items: ['tab-universal'] },
      { id: 'server', title: 'повтор', items: ['git'] },
    ],
    hidden: ['tab-deye', 'audit'],
  }
  it('мусор и повторы отброшены, пустое название — по умолчанию, новые разделы — в свою группу или в последнюю', () => {
    const m = resolveMenu(all, saved)
    assert.deepEqual(m.groups.map((g) => g.id), ['server', 'pult'])
    assert.equal(m.groups[0].title, 'Мой сервер')
    assert.equal(m.groups[1].title, 'Пульт')
    assert.deepEqual(m.groups[0].items.slice(0, 2), ['docker', 'tab-deye'])
    assert.deepEqual(m.hidden, ['audit'])
    assert.ok(m.groups[1].items.includes('tab-tower'), 'вкладка — в Пульт')
    assert.ok(m.groups[0].items.includes('git'), 'git — в Сервер')
    assert.ok(m.groups[1].items.includes('internet'), 'группы «Сеть» нет — в последнюю (здесь Пульт)')
    assert.deepEqual(flat(m).sort(), [...all].sort())
  })
  it('сохранение: вид по умолчанию — { v: 2 }, изменённый — целиком, и читается обратно тем же', () => {
    const d = defaultMenu(all)
    assert.deepEqual(encodeMenu(d, all), { v: 2 })
    const m = moveTo(d, 'docker', 'pult', 0)
    const enc = encodeMenu(m, all)
    assert.equal(enc.groups?.[0].items[0], 'docker')
    assert.deepEqual(resolveMenu(all, enc), m)
  })
})

describe('меню по группам: правка', () => {
  const d = defaultMenu(all)
  it('перестановка внутри группы и в другую группу', () => {
    const a = moveTo(d, 'tab-volume', 'pult', 0)
    assert.equal(a.groups[0].items[0], 'tab-volume')
    assert.equal(a.groups[0].items.length, d.groups[0].items.length)
    const b = moveTo(d, 'docker', 'media', 1)
    assert.deepEqual(b.groups.find((g) => g.id === 'media')!.items, ['media', 'docker', 'torrents'])
    assert.ok(!b.groups.find((g) => g.id === 'server')!.items.includes('docker'))
    assert.deepEqual(flat(b).sort(), [...all].sort())
    assert.equal(moveTo(d, 'docker', 'nope'), d)
  })
  it('скрыть — в конец «Ещё», показать — в конец своей группы', () => {
    const h = setShown(d, 'docker', false)
    assert.deepEqual(h.hidden, ['docker'])
    const s = setShown(moveTo(h, 'git', HIDDEN), 'docker', true)
    assert.equal(s.groups.find((g) => g.id === 'server')!.items.at(-1), 'docker')
    assert.deepEqual(s.hidden, ['git'])
    assert.equal(homeGroup('tab-new'), 'pult')
    assert.equal(homeGroup('unknown'), 'misc')
  })
  it('группы переставляются и переименовываются (без управляющих символов и <>, пустое — не меняется)', () => {
    const g = moveGroup(d, 0, 2)
    assert.deepEqual(g.groups.map((x) => x.id).slice(0, 3), ['media', 'server', 'pult'])
    assert.equal(renameGroup(d, 'net', '  Сеть <дома>\n ').groups.find((x) => x.id === 'net')!.title, 'Сеть дома')
    assert.equal(renameGroup(d, 'net', '   '), d)
  })
})

describe('меню по группам: свёрнутые группы', () => {
  it('по умолчанию раскрыты, «Ещё» свёрнута; мусор в localStorage игнорируется', () => {
    assert.equal(isCollapsed({}, 'pult'), false)
    assert.equal(isCollapsed({}, HIDDEN), true)
    assert.equal(isCollapsed({ hidden: false }, HIDDEN), false)
    assert.deepEqual(parseCollapsed('{"pult":true,"x y":true,"net":1}'), { pult: true })
    assert.deepEqual(parseCollapsed('не json'), {})
    assert.deepEqual(parseCollapsed('[1]'), {})
    assert.deepEqual(parseCollapsed(null), {})
  })
})

describe('меню: компонент', () => {
  const src = readFileSync(new URL('../components/layout/home-nav.tsx', import.meta.url), 'utf8')
  const side = readFileSync(new URL('../components/layout/app-sidebar.tsx', import.meta.url), 'utf8')
  it('долгое нажатие включает правку, «Готово» сохраняет в /nav-menu, «Сбросить» — вид по умолчанию', () => {
    assert.match(src, /LONG_PRESS_MS/)
    assert.match(src, /api\.put<[^>]*>\('\/nav-menu'/)
    assert.match(src, /Сбросить/)
    assert.match(src, /Готово/)
    assert.match(src, /reset: \(\) => setDraft\(defaultMenu\(/)
  })
  it('список строк, без сетки значков и без кружков «−/+»', () => {
    assert.ok(!/grid-cols-4/.test(src))
    assert.ok(!/<Minus|<Plus/.test(src))
    assert.match(src, /min-h-\[44px\]/)
  })
  it('перетаскивание за ⋮⋮: мышь и палец с задержкой, без PointerSensor (он перехватывал прокрутку)', () => {
    assert.match(src, /TouchSensor, \{ activationConstraint: \{ delay: 150, tolerance: 8 \} \}/)
    assert.match(src, /setActivatorNodeRef/)
    assert.ok(!/PointerSensor/.test(src))
  })
  it('свёрнутость — в localStorage, группа с открытым разделом раскрывается', () => {
    assert.match(src, /localStorage\.setItem\(NAV_COLLAPSED_KEY/)
    assert.match(src, /if \(activeGroup && isCollapsed\(collapsed, activeGroup\)\) setCollapsed\(activeGroup, false\)/)
  })
  it('в правке «Изменить меню» внизу пропадает (одна «Готово» — вверху); вход прокручивает меню к началу', () => {
    assert.match(src, /if \(editing\) return null/)
    assert.match(side, /<SidebarMenuItem className='empty:hidden'>\s*<HomeNavEditButton/)
    assert.match(src, /scroller\.scrollTop = 0/)
  })
})
