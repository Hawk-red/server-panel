/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Рендер регулятора громкости на мок-данных (без браузера): три вида («Крутилка», «Пульт», «Капсула»),
// переключатель, шкала обычными числами с тапом по значению для Mute, достижимость потолка,
// отсутствие CSS-переходов у положения и неактивное состояние.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { levelOf, VOLUME_SKINS, type VolumeSkin } from '@/lib/volume-drag'
import { VolumeKnob } from './volume-control/volume-knob.tsx'
import { DjSkin, LadderSkin } from './volume-control/skins.tsx'
import { VOLUME_HIGH, VOLUME_MUTED, VOLUME_OFF, VOLUME_ON } from './volume-control/volume-mock.ts'

const noop = () => {}
type St = typeof VOLUME_ON
const html = (over: { st?: St; skin?: VolumeSkin; onSkin?: ((s: VolumeSkin) => void) | undefined; compact?: boolean } = {}) => {
  const st = over.st ?? VOLUME_ON
  const disabled = st.power !== 'ON' || st.volume === null
  return renderToStaticMarkup(
    <VolumeKnob
      value={st.volume}
      max={st.maxVolume}
      mute={st.mute === true}
      disabled={disabled}
      reason={disabled ? 'Ресивер выключен — громкость недоступна' : null}
      skin={over.skin ?? 'knob'}
      onSkin={'onSkin' in over ? over.onSkin : noop}
      onSend={noop}
      onMute={noop}
      compact={over.compact}
    />,
  )
}
const count = (h: string, re: RegExp) => (h.match(re) ?? []).length

