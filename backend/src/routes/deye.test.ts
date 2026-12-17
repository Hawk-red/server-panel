// Тесты /api/deye/status (карточка «Deye Sun 6K» на вкладке «Универсальный») — только чтение,
// HA подставляется через deyeDeps.read, живого Home Assistant тут нет (тот же приём, что у ledDeps в led.test.ts).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-deye-'))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { db } = await import('../db.js')
const { deyeRoutes, deyeDeps, deyeHistoryCache } = await import('./deye.js')
const { SESSION_COOKIE } = await import('../auth.js')
const { config } = await import('../config.js')

const app = Fastify()
await app.register(cookie)
app.decorateRequest('clientIp', '')
app.addHook('onRequest', async (req) => void (req.clientIp = '127.0.0.1'))
await app.register(deyeRoutes)
const SID = 'test-session-deye'
const now = Date.now()
db.prepare('INSERT INTO sessions (id_hash, created_at, expires_at, last_seen, ip, user_agent, source, second_factor) VALUES (?,?,?,?,?,?,?,?)').run(
  createHash('sha256').update(SID).digest('hex'), now, now + 3_600_000, now, '127.0.0.1', 't', 'external', 1,
)
after(() => app.close())

const get = () => app.inject({ method: 'GET', url: '/api/deye/status', cookies: { [SESSION_COOKIE]: SID } })

describe('GET /api/deye/status', () => {
  it('без входа — 401', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/deye/status' })
    assert.equal(r.statusCode, 401)
  })

  it('нет токена HA — available: false, все поля null', async () => {
    const prev = config.ha.token
    config.ha.token = ''
    const r = await get()
    config.ha.token = prev
    assert.equal(r.statusCode, 200)
    const body = JSON.parse(r.body)
    assert.equal(body.available, false)
    assert.deepEqual(body.pvPower, { value: null, unit: null })
  })

  it('читает все 11 сенсоров, разбирает число и единицу', async () => {
    const prev = config.ha.token
    config.ha.token = 'test-token'
    deyeDeps.read = async () => [
      { entityId: 'sensor.deye_pv_power', state: '1234', attributes: { unit_of_measurement: 'W' } },
      { entityId: 'sensor.deye_battery_power', state: '-320', attributes: { unit_of_measurement: 'W' } },
      { entityId: 'sensor.deye_battery_soc', state: '87', attributes: { unit_of_measurement: '%' } },
      { entityId: 'sensor.deye_battery_voltage', state: '53.2', attributes: { unit_of_measurement: 'V' } },
      { entityId: 'sensor.deye_battery_temperature', state: '28', attributes: { unit_of_measurement: '°C' } },
      { entityId: 'sensor.deye_load_power', state: '540', attributes: { unit_of_measurement: 'W' } },
      { entityId: 'sensor.deye_load_frequency', state: '50.0', attributes: { unit_of_measurement: 'Hz' } },
      { entityId: 'sensor.deye_daily_battery_charge', state: '3.4', attributes: { unit_of_measurement: 'kWh' } },
      { entityId: 'sensor.deye_daily_battery_discharge', state: '2.1', attributes: { unit_of_measurement: 'kWh' } },
      { entityId: 'sensor.deye_grid_power', state: '428', attributes: { unit_of_measurement: 'W' } },
      { entityId: 'sensor.deye_battery_current', state: '-0.81', attributes: { unit_of_measurement: 'A' } },
    ]
    const r = await get()
    config.ha.token = prev
    deyeDeps.read = undefined
    assert.equal(r.statusCode, 200)
    const body = JSON.parse(r.body)
    assert.equal(body.available, true)
    assert.deepEqual(body.pvPower, { value: 1234, unit: 'W' })
    assert.deepEqual(body.batterySoc, { value: 87, unit: '%' })
    assert.deepEqual(body.batteryVoltage, { value: 53.2, unit: 'V' })
    assert.deepEqual(body.loadFrequency, { value: 50, unit: 'Hz' })
    assert.deepEqual(body.dailyBatteryDischarge, { value: 2.1, unit: 'kWh' })
    assert.deepEqual(body.gridPower, { value: 428, unit: 'W' })
    assert.deepEqual(body.batteryCurrent, { value: -0.81, unit: 'A' })
  })

  it('сенсор не пришёл в ответе HA — поле null, остальные не трогает', async () => {
    const prev = config.ha.token
    config.ha.token = 'test-token'
    deyeDeps.read = async () => [{ entityId: 'sensor.deye_pv_power', state: '500', attributes: { unit_of_measurement: 'W' } }]
    const r = await get()
    config.ha.token = prev
    deyeDeps.read = undefined
    const body = JSON.parse(r.body)
    assert.deepEqual(body.pvPower, { value: 500, unit: 'W' })
    assert.deepEqual(body.batterySoc, { value: null, unit: null })
  })

  it('HA недоступен (readDeyeStates бросает) — available: false, не 500', async () => {
    const prev = config.ha.token
    config.ha.token = 'test-token'
    deyeDeps.read = async () => {
      throw new Error('boom')
    }
    const r = await get()
    config.ha.token = prev
    deyeDeps.read = undefined
    assert.equal(r.statusCode, 200)
    assert.equal(JSON.parse(r.body).available, false)
  })
})

