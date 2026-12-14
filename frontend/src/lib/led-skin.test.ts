import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { dragValue, hueHex, hueOf, parseLedSkin, ringHit, ringHue, ringPoint, verticalValue } from './led-skin'

describe('блок LED: вид и математика управления', () => {
  it('вид: a/b/c, остальное (в том числе цифры чувствительности) — «Пульт»', () => {
    assert.equal(parseLedSkin('b'), 'b')
    assert.equal(parseLedSkin('c'), 'c')
    for (const v of ['1', null, undefined, 'x', 2]) assert.equal(parseLedSkin(v), 'a')
  })
  it('оттенок ↔ цвет: основные цвета палитры', () => {
    assert.equal(hueHex(0), '#ff0000')
    assert.equal(hueHex(120), '#00ff00')
    assert.equal(hueHex(240), '#0000ff')
    assert.equal(hueHex(360), '#ff0000')
    for (const h of [0, 30, 60, 180, 275, 330]) assert.equal(hueOf(hueHex(h)), h)
    assert.equal(hueOf('#ffffff'), 0)
    assert.equal(hueOf('мусор'), 0)
  })
  it('кольцо: верх — 0°, право — 90°, низ — 180°; центр и мимо', () => {
    assert.deepEqual(ringHit(0, -90, 100), { zone: 'ring', hue: 0 })
    assert.deepEqual(ringHit(90, 0, 100), { zone: 'ring', hue: 90 })
    assert.deepEqual(ringHit(0, 90, 100), { zone: 'ring', hue: 180 })
    assert.deepEqual(ringHit(10, 10, 100), { zone: 'center' })
    assert.deepEqual(ringHit(0, -108, 100), { zone: 'ring', hue: 0 }) // чуть снаружи — ещё кольцо (палец)
    assert.deepEqual(ringHit(0, -130, 100), { zone: 'none' })
    assert.equal(ringHue(-1, 0), 270)
    const p = ringPoint(90, 50)
    assert.ok(Math.abs(p.x - 50) < 1e-9 && Math.abs(p.y) < 1e-9)
  })
  it('яркость в центре: вверх ярче, в пределах 0…100', () => {
    assert.equal(dragValue(50, 60, 120), 100)
    assert.equal(dragValue(50, -30, 120), 25)
    assert.equal(dragValue(10, -500, 120), 0)
  })
  it('вертикальный регулятор: верх — max, низ — min', () => {
    assert.equal(verticalValue(0, 0, 200, 1, 14), 14)
    assert.equal(verticalValue(200, 0, 200, 1, 14), 1)
    assert.equal(verticalValue(100, 0, 200, 0, 100), 50)
    assert.equal(verticalValue(-50, 0, 200, 0, 100), 100)
  })
})