describe('регулятор громкости: рендер', () => {
  it('«Крутилка»: диск, дуга делений в три цвета, стрелка по значению и 4 подписи числами', () => {
    const h = html({ skin: 'knob' })
    assert.match(h, /data-skin="knob"/)
    assert.equal(count(h, /data-mark="/g), 29)
    const on = count(h, /data-mark="on"/g)
    assert.ok(on > 20 && on < 29, `горящих делений ${on} при 52 из 60`)
    for (const c of ['#22c55e', '#facc15', '#ef4444']) assert.ok(h.includes(c), c) // зелёный → жёлтый → красный
    assert.match(h, /data-needle/)
    assert.match(h, /rotate\(99(\.\d+)?deg\)/) // 52 из 60 → 99° на дуге −135…135
    assert.deepEqual([0, 20, 40, 60].map((v) => h.includes(`data-tick="${v}"`)), [true, true, true, true])
    assert.ok(!h.includes('data-tick="10"'), 'подписано не каждое деление')
  })
  it('«Пульт»: панель со штриховкой, прорезь с заливкой, колпачок с насечкой, лампочка и шкала', () => {
    const h = html({ skin: 'mixer' })
    assert.match(h, /data-skin="mixer"/)
    assert.ok(h.includes('repeating-linear-gradient(90deg'), 'вертикальная штриховка панели')
    assert.match(h, /data-fill[^>]*height:86\.6\d*%/) // 52 из 60
    assert.match(h, /data-handle/)
    assert.match(h, /data-led="off"/) // палец не держит фейдер
    for (const v of [0, 10, 20, 30, 40, 50, 60]) assert.ok(h.includes(`data-tick="${v}"`), String(v))
  })
  it('«Капсула»: одна заливка на всю капсулу, без побочных элементов (ни кнопок шага, ни делений)', () => {
    const h = html({ skin: 'capsule' })
    assert.match(h, /data-skin="capsule"/)
    assert.equal(count(h, /data-fill/g), 1)
    // заливка — слой на всю капсулу, уровень задаёт сдвиг transform (не height: следы края в Safari), форма — clip-path
    assert.match(h, /data-fill[^>]*data-level="0\.867"/)
    assert.match(h, /data-fill[^>]*transform:scaleY\(0\.8667\);transform-origin:50% 100%/)
    assert.doesNotMatch(h, /data-fill[^>]*height:/)
    assert.match(h, /clip-path:inset\(0 round 9999px\)/)
    assert.doesNotMatch(h.slice(h.indexOf('capsule-pill') - 200, h.indexOf('capsule-pill')), /overflow-hidden/)
    assert.match(h, /<svg/) // значок динамика (Mute)
    assert.ok(!h.includes('data-step'), 'кнопок ±5 больше нет')
    assert.ok(!h.includes('data-handle') && !h.includes('data-tick'))
  })
  it('у положения регулятора нет CSS-переходов (иначе картинка отстаёт от пальца)', () => {
    for (const skin of VOLUME_SKINS) {
      const h = html({ skin })
      // «DJ-фейдер»: пружина колпачка — только при внешней смене громкости (палец не на фейдере), проверена ниже
      const bads = [/transition-\[height/, /transition-\[bottom/, /transition:\s*(all|height|bottom)/, ...(skin === 'dj' ? [] : [/transition-\[transform/, /transition:\s*transform/])]
      for (const bad of bads) assert.ok(!bad.test(h), `${skin}: ${String(bad)}`)
    }
  })
  it('«DJ-фейдер»: под пальцем колпачок без перехода, внешняя смена — пружина; «Лесенка» — только opacity/transform сегментов', () => {
    const base = { value: 30, max: 60, dir: 0 as const, mute: false, disabled: false, reduced: false, compact: false }
    const dj = (active: boolean) => renderToStaticMarkup(<DjSkin {...base} active={active} />)
    assert.ok(!/transition:\s*transform/.test(dj(true)), 'протяжка — без перехода')
    assert.match(dj(false), /transition:\s*transform 460ms cubic-bezier/)
    assert.ok(!/transition:\s*transform/.test(renderToStaticMarkup(<DjSkin {...base} active={false} reduced />)), 'reduced-motion — без пружины')
    const lad = renderToStaticMarkup(<LadderSkin {...base} active={false} />)
    assert.equal(count(lad, /data-seg="on"/g), 12, 'половина громкости — половина сегментов')
    assert.ok(!/height:|transition-\[height/.test(lad))
    assert.equal(count(renderToStaticMarkup(<LadderSkin {...base} active={false} mute />), /data-seg="on"/g), 0, 'Mute — сегменты погашены')
  })
  it('переключатель вида: пять чипов, нажат текущий; без onSkin чипов нет', () => {
    const h = html({ skin: 'capsule' })
    for (const s of VOLUME_SKINS) assert.ok(h.includes(`data-chip="${s}"`), s)
    for (const t of ['Крутилка', 'Пульт', 'Капсула', 'DJ-фейдер', 'Лесенка']) assert.ok(h.includes(t), t)
    assert.match(h, /data-chip="capsule" aria-pressed="true"/)
    assert.match(h, /data-chip="knob" aria-pressed="false"/)
    assert.equal(count(html({ onSkin: undefined }), /data-chip=/g), 0)
  })
  it('значение обычным числом, потолок и тап по значению для Mute', () => {
    const h = html()
    assert.ok(h.includes('>52<')) // volume 52 — без дБ
    assert.ok(!h.includes('dB'), 'дБ в регуляторе не показываем')
    assert.ok(h.includes('потолок') && h.includes('>60<'))
    assert.match(h, /data-mute[^>]*aria-pressed="false"/)
    assert.ok(h.includes('тап — Mute'))
  })
  it('Mute включён: значение красное и подпись «Звук выключен»', () => {
    const h = html({ st: VOLUME_MUTED })
    assert.match(h, /data-mute[^>]*aria-pressed="true"/)
    assert.ok(h.includes('Звук выключен'))
    assert.ok(h.includes('text-destructive'))
  })
  it('ползунок доступен клавиатуре: role=slider со значениями', () => {
    const h = html()
    assert.match(h, /role="slider"/)
    assert.match(h, /aria-valuemin="0"/)
    assert.match(h, /aria-valuemax="60"/)
    assert.match(h, /aria-valuenow="52"/)
    assert.match(h, /aria-valuetext="52"/)
    assert.match(h, /tabindex="0"/)
    assert.match(h, /touch-action:none/)
  })
  it('ресивер выключен: регулятор серый и неактивный, с причиной; кнопки шага заблокированы', () => {
    const h = html({ st: VOLUME_OFF })
    assert.match(h, /data-state="off"/)
    assert.match(h, /aria-disabled="true"/)
    assert.match(h, /tabindex="-1"/)
    assert.ok(h.includes('pointer-events-none') && h.includes('grayscale'))
    assert.ok(h.includes('Ресивер выключен — громкость недоступна'))
    assert.ok(h.includes('>—<')) // значения нет
    assert.equal(count(html({ st: VOLUME_OFF, skin: 'knob' }), /data-mark="on"/g), 0) // дуга не горит
    assert.match(html({ st: VOLUME_OFF, skin: 'capsule' }), /data-mute[^>]*disabled=""/)
  })
  it('карточка облегает регулятор: высоту задаёт сам вид, пустых полей нет', () => {
    assert.ok(!html().includes('min-height'), 'фиксированной высоты области больше нет')
    assert.ok(html({ skin: 'knob' }).includes('max-w-[12.5rem]') && html({ skin: 'knob', compact: true }).includes('max-w-[9.5rem]'))
    assert.ok(html({ skin: 'mixer' }).includes('h-52') && html({ skin: 'mixer', compact: true }).includes('h-40'))
    assert.ok(html({ skin: 'capsule' }).includes('h-64') && html({ skin: 'capsule', compact: true }).includes('h-48'))
  })
  it('у потолка диапазон пройден до конца во всех видах', () => {
    assert.equal(levelOf(60, 60), 1)
    const top = { ...VOLUME_ON, volume: 60 }
    const knob = html({ st: top, skin: 'knob' })
    assert.equal(count(knob, /data-mark="on"/g), 29) // горит вся дуга
    assert.match(knob, /rotate\(135(\.\d+)?deg\)/) // стрелка в конце дуги
    assert.match(html({ st: top, skin: 'mixer' }), /data-fill[^>]*height:100%/)
    assert.match(html({ st: top, skin: 'capsule' }), /data-fill[^>]*data-level="1"[^>]*scaleY\(1\)/)
    // почти у потолка — дуга уже почти вся
    assert.ok(count(html({ st: VOLUME_HIGH, skin: 'knob' }), /data-mark="on"/g) >= 28)
  })
})
