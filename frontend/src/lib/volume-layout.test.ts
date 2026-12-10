// Математика свободной раскладки карточки «Громкость»: протяжка блока в процентах контейнера, зажатая
// по краям, и дефолты, подставляемые частично для несохранённых/новых полей.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_VOLUME_LAYOUT, dragBlock, isVolumeBlockId, layoutOf, SCENE_COLOR_HEX, VOLUME_BLOCK_IDS, type VolumeLayoutMap } from './volume-layout'
import { SCENE_COLORS } from './smarthome'

describe('протяжка блока', () => {
  it('смещение в пикселях → проценты контейнера', () => {
    assert.deepEqual(dragBlock({ x: 50, y: 50 }, { x: 100, y: 0 }, { w: 400, h: 200 }), { x: 75, y: 50 })
    assert.deepEqual(dragBlock({ x: 50, y: 50 }, { x: 0, y: 40 }, { w: 400, h: 200 }), { x: 50, y: 70 })
  })
  it('зажимается по краям 0..100', () => {
    assert.deepEqual(dragBlock({ x: 10, y: 10 }, { x: -1000, y: -1000 }, { w: 400, h: 200 }), { x: 0, y: 0 })
    assert.deepEqual(dragBlock({ x: 90, y: 90 }, { x: 1000, y: 1000 }, { w: 400, h: 200 }), { x: 100, y: 100 })
  })
  it('пустой контейнер — позиция не меняется (защита от деления на 0)', () => {
    assert.deepEqual(dragBlock({ x: 42, y: 17 }, { x: 50, y: -30 }, { w: 0, h: 0 }), { x: 42, y: 17 })
  })
})

describe('layoutOf: дефолты + частично сохранённое', () => {
  it('ничего не сохранено — чистые дефолты', () => {
    const map: VolumeLayoutMap = {}
    for (const id of VOLUME_BLOCK_IDS) assert.deepEqual(layoutOf(map, id), DEFAULT_VOLUME_LAYOUT[id])
  })
  it('сохранены только x/y — остальные поля (fontSize/h) берутся из дефолта', () => {
    const map: VolumeLayoutMap = { number: { x: 30, y: 40 } }
    assert.deepEqual(layoutOf(map, 'number'), { x: 30, y: 40, fontSize: DEFAULT_VOLUME_LAYOUT.number.fontSize })
  })
  it('сохранённый null у color не затирается дефолтом (у дефолта color нет)', () => {
    const map: VolumeLayoutMap = { number: { x: 1, y: 1, color: null } }
    assert.equal(layoutOf(map, 'number').color, null)
  })
})

describe('isVolumeBlockId', () => {
  it('только известные id', () => {
    for (const id of VOLUME_BLOCK_IDS) assert.equal(isVolumeBlockId(id), true)
    for (const bad of ['bogus', '', 42, null, undefined]) assert.equal(isVolumeBlockId(bad), false)
  })
})

describe('SCENE_COLOR_HEX', () => {
  it('HEX-цвет есть для каждого цвета палитры', () => {
    for (const c of SCENE_COLORS) assert.match(SCENE_COLOR_HEX[c], /^#[0-9a-f]{6}$/)
  })
})
