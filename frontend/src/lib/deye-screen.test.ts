import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  axisLabel,
  barLabel,
  batteryState,
  clippedPeaks,
  dayColor,
  daysTop,
  fD,
  fDs,
  fTemp,
  fW,
  isGap,
  kwh,
  loadTop,
  niceTop,
  pctile,
  peakMarkers,
  smooth3,
  sourceOf,
  toggleHidden,
  trendVsPrev,
  trendVsYesterday,
} from './deye-screen.ts'

describe('экран Deye: форматирование', () => {
  it('мощность, энергия, длительности', () => {
    assert.equal(fW(174.4), '174 Вт')
    assert.equal(fW(1234), '1.2 кВт')
    assert.equal(fW(null), '—')
    assert.equal(kwh(3.94), '3,9 кВт·ч')
    assert.equal(kwh(null), '—')
    assert.equal(fDs(245), '4 ч 05 м')
    assert.equal(fDs(35), '35 м')
    assert.equal(fD(4 * 3600 + 32 * 60), '4 ч 32 мин')
    assert.equal(fD(3 * 86400), '3 д 0 ч')
  })
  it('сбойная температура батареи (−100 °C) — прочерк', () => {
    assert.equal(fTemp(-100), '—')
    assert.equal(fTemp(18.2), '18 °C')
  })
  it('подписи оси времени по Киеву', () => {
    const t = Date.UTC(2026, 11, 14, 12, 5) / 1000 // пн 14.12, 14:05 по Киеву
    assert.equal(axisLabel(t, '12h'), '14:05')
    assert.equal(axisLabel(t, '7d'), 'пн 14')
    assert.equal(axisLabel(t, '30d'), '14.12')
  })
})

describe('экран Deye: батарея и сравнения', () => {
  it('знак мощности: > 0 — разряд, < 0 — заряд', () => {
    assert.equal(batteryState(326, 80).text, 'Разряжается')
    assert.equal(batteryState(-2012, 60).text, 'Заряжается')
    assert.equal(batteryState(-10, 100).text, 'Заряжена')
    assert.equal(batteryState(null, null).text, 'нет данных')
  })
  it('со вчера на то же время; без истории — ничего', () => {
    assert.equal(trendVsYesterday(2, 1)?.text, '↑ 100% к вчера')
    assert.equal(trendVsYesterday(1, 2)?.text, '↓ 50% к вчера')
    assert.equal(trendVsYesterday(1.02, 1)?.text, '≈ как вчера')
    assert.equal(trendVsYesterday(1, null), null)
    assert.equal(trendVsPrev(120, 100)?.text, '↑ 20%')
    assert.equal(trendVsPrev(120, null), null)
  })
})

describe('экран Deye: шкала графика', () => {
  it('97-й перцентиль с запасом, круглый верх, минимум 400 Вт', () => {
    assert.equal(niceTop(1234), 1500)
    assert.equal(loadTop([100, 120, 150]), 500) // не меньше 400 Вт, округление вверх
    const vals = [...Array(100).fill(300), 3000]
    assert.equal(pctile(vals, 0.97), 300)
    assert.equal(loadTop(vals), 500)
  })
  it('срезанные пики: локальные максимумы выше верха, не больше 4', () => {
    const raw = [100, 900, 100, 1200, 100, 800, 100, 700, 100, 600, 100]
    assert.deepEqual(
      clippedPeaks(raw, 500, () => true).map((p) => p[1]),
      [1200, 900, 800, 700],
    )
    assert.deepEqual(clippedPeaks(raw, 500, (i) => i !== 3).map((p) => p[1]), [900, 800, 700, 600])
  })
  it('маркеры по пикам точек: самый высокий (= «макс.» в шапке) — всегда, даже ниже шкалы', () => {
    const pk = [100, 300, 200, 3314, 150, 900, 120]
    const all = () => true
    assert.deepEqual(peakMarkers(pk, 500, all), [[3, 3314], [5, 900]])
    assert.deepEqual(peakMarkers([100, 300, 200], 500, all), [[1, 300]])
    assert.deepEqual(peakMarkers(pk, 500, (i) => i !== 3), [[5, 900]])
    assert.equal(peakMarkers([], 500, all).length, 0)
  })
  it('сглаживание, источник точки, разрыв', () => {
    assert.deepEqual(smooth3([0, 4, 0]), [1, 2, 1])
    assert.equal(sourceOf(0.6), 'bat')
    assert.equal(sourceOf(0.2), 'grid')
    assert.ok(isGap(0, 500, 300))
    assert.ok(!isGap(0, 300, 300))
  })
  it('легенда: все три линии скрыть нельзя', () => {
    let h = toggleHidden(new Set(), 'grid')
    h = toggleHidden(h, 'bat')
    h = toggleHidden(h, 'soc')
    assert.deepEqual([...h].sort(), ['bat', 'grid'])
  })
})

describe('экран Deye: без света по дням', () => {
  it('цвет по тяжести, шкала, подписи', () => {
    assert.equal(dayColor(7), '#ff5a5a')
    assert.equal(dayColor(4), '#ff8a3d')
    assert.equal(dayColor(1), '#ffb23e')
    assert.equal(dayColor(0), '#36d986')
    assert.equal(daysTop([13.05]), 15)
    assert.equal(daysTop([1]), 6)
    assert.equal(barLabel(35), '35м')
    assert.equal(barLabel(270), '4,5')
    assert.equal(barLabel(783), '13')
    assert.equal(barLabel(0), '0')
  })
})