describe('GET /api/deye/history (спарклайны плиток, редизайн 2026-12-10)', () => {
  const getHistory = () => app.inject({ method: 'GET', url: '/api/deye/history', cookies: { [SESSION_COOKIE]: SID } })

  it('без входа — 401', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/deye/history' })
    assert.equal(r.statusCode, 401)
  })

  it('deye-monitor недоступен (history бросает) — все поля пустые массивы, не 500', async () => {
    deyeHistoryCache.clear()
    deyeDeps.history = async () => {
      throw new Error('ECONNREFUSED')
    }
    const r = await getHistory()
    deyeDeps.history = undefined
    assert.equal(r.statusCode, 200)
    const body = JSON.parse(r.body)
    assert.deepEqual(body.batteryPower, [])
    assert.deepEqual(body.gridPower, [])
    assert.deepEqual(body.pvPower, [])
  })

  // строки в разных 144-секундных интервалах (12 ч / 300) — прореживание их не сливает
  it('реальные строки — раскладывает по тем же ключам, что /api/deye/status, pvPower всегда пустой', async () => {
    deyeDeps.history = async () => [
      { ts: 1, pv_power_total: 0, battery_power: -100, battery_soc: 80, battery_voltage: 53, battery_current: -2, battery_temp: 25, grid_power: 10, ups_load_power: 300, load_power: 999, load_frequency: 50, daily_battery_charge_kwh: 1, daily_battery_discharge_kwh: 2 },
      { ts: 1000, pv_power_total: 0, battery_power: -120, battery_soc: 81, battery_voltage: 53.1, battery_current: -2.1, battery_temp: 25, grid_power: 12, ups_load_power: 310, load_power: 999, load_frequency: 50, daily_battery_charge_kwh: 1, daily_battery_discharge_kwh: 2 },
    ]
    const r = await getHistory()
    deyeDeps.history = undefined
    assert.equal(r.statusCode, 200)
    const body = JSON.parse(r.body)
    assert.deepEqual(body.batteryPower, [-100, -120])
    assert.deepEqual(body.batterySoc, [80, 81])
    assert.deepEqual(body.gridPower, [10, 12])
    // loadPower берёт ups_load_power, не load_power (та же нормализация, что и в /api/deye/status)
    assert.deepEqual(body.loadPower, [300, 310])
    assert.deepEqual(body.pvPower, []) // панелей нет, плитки нет — история не считается вовсе
  })

  it('прореживание: 1000 «сырых» строк (как при опросе раз в 2с) схлопываются не больше чем до 300 точек', async () => {
    deyeDeps.history = async () =>
      Array.from({ length: 1000 }, (_, i) => ({
        ts: i, pv_power_total: 0, battery_power: i, battery_soc: 0, battery_voltage: 0, battery_current: 0,
        battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 0,
        daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0,
      }))
    const r = await getHistory()
    deyeDeps.history = undefined
    const body = JSON.parse(r.body)
    // ≤ 301: HISTORY_MAX_POINTS + последняя строка, которая добавляется всегда (см. тест ниже)
    assert.ok(body.batteryPower.length <= 301, `не больше 301 точки, получили ${body.batteryPower.length}`)
    // средние по интервалам 144 с (12 ч / 300), выровненным по эпохе: 0…143 → среднее 71.5
    assert.equal(body.batteryPower[0], 71.5)
    // ts — метки времени точек (среднее по интервалу), той же длины, что и остальные массивы
    assert.equal(body.ts.length, body.batteryPower.length)
    assert.equal(body.ts[0], 72)
  })

  it('прореживание стабильно: новые строки не меняют уже прошедшие точки (форма линий не дёргается)', async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({
      ts: 1_000_000 + i * 3, pv_power_total: 0, battery_power: (i * 37) % 101, battery_soc: 0, battery_voltage: 0, battery_current: 0,
      battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 0, daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0,
    }))
    deyeDeps.history = async () => rows(5000)
    const a = JSON.parse((await getHistory()).body)
    deyeDeps.history = async () => rows(5013)
    const b = JSON.parse((await getHistory()).body)
    deyeDeps.history = undefined
    // все полные интервалы, кроме последнего (он ещё дописывается) и добавленной «сейчас», совпадают
    const k = a.ts.length - 2
    assert.deepEqual(b.ts.slice(0, k), a.ts.slice(0, k))
    assert.deepEqual(b.batteryPower.slice(0, k), a.batteryPower.slice(0, k))
  })

  it('прореживание не теряет самую свежую точку (правый край графика = «сейчас»)', async () => {
    // 999 строк: шаг 5, индексы 0,5,…,995 — без явного добавления последняя (998) выпала бы
    deyeDeps.history = async () =>
      Array.from({ length: 999 }, (_, i) => ({
        ts: i, pv_power_total: 0, battery_power: i, battery_soc: 0, battery_voltage: 0, battery_current: 0,
        battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 0,
        daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0,
      }))
    const r = await getHistory()
    deyeDeps.history = undefined
    const body = JSON.parse(r.body)
    assert.equal(body.ts.at(-1), 998)
    assert.equal(body.batteryPower.at(-1), 998)
  })

  it('напряжение и частота сети — в истории (gridVoltage/gridFrequency), старые строки без них — 0', async () => {
    deyeDeps.history = async () => [
      { ts: 1, pv_power_total: 0, battery_power: 0, battery_soc: 0, battery_voltage: 0, battery_current: 0, battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 50, daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0, grid_voltage_l1: 230.4, grid_frequency: 49.98 },
      { ts: 1000, pv_power_total: 0, battery_power: 0, battery_soc: 0, battery_voltage: 0, battery_current: 0, battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 50, daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0 },
    ]
    const body = JSON.parse((await getHistory()).body)
    deyeDeps.history = undefined
    assert.deepEqual(body.gridVoltage.slice(-2), [230.4, 0])
    assert.deepEqual(body.gridFrequency.slice(-2), [49.98, 0])
  })
})

