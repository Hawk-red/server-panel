import type { FastifyInstance } from 'fastify'
import { audit } from '../audit.js'
import { requireAuth } from '../auth.js'
import { config } from '../config.js'
import { errText } from '../mask.js'
import { createRateLimiter } from '../services/smarthomeControl.js'
import { HaError, liveTowerService, readTowerStates, type TowerServiceApi } from '../services/haClient.js'
import { isTowerMetric, queryTowerHistory, queryTowerSparklines, TOWER_RANGES, type TowerRange } from '../services/towerHistory.js'

// Очиститель воздуха TOWER (Electrolux Pure A9): карточка «TOWER» на вкладке «Универсальный».
// Только эти сущности (TOWER_ENTITIES в haClient.ts), только сервисы из TOWER_SERVICES там же.
// humidity/temp — из отдельной неофициальной интеграции wellbeing (не electrolux), см. комментарий у
// TOWER_ENTITIES в haClient.ts: только чтение, на fan/set_percentage/set_preset_mode никак не влияют.
const ENTITY = {
  fan: 'fan.tower_fan',
  pm1: 'sensor.tower_pm1',
  pm25: 'sensor.tower_pm2_5',
  pm10: 'sensor.tower_pm10',
  tvoc: 'sensor.tower_volatile_organic_compounds_parts',
  humidity: 'sensor.wellbeing_tower_humidity',
  temperature: 'sensor.wellbeing_tower_temp',
  eco2: 'sensor.wellbeing_tower_eco2',
  filter: 'sensor.wellbeing_tower_filterlife',
  connection: 'binary_sensor.tower_connection_state',
} as const

// Скорость в UI — 1..9 (как в фирменном приложении Electrolux), а не «сырые» 0-100% HA — тот же приём,
// что у яркости LED-ленты (ATTR_BRIGHTNESS 0-255 → 0-100% только в backend, фронт о сырой шкале не знает).
// Текущая прошивка отдаёт percentage_step ≈ 11.111 (100/9) — ровно 9 шагов, как на макете.
const FAN_SPEED_STEPS = 9

// read/sleep/history — инъекция для тестов (тот же приём, что api ниже): по умолчанию реальные readTowerStates/
// readTowerHistory и setTimeout, тесты подменяют на мгновенные/контролируемые версии (см. tower.test.ts)
export const towerDeps: { api?: TowerServiceApi; read?: typeof readTowerStates; sleep?: (ms: number) => Promise<void> } = {}
const sleep = (ms: number) => (towerDeps.sleep ?? ((n: number) => new Promise<void>((resolve) => setTimeout(resolve, n))))(ms)
// Не больше 5 команд в секунду — как у остальных HA-карточек панели
const limiter = createRateLimiter(5, 1000)

type Field = { value: number | null; unit: string | null }
type TowerMode = 'manual' | 'auto' | null
type TowerStatus = {
  available: boolean
  /** связь прибора с облаком Electrolux (binary_sensor.tower_connection_state); null — сущности нет */
  online: boolean | null
  on: boolean
  mode: TowerMode
  speed: number | null
  speedSteps: number
  pm1: Field
  pm25: Field
  pm10: Field
  tvoc: Field
  humidity: Field
  temperature: Field
  eco2: Field
  filter: Field
}

const EMPTY_FIELD: Field = { value: null, unit: null }
const EMPTY: TowerStatus = {
  available: false,
  online: null,
  on: false,
  mode: null,
  speed: null,
  speedSteps: FAN_SPEED_STEPS,
  pm1: EMPTY_FIELD,
  pm25: EMPTY_FIELD,
  pm10: EMPTY_FIELD,
  tvoc: EMPTY_FIELD,
  humidity: EMPTY_FIELD,
  temperature: EMPTY_FIELD,
  eco2: EMPTY_FIELD,
  filter: EMPTY_FIELD,
}

