// resolveView: вид по ширине + когда левое меню уезжает в шторку (sheet). Планшет (768-1024px и шире) теперь
// всегда ведёт себя как десктоп — постоянное меню, не шторка (было по-другому до 834px, владелец попросил убрать)
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { resolveView } from './view-mode'

describe('resolveView', () => {
  it('телефон (<640) — всегда шторка', () => {
    for (const w of [320, 375, 430, 639]) assert.deepEqual(resolveView('auto', w), { view: 'phone', sheet: true })
  })
  it('планшет (640..1100) на любой ширине — постоянное меню, не шторка', () => {
    for (const w of [640, 768, 810, 834, 900, 1024, 1099]) assert.deepEqual(resolveView('auto', w), { view: 'tablet', sheet: false })
  })
  it('десктоп (>=1100) — постоянное меню', () => {
    for (const w of [1100, 1440, 1920]) assert.deepEqual(resolveView('auto', w), { view: 'desktop', sheet: false })
  })
  it('ручной режим "tablet" — планшет независимо от реальной ширины, без шторки', () => {
    assert.deepEqual(resolveView('tablet', 320), { view: 'tablet', sheet: false })
    assert.deepEqual(resolveView('tablet', 2000), { view: 'tablet', sheet: false })
  })
  it('ручной режим "phone" — телефон независимо от реальной ширины, с шторкой', () => {
    assert.deepEqual(resolveView('phone', 2000), { view: 'phone', sheet: true })
  })
})