describe('GET /api/deye/grid (свет есть / света нет)', () => {
  const getGrid = () => app.inject({ method: 'GET', url: '/api/deye/grid', cookies: { [SESSION_COOKIE]: SID } })
  // 14.12.2026 10:00 по Киеву (UTC+2) = 08:00 UTC; полночь по Киеву = 13.12 22:00 UTC
  const NOW = Date.UTC(2026, 11, 14, 8, 0, 0)
  const MIDNIGHT = Date.UTC(2026, 11, 13, 22, 0, 0) / 1000
  it('без входа — 401', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/api/deye/grid' })).statusCode, 401)
  })
  it('deye-monitor недоступен или без /api/grid — available: false, не 500', async () => {
    deyeDeps.grid = async () => {
      throw new Error('404')
    }
    const r = await getGrid()
    deyeDeps.grid = undefined
    assert.equal(r.statusCode, 200)
    assert.equal(JSON.parse(r.body).available, false)
  })
  it('света нет сейчас: с какого момента; за сегодня — отключения, задевшие день, и время без света с полуночи', async () => {
    deyeDeps.now = () => NOW
    deyeDeps.grid = async (h) => {
      assert.equal(h, 48)
      return {
        on: false, since: MIDNIGHT + 6 * 3600, since_exact: true, voltage: 1.2, frequency: 0,
        outages: [
          [MIDNIGHT - 30 * 3600, MIDNIGHT - 27 * 3600], // вчера — не считается
          [MIDNIGHT - 2 * 3600, MIDNIGHT + 1 * 3600], // через полночь — считается только 1 ч сегодня
          [MIDNIGHT + 6 * 3600, null], // идёт сейчас: 06:00 → 10:00 = 4 ч
        ],
      }
    }
    const body = JSON.parse((await getGrid()).body)
    deyeDeps.grid = undefined
    deyeDeps.now = undefined
    assert.equal(body.available, true)
    assert.equal(body.on, false)
    assert.equal(body.since, MIDNIGHT + 6 * 3600)
    assert.deepEqual(body.today, { count: 2, offSeconds: 5 * 3600 })
    assert.equal(body.outages.length, 3)
  })
  it('полночь по Киеву — и зимой, и летом', async () => {
    const { kyivMidnight } = await import('./deye.js')
    assert.equal(kyivMidnight(NOW / 1000), MIDNIGHT)
    // 1 июля 00:30 по Киеву (UTC+3) = 30.06 21:30 UTC → полночь 30.06 21:00 UTC
    assert.equal(kyivMidnight(Date.UTC(2026, 5, 30, 21, 30) / 1000), Date.UTC(2026, 5, 30, 21, 0) / 1000)
  })
})

