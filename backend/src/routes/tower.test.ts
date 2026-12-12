// Тесты /api/tower/status и /api/tower/command (карточка «TOWER» на вкладке «Универсальный») — HA подставляется
// через towerDeps.api / readTowerStates не подменяется напрямую (чтение идёт через getJson HTTP, поэтому статус
// тестируется через towerDeps.api только для команд; для чтения используем тот же приём, что у deye.test.ts,
// но так как readTowerStates — не инъектируемая зависимость (как readDeyeStates/deyeDeps.read), тестируем
// только то, что без токена HA статус пустой, и полный разбор процентов/preset_mode — через HTTP-подставу ниже.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import http from 'node:http'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-tower-'))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { db } = await import('../db.js')
const { towerRoutes, towerDeps } = await import('./tower.js')
const { SESSION_COOKIE } = await import('../auth.js')
const { config } = await import('../config.js')

const app = Fastify()
await app.register(cookie)
app.decorateRequest('clientIp', '')
app.addHook('onRequest', async (req) => void (req.clientIp = '127.0.0.1'))
await app.register(towerRoutes)
const SID = 'test-session-tower'
const now = Date.now()
db.prepare('INSERT INTO sessions (id_hash, created_at, expires_at, last_seen, ip, user_agent, source, second_factor) VALUES (?,?,?,?,?,?,?,?)').run(
  createHash('sha256').update(SID).digest('hex'), now, now + 3_600_000, now, '127.0.0.1', 't', 'external', 1,
)
after(() => app.close())

const get = () => app.inject({ method: 'GET', url: '/api/tower/status', cookies: { [SESSION_COOKIE]: SID } })
const post = (action: unknown, value?: unknown) => app.inject({ method: 'POST', url: '/api/tower/command', cookies: { [SESSION_COOKIE]: SID }, payload: { action, value } })

describe('GET /api/tower/status', () => {
  it('без входа — 401', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/tower/status' })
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
    assert.deepEqual(body.pm1, { value: null, unit: null })
    assert.deepEqual(body.humidity, { value: null, unit: null })
    assert.deepEqual(body.temperature, { value: null, unit: null })
    assert.equal(body.speed, null)
    assert.equal(body.speedSteps, 9)
  })
})

// Подставной HA-сервер только для states (/api/states) — тот же приём, что readTvEntities тестируют напрямую
// через HTTP в smarthomeHa.test.ts: readTowerStates ходит по getJson(url, '/api/states', token), поэтому проще
// поднять настоящий http.Server, чем подменять внутренний транспорт (он не экспортируется для tower).
describe('GET /api/tower/status — читает состояние вентилятора и сенсоров', () => {
  let server: http.Server
  let baseUrl: string
  before(async () => {
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify([
          { entity_id: 'fan.tower_fan', state: 'on', attributes: { preset_modes: ['manual', 'auto'], percentage: 44, percentage_step: 11.111111111111111, preset_mode: 'manual' } },
          { entity_id: 'sensor.tower_pm1', state: '12', attributes: { unit_of_measurement: 'μg/m³' } },
          { entity_id: 'sensor.tower_pm2_5', state: '18', attributes: { unit_of_measurement: 'μg/m³' } },
          { entity_id: 'sensor.tower_pm10', state: '20', attributes: { unit_of_measurement: 'μg/m³' } },
          { entity_id: 'sensor.tower_volatile_organic_compounds_parts', state: '120', attributes: { unit_of_measurement: 'ppb' } },
          { entity_id: 'sensor.wellbeing_tower_humidity', state: '52', attributes: { unit_of_measurement: '%' } },
          { entity_id: 'sensor.wellbeing_tower_temp', state: '20', attributes: { unit_of_measurement: '°C' } },
        ]),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })
  after(() => void server.close())

  it('разбирает percentage в speed (1-9), preset_mode и сенсоры', async () => {
    const prevUrl = config.ha.url
    const prevToken = config.ha.token
    config.ha.url = baseUrl
    config.ha.token = 'test-token'
    const r = await get()
    config.ha.url = prevUrl
    config.ha.token = prevToken
    assert.equal(r.statusCode, 200)
    const body = JSON.parse(r.body)
    assert.equal(body.available, true)
    assert.equal(body.on, true)
    assert.equal(body.mode, 'manual')
    assert.equal(body.speed, 4) // 44% от 100, 9 ступеней -> round(44/100*9) = 4
    assert.equal(body.speedSteps, 9)
    assert.deepEqual(body.pm1, { value: 12, unit: 'μg/m³' })
    assert.deepEqual(body.pm25, { value: 18, unit: 'μg/m³' })
    assert.deepEqual(body.pm10, { value: 20, unit: 'μg/m³' })
    assert.deepEqual(body.tvoc, { value: 120, unit: 'ppb' })
    assert.deepEqual(body.humidity, { value: 52, unit: '%' })
    assert.deepEqual(body.temperature, { value: 20, unit: '°C' })
  })
})

