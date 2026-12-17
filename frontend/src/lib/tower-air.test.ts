import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  airLevel,
  axisBottom,
  chartColor,
  clampLevel,
  CHART_PALETTE,
  flowLabel,
  formatValue,
  levelColor,
  levelFromRatio,
  loadChartColors,
  metricDescription,
  metricTone,
  niceCeil,
  purity,
  saveChartColors,
  spinSeconds,
  TOWER_FLOW_M3H,
  zoneName,
} from './tower-air.ts'

describe('чистота воздуха', () => {
  it('r = max(PM2.5/35, PM10/50, TVOC/500), чистота = round(100·(1 − min(1, r)))', () => {
    assert.equal(purity({ pm25: 5, pm10: 5, tvoc: 63 }), 86)
    assert.equal(purity({ pm25: 0, pm10: 0, tvoc: 0 }), 100)
    assert.equal(purity({ pm25: 70, pm10: 5, tvoc: 63 }), 0)
    assert.equal(purity({ pm25: null, pm10: 25, tvoc: null }), 50)
    assert.equal(purity({}), null)
  })

  it('шкала слов: ≥90 Отлично, 80–89 Хорошо, 60–79 Нормально, 35–59 Умеренно, <35 Плохо', () => {
    const w = (p: number | null) => airLevel(p).word
    assert.deepEqual([w(100), w(90), w(89), w(80), w(79), w(60), w(59), w(35), w(34), w(0), w(null)], [
      'Отлично', 'Отлично', 'Хорошо', 'Хорошо', 'Нормально', 'Нормально', 'Умеренно', 'Умеренно', 'Плохо', 'Плохо', '—',
    ])
    assert.equal(airLevel(95).color, airLevel(85).color)
    assert.notEqual(airLevel(85).color, airLevel(30).color)
  })
})

describe('точки на карточках и описания', () => {
  it('пороги: PM2.5 ≤12/≤35, PM10 ≤25/≤50, TVOC ≤220/≤660, влажность 40–60, температура 18–25', () => {
    assert.deepEqual([metricTone('pm25', 12), metricTone('pm25', 13), metricTone('pm25', 36)], ['good', 'moderate', 'bad'])
    assert.deepEqual([metricTone('pm10', 25), metricTone('pm10', 50), metricTone('pm10', 51)], ['good', 'moderate', 'bad'])
    assert.deepEqual([metricTone('tvoc', 220), metricTone('tvoc', 660), metricTone('tvoc', 661)], ['good', 'moderate', 'bad'])
    assert.deepEqual([metricTone('humidity', 39), metricTone('humidity', 50), metricTone('humidity', 61)], ['moderate', 'good', 'moderate'])
    assert.deepEqual([metricTone('temperature', 17.9), metricTone('temperature', 21), metricTone('temperature', 25.1)], ['moderate', 'good', 'moderate'])
    assert.equal(metricTone('pm1', null), 'unknown')
  })

  it('описания: у PM/TVOC постоянные, у влажности и температуры — по значению', () => {
    assert.equal(metricDescription('pm10', 3), '≤10 мкм: пыль, пыльца')
    const plain = (t: string) => t.replace(/[\u2060]/g, '').replace(/\u00a0/g, ' ')
    assert.equal(plain(metricDescription('humidity', 39)), 'суховато, норма 40–60%')
    assert.equal(plain(metricDescription('humidity', 65)), 'влажно, норма 40–60%')
    assert.equal(plain(metricDescription('temperature', 20)), 'уютно, норма 18–25°')
    assert.equal(plain(metricDescription('temperature', 16)), 'холодно, норма 18–25°')
    assert.match(metricDescription('temperature', 20), /–\u206025°$/, 'диапазон не рвётся')
    assert.equal(formatValue('temperature', 20.44), '20.4')
    assert.equal(formatValue('pm25', 4.6), '5')
    assert.equal(formatValue('pm25', null), '—')
  })
})

describe('бегунок скорости', () => {
  it('зоны и цвета по ступени', () => {
    assert.deepEqual([1, 4, 5, 7, 8, 9].map(zoneName), ['Тихий режим', 'Тихий режим', 'Активная очистка', 'Активная очистка', 'Максимум мощности', 'Максимум мощности'])
    assert.equal(levelColor(0), levelColor(1))
    assert.equal(levelColor(12), levelColor(9))
    assert.equal(clampLevel(4.4), 4)
  })

  it('поток — оценка по таблице PA91-40x, с «≈»', () => {
    assert.deepEqual([...TOWER_FLOW_M3H], [50, 90, 130, 175, 220, 270, 320, 380, 440])
    assert.equal(flowLabel(5), '≈ 220 м³/ч')
  })

  it('позиция пальца → ступень 1..9, вращение быстрее на высокой ступени', () => {
    assert.deepEqual([-1, 0, 0.06, 0.5, 1, 2].map(levelFromRatio), [1, 1, 1, 5, 9, 9])
    assert.ok(spinSeconds(9) < spinSeconds(1))
  })
})

describe('цвета графиков в localStorage', () => {
  const mem = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
  }

  it('сохраняются и читаются; чужие значения и мусор отбрасываются', () => {
    const s = mem()
    saveChartColors({ pm25: CHART_PALETTE[3] }, s)
    assert.deepEqual(loadChartColors(s), { pm25: CHART_PALETTE[3] })
    s.setItem('tower-colors', JSON.stringify({ pm25: 'red', zzz: CHART_PALETTE[0], tvoc: CHART_PALETTE[1] }))
    assert.deepEqual(loadChartColors(s), { tvoc: CHART_PALETTE[1] })
    s.setItem('tower-colors', '{not json')
    assert.deepEqual(loadChartColors(s), {})
    assert.equal(chartColor('pm10', {}), '#4a9bff')
  })

  it('хранилище бросает исключения — не падаем', () => {
    const bad = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('quota')
      },
    }
    assert.deepEqual(loadChartColors(bad), {})
    assert.doesNotThrow(() => saveChartColors({ pm1: CHART_PALETTE[0] }, bad))
  })
})

describe('оси', () => {
  it('niceCeil и нижняя граница', () => {
    assert.deepEqual([0, 0.7, 7, 12, 23, 260].map(niceCeil), [1, 1, 10, 20, 25, 500])
    assert.equal(axisBottom('pm25', 4), 0)
    assert.equal(axisBottom('temperature', 19.6), 18)
  })
})