describe('/api/deye/history?hours= и /api/deye/period (переключатель 6/12/24 ч, восьмой раунд)', () => {
  const getH = (q: string) => app.inject({ method: 'GET', url: `/api/deye/history${q}`, cookies: { [SESSION_COOKIE]: SID } })
  const getPeriod = () => app.inject({ method: 'GET', url: '/api/deye/period', cookies: { [SESSION_COOKIE]: SID } })
  const putPeriod = (body: unknown) => app.inject({ method: 'PUT', url: '/api/deye/period', cookies: { [SESSION_COOKIE]: SID }, payload: body as object })
  // какой период реально ушёл в deye-monitor (fetchHistory подменён)
  const asked = async (q: string) => {
    let got: number | undefined
    deyeDeps.history = async (hours) => {
      got = hours
      return []
    }
    const r = await getH(q)
    deyeDeps.history = undefined
    assert.equal(r.statusCode, 200)
    return got
  }

  for (const h of [6, 12, 24]) {
    it(`hours=${h} — уходит в deye-monitor как есть`, async () => {
      assert.equal(await asked(`?hours=${h}`), h)
    })
  }
  it('без hours — период по умолчанию, 12 ч', async () => {
    assert.equal(await asked(''), 12)
  })
  it('недопустимый hours (48, 0, abc) — не 400, а 12 ч (как alertDays у /api/bots)', async () => {
    for (const q of ['?hours=48', '?hours=0', '?hours=abc']) assert.equal(await asked(q), 12, q)
  })
  it('свежая последняя точка сохраняется при любом периоде', async () => {
    deyeDeps.history = async () =>
      Array.from({ length: 999 }, (_, i) => ({
        ts: i, pv_power_total: 0, battery_power: i, battery_soc: 0, battery_voltage: 0, battery_current: 0,
        battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 0,
        daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0,
      }))
    const r = await getH('?hours=6')
    deyeDeps.history = undefined
    assert.equal(JSON.parse(r.body).ts.at(-1), 998)
  })

  it('период: без входа — 401', async () => {
    assert.equal((await app.inject({ method: 'PUT', url: '/api/deye/period', payload: { hours: 6 } })).statusCode, 401)
  })
  it('период: ничего не сохранено — 12', async () => {
    assert.deepEqual(JSON.parse((await getPeriod()).body), { hours: 12 })
  })
  it('период: сохраняется и читается обратно', async () => {
    for (const h of [6, 24, 12]) {
      const r = await putPeriod({ hours: h })
      assert.equal(r.statusCode, 200)
      assert.deepEqual(JSON.parse((await getPeriod()).body), { hours: h })
    }
  })
  it('прореживание просится у deye-monitor: bucket = период/300 с, живой режим — minutes=5', async () => {
    const seen: unknown[] = []
    deyeDeps.history = async (hours, q) => {
      seen.push([hours, q])
      return []
    }
    for (const q of ['?hours=6', '?hours=24', '?minutes=5']) await getH(q)
    deyeDeps.history = undefined
    assert.deepEqual(seen, [[6, { bucket: 72 }], [24, { bucket: 288 }], [1, { minutes: 5 }]])
  })
  it('deye-monitor не ответил — последний удачный ряд этого периода с stale, а не пустота', async () => {
    deyeHistoryCache.clear()
    const row = { ts: 100, pv_power_total: 0, battery_power: 42, battery_soc: 0, battery_voltage: 0, battery_current: 0, battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 0, daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0 }
    deyeDeps.history = async () => [row]
    const ok = JSON.parse((await getH('?hours=24')).body)
    deyeDeps.history = async () => {
      throw new Error('timeout')
    }
    const failed = JSON.parse((await getH('?hours=24')).body)
    const other = JSON.parse((await getH('?hours=6')).body)
    deyeDeps.history = undefined
    assert.deepEqual(ok.batteryPower, [42])
    assert.equal(ok.stale, undefined)
    assert.deepEqual(failed.batteryPower, [42])
    assert.equal(failed.stale, true)
    assert.deepEqual(other.batteryPower, [])
  })
  it('живой режим: minutes=5 — час из deye-monitor, наружу только последние 5 минут, без прореживания', async () => {
    let got: number | undefined
    const now = Math.floor(Date.now() / 1000)
    deyeDeps.history = async (hours) => {
      got = hours
      return Array.from({ length: 1200 }, (_, i) => ({
        ts: now - 3600 + i * 3, pv_power_total: 0, battery_power: i, battery_soc: 0, battery_voltage: 0, battery_current: 0,
        battery_temp: 0, grid_power: 0, ups_load_power: 0, load_power: 0, load_frequency: 0,
        daily_battery_charge_kwh: 0, daily_battery_discharge_kwh: 0,
      }))
    }
    const body = JSON.parse((await getH('?minutes=5')).body)
    deyeDeps.history = undefined
    assert.equal(got, 1)
    assert.ok(body.ts.length >= 99 && body.ts.length <= 101, String(body.ts.length))
    assert.ok(body.ts[0] >= now - 300)
    assert.deepEqual(body.ts.slice(1).map((t: number, i: number) => t - body.ts[i]), Array(body.ts.length - 1).fill(3))
  })
  it('период: живой режим 5 минут сохраняется и читается как { minutes: 5 }', async () => {
    assert.equal((await putPeriod({ minutes: 5 })).statusCode, 200)
    assert.deepEqual(JSON.parse((await getPeriod()).body), { minutes: 5 })
    for (const body of [{ minutes: 10 }, { minutes: 5, hours: 6 }]) assert.equal((await putPeriod(body)).statusCode, 400, JSON.stringify(body))
    assert.deepEqual(JSON.parse((await getPeriod()).body), { minutes: 5 })
    await putPeriod({ hours: 12 })
  })
  it('период: недопустимое значение — 400, сохранённое не меняется', async () => {
    await putPeriod({ hours: 6 })
    // лишние поля не проверяем: Ajv в Fastify по умолчанию их молча вырезает (removeAdditional), как и у /deye/view
    for (const body of [{ hours: 48 }, { hours: 0 }, {}]) assert.equal((await putPeriod(body)).statusCode, 400, JSON.stringify(body))
    assert.deepEqual(JSON.parse((await getPeriod()).body), { hours: 6 })
  })
})