describe('GET /api/tower/history', () => {
  it('без входа — 401', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/tower/history' })
    assert.equal(r.statusCode, 401)
  })

  it('нет токена HA — пустая история для обоих полей', async () => {
    const prev = config.ha.token
    config.ha.token = ''
    const r = await app.inject({ method: 'GET', url: '/api/tower/history', cookies: { [SESSION_COOKIE]: SID } })
    config.ha.token = prev
    assert.equal(r.statusCode, 200)
    assert.deepEqual(JSON.parse(r.body), { temperature: [], humidity: [] })
  })

  it('распределяет точки по entityId из readTowerHistory (towerDeps.history), независимо от порядка рядов', async () => {
    const prevToken = config.ha.token
    config.ha.token = 'test-token'
    towerDeps.history = async (opts) => {
      assert.deepEqual([...opts.entityIds], ['sensor.wellbeing_tower_temp', 'sensor.wellbeing_tower_humidity'])
      assert.equal(opts.hours, 12)
      // нарочно в обратном порядке — loadHistory должен сопоставлять по entityId, а не по индексу
      return [
        { entityId: 'sensor.wellbeing_tower_humidity', points: [{ ts: 1000, value: 52 }] },
        { entityId: 'sensor.wellbeing_tower_temp', points: [{ ts: 1000, value: 20 }, { ts: 2000, value: 21 }] },
      ]
    }
    const r = await app.inject({ method: 'GET', url: '/api/tower/history', cookies: { [SESSION_COOKIE]: SID } })
    config.ha.token = prevToken
    towerDeps.history = undefined
    assert.equal(r.statusCode, 200)
    assert.deepEqual(JSON.parse(r.body), {
      temperature: [{ ts: 1000, value: 20 }, { ts: 2000, value: 21 }],
      humidity: [{ ts: 1000, value: 52 }],
    })
  })

  it('readTowerHistory падает (HA недоступен) — пустая история, не 500', async () => {
    const prevToken = config.ha.token
    config.ha.token = 'test-token'
    towerDeps.history = async () => {
      throw new Error('HA недоступен')
    }
    const r = await app.inject({ method: 'GET', url: '/api/tower/history', cookies: { [SESSION_COOKIE]: SID } })
    config.ha.token = prevToken
    towerDeps.history = undefined
    assert.equal(r.statusCode, 200)
    assert.deepEqual(JSON.parse(r.body), { temperature: [], humidity: [] })
  })
})

