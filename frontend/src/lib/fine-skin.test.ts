// Скины «Тонкой настройки»: разбор сохранённого значения, шкала фейдера, место пальца → значение, LED-сегменты.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_FINE_SKIN, fineTicks, fracOf, ledSegments, parseFineSkin, valueAtFrac } from './fine-skin.ts'

const DB = { min: -12, max: 12, step: 0.5 }
const MS = { min: 0, max: 200, step: 10 }

describe('скины тонкой настройки', () => {
  it('сохранённое: 1/2/3, остальное — по умолчанию «1 · пилюли»', () => {
    assert.equal(parseFineSkin('3'), '3')
    assert.equal(parseFineSkin('4'), DEFAULT_FINE_SKIN)
    assert.equal(parseFineSkin(null), '1')
  })
  it('место на шкале → значение с шагом шкалы, с обрезкой', () => {
    assert.equal(valueAtFrac(0.5, DB), 0)
    assert.equal(valueAtFrac(1, DB), 12)
    assert.equal(valueAtFrac(-0.2, DB), -12)
    assert.equal(valueAtFrac(16.6 / 24, DB), 4.5) // 4.6 → ближайшее 4,5
    assert.equal(valueAtFrac(0.52, MS), 100)
    assert.equal(fracOf(4, DB), 16 / 24)
  })
  it('подписи шкалы: дБ через 6, мс через 50', () => {
    assert.deepEqual(fineTicks(DB), [-12, -6, 0, 6, 12])
    assert.deepEqual(fineTicks(MS), [0, 50, 100, 150, 200])
    assert.deepEqual(fineTicks({ min: 0, max: 100, step: 10 }), [0, 50, 100], 'Auto Lip Sync: до 100 мс')
  })
  it('LED: дБ горят от нуля к значению, задержка — слева; у краёв — «горячая» зона', () => {
    const up = ledSegments(6, DB, 24)
    assert.deepEqual(up.map((s, i) => (s.lit ? i : -1)).filter((i) => i >= 0), [12, 13, 14, 15, 16, 17])
    const down = ledSegments(-3, DB, 24)
    assert.deepEqual(down.map((s, i) => (s.lit ? i : -1)).filter((i) => i >= 0), [9, 10, 11])
    assert.equal(ledSegments(0, DB, 24).filter((s) => s.lit).length, 0)
    assert.equal(ledSegments(null, DB, 24).filter((s) => s.lit).length, 0)
    const d = ledSegments(100, MS, 20)
    assert.equal(d.filter((s) => s.lit).length, 10)
    assert.ok(d[0].lit && !d[10].lit)
    assert.equal(up[23].zone, 'hot')
    assert.equal(up[12].zone, 'low')
  })
})
