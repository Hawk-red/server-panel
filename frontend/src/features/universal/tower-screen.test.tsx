// Экран «TOWER»: проверки по исходнику (как у остальных вкладок «Пульта» — компонент не монтируется в node:test)
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./tower-screen.tsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('./tower-screen.css', import.meta.url), 'utf8')
const tab = readFileSync(new URL('./tower-tab.tsx', import.meta.url), 'utf8')

describe('экран TOWER', () => {
  it('вкладка рисует TowerScreen, без движка раскладки', () => {
    assert.match(tab, /<TowerScreen \/>/)
    assert.ok(!/PadPage/.test(tab))
  })

  it('история — из своей базы панели: metric + range, мини-графики одним запросом', () => {
    assert.match(src, /'\/tower\/history', \{ params: \{ metric, range \} \}/)
    assert.match(src, /'\/tower\/sparklines'/)
  })

  it('анимация: requestAnimationFrame, пауза при скрытой вкладке, уважение «уменьшить движение»', () => {
    assert.match(src, /requestAnimationFrame\(tick\)/)
    assert.match(src, /visibilitychange/)
    assert.match(src, /cancelAnimationFrame/)
    assert.match(src, /prefers-reduced-motion/)
  })

  it('скорость отправляется после отпускания пальца, в Smart — сначала Manual, с состоянием «ожидание»', () => {
    assert.match(src, /onPointerUp=\{onUp\}/)
    assert.ok(!/onPointerMove=\{[^}]*send\(/.test(src), 'на каждый шаг команда не уходит')
    assert.match(src, /if \(mode !== 'manual'\) \{\s*ok = await send\(\{ action: 'mode', value: 'manual' \}/)
    assert.match(src, /ожидание…/)
  })

  it('один экран без прокрутки: высота по видимой области, график сжимается первым', () => {
    assert.match(src, /useFitHeight\(ref\)/)
    assert.match(css, /\.tw-chart \{ flex: 1 1 0; min-height: 0;/)
    assert.match(css, /\.tw-hero \{ flex: none;/)
    assert.match(css, /\.tw-ctl \{ flex: none;/)
  })

  it('карточки квадратные, описание ≤ 2 строк без дефисов', () => {
    assert.match(css, /\.tw-m \{ aspect-ratio: 1;/)
    assert.match(css, /\.tw-m \.d \{[^}]*hyphens: none;[^}]*-webkit-line-clamp: 2;/)
  })

  it('бегунок без цифр и подписи зоны; над ним строка «ступень N/9 · поток»', () => {
    assert.ok(!/tw-tk|tw-zinfo/.test(src))
    assert.match(src, /className='tw-stage'/)
    assert.match(src, /stageLabel\(lvl\)/)
  })

  it('ось Y по данным с маркером пика', () => {
    assert.match(src, /yScale\(metric, ys\)/)
    assert.match(src, /▲ \{formatValue\(metric, g\.peakAt\.value\)\}/)
  })
})