describe('POST /api/tower/command', () => {
  it('без входа — 401', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/tower/command', payload: { action: 'power', value: 'on' } })
    assert.equal(r.statusCode, 401)
  })

  it('нет токена HA — 409', async () => {
    const prev = config.ha.token
    config.ha.token = ''
    const r = await post('power', 'on')
    config.ha.token = prev
    assert.equal(r.statusCode, 409)
  })

  it('недопустимое действие/значение — 400', async () => {
    await new Promise((r) => setTimeout(r, 1100)) // свежее окно лимита
    const prev = config.ha.token
    config.ha.token = 'test-token'
    assert.equal((await post('power', 'maybe')).statusCode, 400)
    assert.equal((await post('mode', 'smart')).statusCode, 400)
    assert.equal((await post('speed', 0)).statusCode, 400)
    assert.equal((await post('speed', 10)).statusCode, 400)
    assert.equal((await post('speed', 3.5)).statusCode, 400)
    config.ha.token = prev
  })

  it('power/mode/speed — вызывает ровно нужный сервис с нужными данными, только для fan.tower_fan', async () => {
    await new Promise((r) => setTimeout(r, 1100)) // свежее окно лимита
    const prevToken = config.ha.token
    config.ha.token = 'test-token'
    const calls: { domain: string; service: string; entityId: string; data?: Record<string, unknown> }[] = []
    towerDeps.api = async (opts) => void calls.push({ domain: opts.domain, service: opts.service, entityId: opts.entityId, data: opts.data })
    // speed сверяет применённый percentage через readback (verifySpeedApplied) — отдаём сразу «сошедшееся»
    // значение (100%, как и должно получиться для speed=9), чтобы проверка прошла с первой попытки без
    // реальной паузы; sleep подменяем на мгновенный, иначе тест ждал бы реальные 1500мс
    towerDeps.read = async () => [{ entityId: 'fan.tower_fan', state: 'on', attributes: { percentage: 100 } }]
    towerDeps.sleep = async () => {}

    await post('power', 'on')
    await post('power', 'off')
    await post('mode', 'auto')
    await post('speed', 9)

    config.ha.token = prevToken
    towerDeps.api = undefined
    towerDeps.read = undefined
    towerDeps.sleep = undefined

    assert.deepEqual(calls[0], { domain: 'fan', service: 'turn_on', entityId: 'fan.tower_fan', data: undefined })
    assert.deepEqual(calls[1], { domain: 'fan', service: 'turn_off', entityId: 'fan.tower_fan', data: undefined })
    assert.deepEqual(calls[2], { domain: 'fan', service: 'set_preset_mode', entityId: 'fan.tower_fan', data: { preset_mode: 'auto' } })
    assert.deepEqual(calls[3], { domain: 'fan', service: 'set_percentage', entityId: 'fan.tower_fan', data: { percentage: 100 } })
  })

  // Воспроизводит реальный баг (audit_log 10.12.2026 05:08): облако Electrolux иногда отвечает на
  // fan/set_percentage 200 OK, но НЕ меняет реальную скорость устройства — без readback-проверки это осталось
  // бы незамеченным (mutateAsync на фронте резолвится как успех). Сценарий: первая readback-проверка видит
  // старый percentage (команда «проглочена» облаком), backend сам шлёт set_percentage повторно, вторая
  // проверка видит уже верное значение — итоговый ответ 200 с корректным состоянием.
  describe('POST /api/tower/command — speed: readback-проверка после set_percentage (баг из audit_log)', () => {
    it('первая попытка «проглочена» облаком (percentage не изменился) — backend сам повторяет и проверяет снова', async () => {
      await new Promise((r) => setTimeout(r, 1100)) // свежее окно лимита
      const prevToken = config.ha.token
      config.ha.token = 'test-token'
      let apiCalls = 0
      towerDeps.api = async () => void apiCalls++ // сама команда всегда «успешна» (200), как и было в реальном баге
      let readCalls = 0
      towerDeps.read = async () => {
        readCalls++
        // 1-я проверка: как будто команда не применилась (старое значение, speed=4 → 44%, а не искомые 44 для speed=4... тут цель — 100%)
        const percentage = readCalls === 1 ? 0 : 100
        return [{ entityId: 'fan.tower_fan', state: 'on', attributes: { percentage } }]
      }
      towerDeps.sleep = async () => {} // не ждать реальные 1500/2500мс в тесте

      const r = await post('speed', 9)

      config.ha.token = prevToken
      towerDeps.api = undefined
      towerDeps.read = undefined
      towerDeps.sleep = undefined

      assert.equal(r.statusCode, 200)
      assert.equal(apiCalls, 2) // исходная команда + один повтор после неудачной проверки
      assert.equal(readCalls, 3) // проверка после исходной попытки (не сошлось) + после повтора (сошлось) + loadStatus() для ответа клиенту
    })

    it('не применилось даже после повтора — 502 с понятным сообщением, не тихий успех', async () => {
      await new Promise((r) => setTimeout(r, 1100)) // свежее окно лимита
      const prevToken = config.ha.token
      config.ha.token = 'test-token'
      towerDeps.api = async () => {}
      towerDeps.read = async () => [{ entityId: 'fan.tower_fan', state: 'on', attributes: { percentage: 0 } }] // всегда «старое» значение
      towerDeps.sleep = async () => {}

      const r = await post('speed', 9)

      config.ha.token = prevToken
      towerDeps.api = undefined
      towerDeps.read = undefined
      towerDeps.sleep = undefined

      assert.equal(r.statusCode, 502)
      const body = JSON.parse(r.body)
      assert.match(body.message, /не изменил скорость/)
    })
  })

  it('rate limit: 6-я команда в ту же секунду — 429', async () => {
    await new Promise((r) => setTimeout(r, 1100)) // свежее окно лимита
    const prev = config.ha.token
    config.ha.token = 'test-token'
    towerDeps.api = async () => {}
    let last!: Awaited<ReturnType<typeof post>>
    for (let i = 0; i < 6; i++) last = await post('power', 'on')
    towerDeps.api = undefined
    config.ha.token = prev
    assert.equal(last.statusCode, 429)
  })
})