describe('/api/deye/view (подпись/значок/цвет плиток Deye)', () => {
  const getView = () => app.inject({ method: 'GET', url: '/api/deye/view', cookies: { [SESSION_COOKIE]: SID } })
  const putView = (id: string, body: unknown) => app.inject({ method: 'PUT', url: `/api/deye/view/${id}`, cookies: { [SESSION_COOKIE]: SID }, payload: body })

  it('без входа — 401', async () => {
    const r = await app.inject({ method: 'PUT', url: '/api/deye/view/deye-battery-power', payload: { label: 'x', icon: 'power', color: 'emerald' } })
    assert.equal(r.statusCode, 401)
  })
  it('ничего не сохранено — пустая карта', async () => {
    assert.deepEqual(JSON.parse((await getView()).body), {})
  })
  it('сохраняет вид плитки и возвращает всю карту', async () => {
    const r = await putView('deye-battery-power', { label: 'Аккумулятор', icon: 'power', color: 'emerald' })
    assert.equal(r.statusCode, 200)
    assert.deepEqual(JSON.parse(r.body), { 'deye-battery-power': { label: 'Аккумулятор', icon: 'power', color: 'emerald' } })
    assert.deepEqual(JSON.parse((await getView()).body), { 'deye-battery-power': { label: 'Аккумулятор', icon: 'power', color: 'emerald' } })
  })
  it('неизвестный id плитки — 400', async () => {
    assert.equal((await putView('not-a-tile', { label: 'x', icon: 'sparkles', color: 'orange' })).statusCode, 400)
  })
  it('deye-pv-power (убрана — солнечных панелей нет) — тоже неизвестная плитка, 400', async () => {
    assert.equal((await putView('deye-pv-power', { label: 'x', icon: 'sparkles', color: 'orange' })).statusCode, 400)
  })
  it('deye-load-frequency (объединена с deye-grid-power, редизайн 2026-12-10) — тоже неизвестная плитка, 400', async () => {
    assert.equal((await putView('deye-load-frequency', { label: 'x', icon: 'sparkles', color: 'orange' })).statusCode, 400)
  })
  it('новые плитки (Сеть/Ток батареи) — известные, сохраняются', async () => {
    const r1 = await putView('deye-grid-power', { label: 'Сеть', icon: 'socket', color: 'orange' })
    assert.equal(r1.statusCode, 200)
    const r2 = await putView('deye-battery-current', { label: 'Ток батареи', icon: 'sparkles', color: 'brown' })
    assert.equal(r2.statusCode, 200)
    const body = JSON.parse(r2.body)
    assert.deepEqual(body['deye-grid-power'], { label: 'Сеть', icon: 'socket', color: 'orange' })
    assert.deepEqual(body['deye-battery-current'], { label: 'Ток батареи', icon: 'sparkles', color: 'brown' })
  })
  it('пустая/слишком длинная подпись, неизвестный значок или цвет — 400', async () => {
    for (const body of [
      { label: '', icon: 'sparkles', color: 'orange' },
      { label: 'x'.repeat(41), icon: 'sparkles', color: 'orange' },
      { label: 'x', icon: 'not-an-icon', color: 'orange' },
      { label: 'x', icon: 'sparkles', color: 'not-a-color' },
    ])
      assert.equal((await putView('deye-battery-soc', body)).statusCode, 400, JSON.stringify(body))
  })
})

