// Экран MARANTZ (макет 18.12.2026): раскладка из pad.marantz, табло, подбор размера, цвета режимов
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { delayRange, largestFit, lcdLevels, modeHex, mzGroupOf, mzLayout, mzPlace, mzResolved, mzWithHidden, mzWithShift } from './marantz-screen.ts'
import { marantzDef } from '../features/receiver/marantz-pad.tsx'

const INPUTS = [{ code: 'SAT/CBL', name: 'IPAD' }, { code: 'BD', name: 'ANDROID' }, { code: 'TV', name: 'PS4 & TV' }]

describe('экран MARANTZ', () => {
  const def = marantzDef(INPUTS)
  it('группы: входы, режимы, выборы — по порядку раскладки; скрытые — отдельно', () => {
    const lay = mzLayout(mzResolved(def, null))
    assert.deepEqual(lay.groups.inputs, ['in.sat-cbl', 'in.bd', 'in.tv'])
    assert.ok(lay.groups.modes.includes('ms.stereo') && !lay.groups.modes.includes('ms.movie'))
    assert.ok(lay.hidden.includes('ms.movie'))
    assert.deepEqual(lay.groups.quick, ['q.1', 'q.2', 'q.3'])
  })
  it('скрыть / вернуть / сдвинуть — без повторов; место считается в своей группе', () => {
    const hid = mzWithHidden(def, null, 'in.bd', true)
    assert.ok(!mzLayout(mzResolved(def, hid)).groups.inputs.includes('in.bd'))
    const back = mzWithHidden(def, hid, 'in.bd', false)
    assert.ok(mzLayout(mzResolved(def, back)).groups.inputs.includes('in.bd'))
    const moved = mzWithShift(def, null, 'in.sat-cbl', 1)
    assert.deepEqual(mzLayout(mzResolved(def, moved)).groups.inputs, ['in.bd', 'in.sat-cbl', 'in.tv'])
    const all = [...moved.blocks.flatMap((b) => b.items), ...(moved.hidden ?? [])]
    assert.equal(new Set(all).size, all.length)
    assert.deepEqual(mzPlace(def, null, 'in.tv'), { index: 2, total: 3 })
    assert.equal(mzGroupOf('q.2'), 'quick')
    assert.equal(mzGroupOf('nav.back'), null)
  })
  it('табло: Саб · Диалоги и задержка; Auto Lip Sync ограничивает задержку 100 мс', () => {
    assert.deepEqual(lcdLevels({ sub: -5.5, dialog: 4, delay: 30 }), { levels: 'Саб −5,5 · Диал +4', delay: 'задержка 30 мс' })
    assert.equal(delayRange(true).max, 100)
    assert.equal(delayRange(false).max, 200)
  })
  it('размер по месту: наибольший, при котором всё влезает', () => {
    assert.equal(largestFit(40, 150, (s) => s <= 97), 97)
    assert.equal(largestFit(40, 150, () => false), 40)
  })
  it('режимы — цвета макета', () => {
    assert.equal(modeHex('MSSTEREO'), '#f472b6')
    assert.match(modeHex('MSMOVIE'), /^#[0-9a-f]{6}$/i)
  })
})
