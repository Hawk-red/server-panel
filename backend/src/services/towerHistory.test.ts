// История TOWER: разбор /api/states, свёртка в 5 минут, ретеншн, прореживание до ≤ 288 точек, подкачка из HA
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeEach, describe, it } from 'node:test'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-tower-hist-'))

const { db } = await import('../db.js')
const { config } = await import('../config.js')
const h = await import('./towerHistory.js')

const MIN = 60_000
const DAY = 24 * 60 * MIN
const st = (entityId: string, state: string, attributes: Record<string, unknown> = {}) => ({ entityId, state, attributes })

beforeEach(() => {
  db.exec('DELETE FROM tower_raw; DELETE FROM tower_5m')
})

describe('extractTowerSample', () => {
  it('числа из сенсоров, питание и скорость из вентилятора', () => {
    const s = h.extractTowerSample([
      st('sensor.tower_pm2_5', '5'),
      st('sensor.wellbeing_tower_temp', '20.4'),
      st('sensor.tower_pm10', 'unavailable'),
      st('sensor.tower_pm1', ''),
      st('fan.tower_fan', 'on', { percentage: 33.3 }),
    ])
    assert.deepEqual(s, { pm25: 5, temperature: 20.4, power: 1, speed: 3 })
  })

  it('выключен — power 0, скорости нет; unavailable у вентилятора — ни того ни другого', () => {
    assert.deepEqual(h.extractTowerSample([st('fan.tower_fan', 'off', { percentage: 0 })]), { power: 0 })
    assert.deepEqual(h.extractTowerSample([st('fan.tower_fan', 'unavailable')]), {})
  })
})

describe('запись, свёртка и ретеншн', () => {
  it('сырые точки сворачиваются в 5-минутные avg/min/max, текущий интервал тоже', () => {
    const t = 1_800_000_000_000 - (1_800_000_000_000 % 300_000)
    h.writeTowerSample(t, { pm25: 2 })
    h.writeTowerSample(t + MIN, { pm25: 6 })
    h.writeTowerSample(t + 2 * MIN, { pm25: 4 })
    const row = db.prepare('SELECT avg, min, max, n FROM tower_5m WHERE metric = ? AND ts = ?').get('pm25', t)
    assert.deepEqual({ ...(row as object) }, { avg: 4, min: 2, max: 6, n: 3 })
  })

  it('ретеншн: сырые старше 48 ч и 5-минутные старше 90 дней удаляются', () => {
    const now = 1_800_000_000_000
    db.prepare('INSERT INTO tower_raw (metric, ts, value) VALUES (?, ?, ?)').run('pm1', now - 49 * 60 * MIN, 1)
    db.prepare('INSERT INTO tower_raw (metric, ts, value) VALUES (?, ?, ?)').run('pm1', now - 47 * 60 * MIN, 1)
    db.prepare('INSERT INTO tower_5m (metric, ts, avg, min, max, n) VALUES (?, ?, 1, 1, 1, 1)').run('pm1', now - 91 * DAY)
    db.prepare('INSERT INTO tower_5m (metric, ts, avg, min, max, n) VALUES (?, ?, 1, 1, 1, 1)').run('pm1', now - 89 * DAY)
    assert.deepEqual(h.pruneTowerHistory(now), { raw: 1, m5: 1 })
  })
})

describe('queryTowerHistory', () => {
  const fill = (now: number, days: number) => {
    const ins = db.prepare('INSERT INTO tower_5m (metric, ts, avg, min, max, n) VALUES (?, ?, ?, ?, ?, 5)')
    const start = Math.floor((now - days * DAY) / 300_000) * 300_000
    db.transaction(() => {
      for (let t = start; t <= now; t += 300_000) ins.run('tvoc', t, 100, 50, 150)
    })()
  }

  it('на любом периоде не больше 288 точек, мин/макс — по min/max интервалов', () => {
    const now = 1_800_000_000_000
    fill(now, 31)
    for (const range of h.TOWER_RANGES) {
      const r = h.queryTowerHistory('tvoc', range, now)
      assert.ok(r.points.length > 100 && r.points.length <= 290, `${range}: ${r.points.length}`)
      assert.equal(r.min, 50)
      assert.equal(r.max, 150)
      assert.ok(r.points.every(([t, v], i) => v === 100 && (i === 0 || t > r.points[i - 1][0])))
    }
  })

  it('пусто — пустой ряд и null', () => {
    const r = h.queryTowerHistory('pm1', '7d')
    assert.deepEqual([r.points, r.min, r.max], [[], null, null])
  })

  it('мини-графики: шесть показателей, ≤ 48 точек', () => {
    const now = 1_800_000_000_000
    fill(now, 2)
    const s = h.queryTowerSparklines(now)
    assert.deepEqual(Object.keys(s).sort(), ['humidity', 'pm1', 'pm10', 'pm25', 'temperature', 'tvoc'])
    assert.ok(s.tvoc.length >= 47 && s.tvoc.length <= 49)
  })
})

describe('importTowerBackfill', () => {
  it('добавляет только новые интервалы, мусор пропускает, живые данные не трогает', () => {
    const t = 1_800_000_000_000 - (1_800_000_000_000 % 300_000)
    h.writeTowerSample(t, { pm25: 9 })
    const added = h.importTowerBackfill([
      { metric: 'pm25', ts: t, avg: 1, min: 1, max: 1 }, // уже есть живая точка
      { metric: 'pm25', ts: t - 300_000, avg: 3, min: 2, max: 4 },
      { metric: 'nope', ts: t - 300_000, avg: 3, min: 2, max: 4 },
      { metric: 'pm25', ts: t - 1, avg: 3, min: 2, max: 4 },
      { metric: 'pm25', ts: t - 600_000, avg: Number.NaN, min: 2, max: 4 },
    ])
    assert.equal(added, 1)
    assert.equal((db.prepare('SELECT avg FROM tower_5m WHERE metric = ? AND ts = ?').get('pm25', t) as { avg: number }).avg, 9)
  })
})

describe('pollTowerOnce', () => {
  it('нет токена — false; есть — пишет точку; чтение упало — false', async () => {
    const prev = config.ha.token
    config.ha.token = ''
    assert.equal(await h.pollTowerOnce({ read: async () => [st('sensor.tower_pm1', '3')] }), false)
    config.ha.token = 'x'
    assert.equal(await h.pollTowerOnce({ read: async () => [st('sensor.tower_pm1', '3')], now: () => 1_800_000_000_000 }), true)
    assert.equal(await h.pollTowerOnce({ read: async () => { throw new Error('нет связи') } }), false)
    config.ha.token = prev
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM tower_raw').get() as { n: number }).n, 1)
  })
})
