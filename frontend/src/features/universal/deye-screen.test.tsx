import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./deye-screen.tsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('./deye-screen.css', import.meta.url), 'utf8')
const tab = readFileSync(new URL('./deye-tab.tsx', import.meta.url), 'utf8')
const hub = readFileSync(new URL('../media-hub/index.tsx', import.meta.url), 'utf8')

describe('экран Deye (макет владельца, 2026-12-17)', () => {
  it('вкладка — фиксированный экран, без движка раскладки', () => {
    assert.match(tab, /<DeyeScreen \/>/)
    assert.ok(!/import .*PadPage/.test(tab))
    assert.ok(!/deye: 'deye'/.test(hub), 'Deye убран из LAYOUT_PAGE')
  })
  it('iPad — контейнер ≥ 820 px: 4 карточки, график, «по дням» на всю ширину', () => {
    assert.match(css, /container-type: inline-size; container-name: dyapp;/)
    assert.match(css, /@container dyapp \(min-width: 820px\)/)
    assert.match(css, /grid-template-areas: "k k k k" "c c c c" "d d d d"/)
  })
  it('данные: текущие — как раньше (3 с / 10 с), статистика — раз в минуту', () => {
    assert.match(src, /'\/deye\/status'\)\)\.data, refetchInterval: 3000/)
    assert.match(src, /'\/deye\/grid'\)\)\.data, refetchInterval: 10_000/)
    assert.match(src, /'\/deye\/stats'[\s\S]*?refetchInterval: MINUTE/)
  })
  it('без анимаций: нет requestAnimationFrame и keyframes', () => {
    assert.ok(!/requestAnimationFrame/.test(src))
    assert.ok(!/@keyframes/.test(css))
  })
  it('своя кнопка меню вместо плавающей', () => {
    assert.match(src, /onClick=\{toggleSidebar\}/)
    assert.match(css, /html\[data-deye-screen\] \[data-mobile-menu\] \{ display: none; \}/)
  })
  it('пики выше шкалы помечаются «▲», подсказка — с несглаженным значением', () => {
    assert.match(src, /▲\{fW\(p\.val\)\}/)
    assert.match(src, /средн\. <b>\{fW\(g\.raw\[i\]\)\}<\/b> · пик <b>\{fW\(g\.pk\[i\]\)\}<\/b>/)
    assert.match(src, /peakMarkers\(pk, top, vis\)/)
  })
  it('iPad: меню сворачивается само, если не хватает ширины (Deye — 840, TOWER — 520)', () => {
    assert.match(src, /useAutoCollapseSidebar\(ref, IPAD_MIN_WIDTH\)/)
    assert.match(src, /const IPAD_MIN_WIDTH = 840/)
    const tower = readFileSync(new URL('./tower-screen.tsx', import.meta.url), 'utf8')
    assert.match(tower, /useAutoCollapseSidebar\(ref, 520\)/)
  })
})
