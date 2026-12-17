// История показаний очистителя TOWER: опрос HA раз в минуту → tower_raw (48 ч) → tower_5m (90 дней).
// Таблицы — services/towerSchema.ts. Читается через GET /api/tower/history и /api/tower/sparklines (routes/tower.ts).
// Один запрос /api/states за раз (readTowerStates), те же сущности, что у карточки, — HA не нагружается
// сильнее, чем открытая вкладка (та опрашивает каждые 3 с).
import type { FastifyBaseLogger } from 'fastify'
import { config } from '../config.js'
import { db } from '../db.js'
import { readTowerStates, type TowerState } from './haClient.js'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const BUCKET = 5 * MIN

export const TOWER_RETENTION = { raw: 48 * HOUR, m5: 90 * DAY }
export const TOWER_POLL_MS = MIN
export const TOWER_FAN_STEPS = 9

// Метрика → сущность HA. PM и TVOC — официальная интеграция electrolux (как на карточке), остальное — wellbeing.
export const TOWER_METRICS = ['pm1', 'pm25', 'pm10', 'tvoc', 'humidity', 'temperature', 'eco2', 'filter', 'speed', 'power'] as const
export type TowerMetric = (typeof TOWER_METRICS)[number]
export const TOWER_SENSOR_ENTITY: Record<Exclude<TowerMetric, 'speed' | 'power'>, string> = {
  pm1: 'sensor.tower_pm1',
  pm25: 'sensor.tower_pm2_5',
  pm10: 'sensor.tower_pm10',
  tvoc: 'sensor.tower_volatile_organic_compounds_parts',
  humidity: 'sensor.wellbeing_tower_humidity',
  temperature: 'sensor.wellbeing_tower_temp',
  eco2: 'sensor.wellbeing_tower_eco2',
  filter: 'sensor.wellbeing_tower_filterlife',
}
export const TOWER_FAN_ENTITY = 'fan.tower_fan'

export const isTowerMetric = (v: unknown): v is TowerMetric => typeof v === 'string' && (TOWER_METRICS as readonly string[]).includes(v)

/** percentage HA (0–100) → ступень 1..9; та же формула, что у /api/tower/status */
export const speedFromPercentage = (p: number) => Math.max(1, Math.min(TOWER_FAN_STEPS, Math.round((p / 100) * TOWER_FAN_STEPS)))

/** Одна точка опроса из ответа /api/states: только числа; unavailable/unknown — пропуск (на графике будет разрыв) */
export function extractTowerSample(states: TowerState[]): Partial<Record<TowerMetric, number>> {
  const byId = new Map(states.map((s) => [s.entityId, s]))
  const out: Partial<Record<TowerMetric, number>> = {}
  for (const [metric, entityId] of Object.entries(TOWER_SENSOR_ENTITY) as [TowerMetric, string][]) {
    const s = byId.get(entityId)
    if (!s || s.state.trim() === '') continue
    const n = Number(s.state)
    if (Number.isFinite(n)) out[metric] = n
  }
  const fan = byId.get(TOWER_FAN_ENTITY)
  if (fan && (fan.state === 'on' || fan.state === 'off')) {
    out.power = fan.state === 'on' ? 1 : 0
    const p = Number(fan.attributes.percentage)
    if (fan.state === 'on' && Number.isFinite(p)) out.speed = speedFromPercentage(p)
  }
  return out
}

const insertRaw = db.prepare('INSERT OR REPLACE INTO tower_raw (metric, ts, value) VALUES (?, ?, ?)')
const insertMany = db.transaction((ts: number, values: Partial<Record<TowerMetric, number>>) => {
  for (const [metric, value] of Object.entries(values)) if (Number.isFinite(value)) insertRaw.run(metric, ts, value)
})
// Пересчёт последних 5-минутных интервалов, включая текущий неполный (INSERT OR REPLACE — идемпотентно):
// график «24 ч» всегда доходит до последней минуты
const rollup = db.prepare(`
  INSERT OR REPLACE INTO tower_5m (metric, ts, avg, min, max, n)
  SELECT metric, (ts / ${BUCKET}) * ${BUCKET} AS b, AVG(value), MIN(value), MAX(value), COUNT(*)
  FROM tower_raw WHERE ts >= ? GROUP BY metric, b`)
const pruneRaw = db.prepare('DELETE FROM tower_raw WHERE ts < ?')
const prune5m = db.prepare('DELETE FROM tower_5m WHERE ts < ?')

export function writeTowerSample(ts: number, values: Partial<Record<TowerMetric, number>>) {
  insertMany(ts, values)
  rollup.run(Math.floor(ts / BUCKET) * BUCKET - 2 * BUCKET)
}

export function pruneTowerHistory(now = Date.now()) {
  const raw = pruneRaw.run(now - TOWER_RETENTION.raw).changes
  const m5 = prune5m.run(now - TOWER_RETENTION.m5).changes
  return { raw, m5 }
}