describe('/api/deye/stats, /today, /days (экран Deye, 2026-12-17): прокси к deye-monitor', () => {
  const calls: string[] = []
  const auth = { cookies: { [SESSION_COOKIE]: SID } }
  const inject = (url: string) => app.inject({ method: 'GET', url, ...auth })

  it('без входа — 401', async () => {
    for (const url of ['/api/deye/stats', '/api/deye/today', '/api/deye/days']) assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401)
  })

  it('допустимые параметры уходят в deye-monitor как есть, ответ — с available: true', async () => {
    deyeDeps.monitor = async (p) => (calls.push(p), { echo: p })
    for (const r of ['6h', '12h', '24h', '7d', '30d']) {
      const res = await inject(`/api/deye/stats?range=${r}`)
      assert.equal(res.statusCode, 200)
      assert.deepEqual(JSON.parse(res.body), { available: true, echo: `/api/stats?range=${r}` })
    }
    assert.equal(JSON.parse((await inject('/api/deye/stats')).body).echo, '/api/stats?range=12h')
    assert.equal(JSON.parse((await inject('/api/deye/today')).body).echo, '/api/today')
    assert.equal(JSON.parse((await inject('/api/deye/days?days=30')).body).echo, '/api/days?days=30')
    assert.equal(JSON.parse((await inject('/api/deye/days')).body).echo, '/api/days?days=7')
  })

  it('мусор в параметрах — 400, в deye-monitor не уходит', async () => {
    calls.length = 0
    for (const url of ['/api/deye/stats?range=48h', '/api/deye/stats?range=6h%26x=1', '/api/deye/days?days=14', '/api/deye/days?days=abc']) {
      assert.equal((await inject(url)).statusCode, 400, url)
    }
    assert.equal(calls.length, 0)
  })

  it('deye-monitor недоступен или старой версии — available: false, не 500', async () => {
    deyeDeps.monitor = async () => {
      throw new Error('HTTP 404')
    }
    for (const url of ['/api/deye/stats?range=24h', '/api/deye/today', '/api/deye/days?days=7']) {
      const res = await inject(url)
      assert.equal(res.statusCode, 200)
      assert.deepEqual(JSON.parse(res.body), { available: false })
    }
    deyeDeps.monitor = undefined
  })
})
