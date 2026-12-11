// Меню «как экран Домой»: id разделов, вид по умолчанию (половина разделов на рейке), сохранённое с защитой от мусора,
// перенос в «Ещё» и обратно, сохранение вида по умолчанию пустым списком.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_VISIBLE, encodeNav, MORE, moveNav, NAV_STYLE, navId, resolveNav } from './home-nav.ts'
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
    assert.deepEqual(r.visible.slice(0, 5), ['tab-universal', 'tab-samsung', 'tab-marantz', 'tab-ugoos', 'tab-volume'])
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

describe('меню: компонент', () => {
  const src = readFileSync(new URL('../components/layout/home-nav.tsx', import.meta.url), 'utf8')
  const css = readFileSync(new URL('../styles/index.css', import.meta.url), 'utf8')
  it('долгое нажатие включает правку, «Готово» сохраняет в /layout/sidebar, «Сбросить» возвращает вид по умолчанию', () => {
    assert.match(src, /LONG_PRESS_MS/)
    assert.match(src, /api\.put<[^>]*>\(`\/layout\/\$\{NAV_LAYOUT_PAGE\}`/)
    assert.match(src, /Сбросить/)
    assert.match(src, /Готово/)
  })
  it('анимации только при разрешённом движении (prefers-reduced-motion), нажатие — проседание с пружиной и вибрация', () => {
    assert.match(src, /motion-safe:animate-\[nav-wiggle/)
    assert.match(src, /group-active\/tile:scale-\[0\.92\]/)
    assert.match(src, /buzz\(\)/)
    assert.match(css, /@keyframes nav-wiggle/)
    assert.match(css, /@keyframes nav-glow/)
  })
  it('«−/+» срабатывает, только если касание началось на кружке, и не после перетаскивания (подстройка касания)', () => {
    assert.match(src, /onPointerDown=\{\(e\) => \(down\.current = \{ x: e\.clientX, y: e\.clientY \}\)\}/)
    assert.match(src, /if \(dragged\(\)\) return/)
    assert.match(src, /d\.x < r\.left - 4/)
    assert.ok(!/onPointerDown=\{\(e\) => e\.stopPropagation\(\)\}/.test(src), 'перетаскивать можно и за кружок')
  })
  it('вход в правку прокручивает меню к началу (кнопка «Изменить меню» — внизу)', () => {
    assert.match(src, /scroller\.scrollTop = 0/)
  })
})