/** Разовая подкачка из истории HA (scripts/tower-backfill.ts): только туда, где своих данных ещё нет */
const insertBackfill = db.prepare('INSERT OR IGNORE INTO tower_5m (metric, ts, avg, min, max, n) VALUES (?, ?, ?, ?, ?, 0)')
export const importTowerBackfill = db.transaction((rows: { metric: string; ts: number; avg: number; min: number; max: number }[]) => {
  let added = 0
  for (const r of rows) {
    if (!isTowerMetric(r.metric) || r.ts % BUCKET !== 0 || ![r.avg, r.min, r.max].every(Number.isFinite)) continue
    added += insertBackfill.run(r.metric, r.ts, r.avg, r.min, r.max).changes
  }
  return added
})

export type TowerRange = '24h' | '7d' | '30d'
export const TOWER_RANGES: readonly TowerRange[] = ['24h', '7d', '30d']
// Не больше 288 точек на любой период: 24 ч × 5 мин, 7 д × 35 мин, 30 д × 150 мин
const RANGE_PLAN: Record<TowerRange, { span: number; step: number }> = {
  '24h': { span: DAY, step: BUCKET },
  '7d': { span: 7 * DAY, step: 35 * MIN },
  '30d': { span: 30 * DAY, step: 150 * MIN },
}

const round = (v: number) => Math.round(v * 10) / 10

export type TowerHistoryResult = {
  metric: TowerMetric
  range: TowerRange
  from: number
  to: number
  step: number
  /** [начало интервала, среднее] по возрастанию времени */
  points: [number, number][]
  min: number | null
  max: number | null
}

export function queryTowerHistory(metric: TowerMetric, range: TowerRange, now = Date.now()): TowerHistoryResult {
  const { span, step } = RANGE_PLAN[range]
  const from = now - span
  const rows = db
    .prepare(`SELECT (ts / ${step}) * ${step} AS t, AVG(avg) AS v FROM tower_5m WHERE metric = ? AND ts >= ? GROUP BY t ORDER BY t`)
    .all(metric, from) as { t: number; v: number }[]
  const mm = db.prepare('SELECT MIN(min) AS mn, MAX(max) AS mx FROM tower_5m WHERE metric = ? AND ts >= ?').get(metric, from) as { mn: number | null; mx: number | null }
  return {
    metric,
    range,
    from,
    to: now,
    step,
    points: rows.map((r) => [r.t, round(r.v)]),
    min: mm.mn == null ? null : round(mm.mn),
    max: mm.mx == null ? null : round(mm.mx),
  }
}

/** Мини-графики карточек: шесть показателей за 24 ч по 30 минут (≤ 48 точек каждый) */
export const SPARK_METRICS: readonly TowerMetric[] = ['pm1', 'pm25', 'pm10', 'humidity', 'temperature', 'tvoc']
export function queryTowerSparklines(now = Date.now()): Record<string, number[]> {
  const step = 30 * MIN
  const stmt = db.prepare(`SELECT (ts / ${step}) * ${step} AS t, AVG(avg) AS v FROM tower_5m WHERE metric = ? AND ts >= ? GROUP BY t ORDER BY t`)
  const out: Record<string, number[]> = {}
  for (const m of SPARK_METRICS) out[m] = (stmt.all(m, now - DAY) as { v: number }[]).map((r) => round(r.v))
  return out
}

export type TowerPollDeps = { read?: typeof readTowerStates; now?: () => number }

/** Один шаг опроса: прочитать HA, записать точку. false — HA недоступен (точка пропущена) */
export async function pollTowerOnce(deps: TowerPollDeps = {}): Promise<boolean> {
  if (!config.ha.token) return false
  try {
    const states = await (deps.read ?? readTowerStates)({ url: config.ha.url, token: config.ha.token })
    const sample = extractTowerSample(states)
    if (Object.keys(sample).length === 0) return false
    writeTowerSample((deps.now ?? Date.now)(), sample)
    return true
  } catch {
    return false
  }
}

let pollTimer: NodeJS.Timeout | undefined
let pruneTimer: NodeJS.Timeout | undefined

export function startTowerHistory(log: FastifyBaseLogger) {
  const run = () => void pollTowerOnce()
  const prune = () => {
    try {
      pruneTowerHistory()
    } catch (e) {
      log.warn({ err: e }, 'tower: ретеншн истории не выполнен')
    }
  }
  prune()
  run()
  pollTimer = setInterval(run, TOWER_POLL_MS)
  pruneTimer = setInterval(prune, HOUR)
}

export function stopTowerHistory() {
  if (pollTimer) clearInterval(pollTimer)
  if (pruneTimer) clearInterval(pruneTimer)
  pollTimer = pruneTimer = undefined
}
