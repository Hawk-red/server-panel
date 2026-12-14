// Математика графиков Deye: часы по Киеву на круглых значениях, верх шкалы, заряд/разряд по модулю, разрывы, курсор
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { bandsIn, clock, fmtSpan, gapBefore, kyivOffset, maxOf, nearestIndex, niceMax, presence, segments, slidePx, splitFlow, tickStep, timeTicks, valueTicks, windowDelay } from './deye-chart'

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

describe('живое окно, сетка, свет есть/нет (2026-12-14)', () => {
  it('отставание правого края: 5 мин — 6 с, часы — 0; сдвиг в пикселях', () => {
    assert.equal(windowDelay('live'), 6)
    assert.equal(windowDelay(24), 0)
    assert.equal(slidePx(1, 600, 300), 2) // 5 мин на 600 px — 2 px в секунду
    assert.equal(slidePx(1, 600, 0), 0)
  })
  it('подписи левой шкалы: 0, середина, верх', () => {
    assert.deepEqual(valueTicks(200), [0, 100, 200])
  })
  it('длительность словами', () => {
    assert.equal(fmtSpan(30), 'меньше минуты')
    assert.equal(fmtSpan(45 * 60), '45 мин')
    assert.equal(fmtSpan(2 * 3600 + 15 * 60 + 20), '2 ч 15 мин')
    assert.equal(fmtSpan(5 * 3600 + 3 * 60), '5 ч 03 мин')
    assert.equal(fmtSpan(27 * 3600), '1 д 3 ч')
  })
  it('свет есть / нет: с какого времени; без данных — null', () => {
    const since = Date.UTC(2026, 11, 14, 2, 22) / 1000 // 04:22 по Киеву
    assert.deepEqual(presence({ on: true, since, sinceExact: true }, since + 2 * 3600 + 15 * 60), { title: 'Свет есть 2 ч 15 мин', since: 'с 04:22' })
    assert.deepEqual(presence({ on: false, since, sinceExact: true }, since + 60), { title: 'Света нет 1 мин', since: 'с 04:22' })
    assert.equal(presence({ on: false, since, sinceExact: false }, since + 49 * 3600)?.title, 'Света нет больше 2 д 1 ч')
    assert.equal(presence({ on: null, since: null, sinceExact: false }, 0), null)
  })
  it('полосы отключений в окне: текущее — до «сейчас», вне окна — нет', () => {
    assert.deepEqual(bandsIn([[0, 10], [50, 70], [90, null]], 40, 100, 100), [{ from: 50, to: 70 }, { from: 90, to: 100 }])
  })
})
