// Математика графиков Deye: часы по Киеву на круглых значениях, верх шкалы, заряд/разряд по модулю, разрывы, курсор
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { clock, gapBefore, kyivOffset, maxOf, nearestIndex, niceMax, segments, splitFlow, tickStep, timeTicks } from './deye-chart'

// 2026-12-12 13:37:20 по Киеву (UTC+2 зимой) = 11:37:20 UTC
const T = Date.UTC(2026, 11, 12, 11, 37, 20) / 1000

describe('deye-chart: время', () => {
  it('смещение Киева: зимой +2 ч, летом +3 ч', () => {
    assert.equal(kyivOffset(T), 7200)
    assert.equal(kyivOffset(Date.UTC(2026, 6, 1, 12) / 1000), 10800)
  })
  it('5 мин — метка каждую минуту на круглых минутах', () => {
    const ticks = timeTicks(T - 300, T, tickStep('live'))
    assert.deepEqual(ticks.map((t) => clock(t)), ['13:33', '13:34', '13:35', '13:36', '13:37'])
  })
  it('12 ч — каждые 2 часа по местному времени (чётные часы), 24 ч — каждые 4', () => {
    assert.deepEqual(timeTicks(T - 12 * 3600, T, tickStep(12)).map((t) => clock(t)), ['02:00', '04:00', '06:00', '08:00', '10:00', '12:00'])
    assert.deepEqual(timeTicks(T - 24 * 3600, T, tickStep(24)).map((t) => clock(t)), ['16:00', '20:00', '00:00', '04:00', '08:00', '12:00'])
  })
  it('секунды в подсказке живого режима', () => {
    assert.equal(clock(T, true), '13:37:20')
  })
})

describe('deye-chart: значения', () => {
  it('верх шкалы — круглый, с запасом', () => {
    assert.equal(niceMax(40), 50)
    assert.equal(niceMax(22.7), 25)
    assert.equal(niceMax(48), 60)
    assert.equal(niceMax(1700), 2000)
    assert.equal(niceMax(0), 1)
  })
  it('ток батареи: минус — заряд (первая серия), плюс — разряд; около нуля — покой', () => {
    const [ch, dis] = splitFlow([-15, -0.5, 0, 0.8, 32, 40], 1.2, true)
    assert.deepEqual(ch, [15, 0, 0, 0, 0, 0])
    assert.deepEqual(dis, [0, 0, 0, 0, 32, 40])
    assert.ok([...ch, ...dis].every((v) => v >= 0), 'на графике нет отрицательных значений')
  })
  it('сеть: плюс — из сети, минус — в сеть', () => {
    assert.deepEqual(splitFlow([300, -100, 5], 20, false), [[300, 0, 0], [0, 100, 0]])
  })
  it('отрезки: выключенный участок не рисуется, линия спускается к нулю на краях; дыра в данных — разрыв', () => {
    assert.deepEqual(segments([0, 0, 5, 6, 0, 0, 0], [false, false, false, false, false, false, false]), [[1, 2, 3, 4]])
    assert.deepEqual(segments([1, 1, 1, 1], [false, false, true, false]), [[0, 1], [2, 3]])
  })
  it('разрыв — интервал больше 5 медианных', () => {
    assert.deepEqual(gapBefore([0, 3, 6, 9, 500, 503]), [false, false, false, false, true, false])
  })
  it('ближайшая точка под пальцем', () => {
    assert.equal(nearestIndex([10, 20, 30], 24), 1)
    assert.equal(nearestIndex([10, 20, 30], 26), 2)
    assert.equal(nearestIndex([10, 20, 30], -5), 0)
  })
  it('максимум за период учитывает текущее значение', () => {
    assert.equal(maxOf([1, 5, 2], 7), 7)
    assert.equal(maxOf([], null), 0)
  })
})