async function loadStatus(): Promise<TowerStatus> {
  if (!config.ha.token) return EMPTY
  try {
    const states = await (towerDeps.read ?? readTowerStates)({ url: config.ha.url, token: config.ha.token })
    const byId = new Map(states.map((s) => [s.entityId, s]))
    const field = (entityId: string): Field => {
      const s = byId.get(entityId)
      if (!s) return EMPTY_FIELD
      const n = Number(s.state)
      const unit = typeof s.attributes.unit_of_measurement === 'string' ? s.attributes.unit_of_measurement : null
      return { value: Number.isFinite(n) ? n : null, unit }
    }
    const fan = byId.get(ENTITY.fan)
    const presetMode = fan?.attributes.preset_mode
    const percentage = Number(fan?.attributes.percentage)
    // percentage (0-100) -> speed (1..9): 0 трактуется как «минимальная ступень», а не «нет данных» —
    // устройство включено, просто на самой низкой скорости (fan.set_percentage(0) всё равно выключает его)
    const speed = Number.isFinite(percentage) ? Math.max(1, Math.min(FAN_SPEED_STEPS, Math.round((percentage / 100) * FAN_SPEED_STEPS))) : null
    const conn = byId.get(ENTITY.connection)?.state
    return {
      available: true,
      online: conn === 'on' ? true : conn === 'off' ? false : null,
      on: fan?.state === 'on',
      mode: presetMode === 'manual' || presetMode === 'auto' ? presetMode : null,
      speed,
      speedSteps: FAN_SPEED_STEPS,
      pm1: field(ENTITY.pm1),
      pm25: field(ENTITY.pm25),
      pm10: field(ENTITY.pm10),
      tvoc: field(ENTITY.tvoc),
      humidity: field(ENTITY.humidity),
      temperature: field(ENTITY.temperature),
      eco2: field(ENTITY.eco2),
      filter: field(ENTITY.filter),
    }
  } catch {
    return EMPTY
  }
}

// Живой тест (10.12.2026) показал: облако Electrolux иногда отвечает на fan/set_percentage 200 OK, но
// РЕАЛЬНО не меняет скорость устройства — особенно если команда идёт сразу вслед за другой (например
// set_preset_mode('manual') перед автоприменением скорости при переключении Smart→Manual в tower-card.tsx).
// HTTP-ошибки тут нет — mutateAsync на фронте резолвится успешно, никакого toast не будет, UI и реальное
// устройство расходятся молча. Поэтому после set_percentage отдельно проверяем по факту (readback), что
// percentage действительно сошёлся с отправленным — если нет, шлём команду ещё раз и проверяем снова;
// если не сошлось и после этого — это и есть реальная ошибка, возвращаем её клиенту (а не 200 с неверным состоянием).
const SPEED_VERIFY_DELAYS_MS = [1500, 2500] as const
// Допуск — чуть больше половины percentage_step (100/9 ≈ 11.11): наш Math.round() при конвертации сам даёт
// отклонение до половины шага от «идеального» значения, плюс небольшой запас на округление самим HA/облаком
const SPEED_MATCH_TOLERANCE = 6

async function readFanPercentage(token: string): Promise<number | null> {
  try {
    const states = await (towerDeps.read ?? readTowerStates)({ url: config.ha.url, token })
    const fan = states.find((s) => s.entityId === ENTITY.fan)
    const p = Number(fan?.attributes.percentage)
    return Number.isFinite(p) ? p : null
  } catch {
    return null
  }
}

async function verifySpeedApplied(token: string, targetPercentage: number, resend: () => Promise<void>): Promise<boolean> {
  for (let attempt = 0; attempt < SPEED_VERIFY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) {
      try {
        await resend()
      } catch {
        // повторная отправка сама упала (сеть/HA) — всё равно проверим состояние ниже: не исключено, что
        // первая попытка применилась с опозданием именно в этот момент
      }
    }
    await sleep(SPEED_VERIFY_DELAYS_MS[attempt])
    const actual = await readFanPercentage(token)
    if (actual != null && Math.abs(actual - targetPercentage) <= SPEED_MATCH_TOLERANCE) return true
  }
  return false
}

