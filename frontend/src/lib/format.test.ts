import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatPower } from './format'

describe('formatPower', () => {
  it('меньше 1000 Вт — целые Вт', () => {
    assert.equal(formatPower(540), '540 Вт')
    assert.equal(formatPower(999), '999 Вт')
    assert.equal(formatPower(0), '0 Вт')
    assert.equal(formatPower(12.6), '13 Вт')
  })
  it('1000 Вт и больше — кВт с одним знаком после запятой', () => {
    assert.equal(formatPower(1000), '1.0 кВт')
    assert.equal(formatPower(1234), '1.2 кВт')
    assert.equal(formatPower(6180), '6.2 кВт')
  })
  it('отрицательные значения (разряд батареи) — по модулю, знак сохраняется', () => {
    assert.equal(formatPower(-320), '-320 Вт')
    assert.equal(formatPower(-1500), '-1.5 кВт')
  })
  it('null/undefined/не число — прочерк', () => {
    assert.equal(formatPower(null), '—')
    assert.equal(formatPower(undefined), '—')
    assert.equal(formatPower(NaN), '—')
  })
})