export async function towerRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth)

  app.get('/api/tower/status', async (req) => {
    audit({ ip: req.clientIp, user: 'admin', action: 'tower.status', result: 'ok' })
    return loadStatus()
  })

  // История одного показателя из своей базы (services/towerHistory.ts): ≤ 288 точек + мин/макс за период
  app.get<{ Querystring: { metric?: string; range?: string } }>('/api/tower/history', async (req, reply) => {
    const { metric, range = '24h' } = req.query
    if (!isTowerMetric(metric) || !(TOWER_RANGES as readonly string[]).includes(range)) {
      return reply.code(400).send({ message: 'Нужны metric (pm1, pm25, pm10, tvoc, humidity, temperature, eco2, filter, speed, power) и range (24h, 7d, 30d)' })
    }
    return queryTowerHistory(metric, range as TowerRange)
  })

  // Мини-графики шести карточек за 24 ч — одним запросом
  app.get('/api/tower/sparklines', async () => queryTowerSparklines())

  app.post<{ Body: { action?: unknown; value?: unknown } }>(
    '/api/tower/command',
    {
      schema: {
        body: {
          type: 'object',
          required: ['action'],
          additionalProperties: false,
          properties: {
            action: { type: 'string', enum: ['power', 'mode', 'speed'] },
            value: { type: ['string', 'number'], nullable: true },
          },
        },
      },
    },
    async (req, reply) => {
      const { action, value } = req.body
      const target = typeof action === 'string' ? action : 'unknown'
      const deny = (code: number, message: string, result: 'denied' | 'error' = 'denied') => {
        audit({ ip: req.clientIp, user: 'admin', action: 'tower.command', target, details: { value, reason: message }, result })
        return reply.code(code).send({ message })
      }
      if (!config.ha.token) return deny(409, 'Токен Home Assistant не задан', 'error')
      if (!limiter.take()) return deny(429, 'Слишком часто: не больше 5 команд в секунду', 'error')

      let call: { domain: string; service: string; entityId: string; data?: Record<string, unknown> }
      if (action === 'power' && (value === 'on' || value === 'off')) call = { domain: 'fan', service: `turn_${value}`, entityId: ENTITY.fan }
      else if (action === 'mode' && (value === 'manual' || value === 'auto')) call = { domain: 'fan', service: 'set_preset_mode', entityId: ENTITY.fan, data: { preset_mode: value } }
      else if (action === 'speed' && typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= FAN_SPEED_STEPS)
        call = { domain: 'fan', service: 'set_percentage', entityId: ENTITY.fan, data: { percentage: Math.round((value / FAN_SPEED_STEPS) * 100) } }
      else return deny(400, 'Недопустимое значение для этого действия')

      try {
        await (towerDeps.api ?? liveTowerService)({ url: config.ha.url, token: config.ha.token, ...call })

        if (action === 'speed') {
          const targetPercentage = (call.data as { percentage: number }).percentage
          const resend = () => (towerDeps.api ?? liveTowerService)({ url: config.ha.url, token: config.ha.token!, ...call })
          const applied = await verifySpeedApplied(config.ha.token, targetPercentage, resend)
          if (!applied) {
            const message = 'Home Assistant принял команду, но вентилятор не изменил скорость (похоже на задержку в облаке Electrolux) — попробуйте ещё раз'
            audit({ ip: req.clientIp, user: 'admin', action: 'tower.command', target, details: { value, entity: call.entityId, error: 'скорость не применилась после проверки и повторной отправки' }, result: 'error' })
            return reply.code(502).send({ message })
          }
        }

        audit({ ip: req.clientIp, user: 'admin', action: 'tower.command', target, details: { value, entity: call.entityId }, result: 'ok' })
        return await loadStatus()
      } catch (e) {
        const message = errText(e).split('\n')[0] || 'Ошибка Home Assistant'
        audit({ ip: req.clientIp, user: 'admin', action: 'tower.command', target, details: { value, entity: call.entityId, error: message }, result: 'error' })
        return reply.code(e instanceof HaError && e.status === 'unavailable' ? 503 : 502).send({ message })
      }
    }
  )
}
