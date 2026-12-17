import type { FastifyInstance } from 'fastify'
import { audit } from '../audit.js'
import { requireAuth } from '../auth.js'
import { config } from '../config.js'
import { readDeyeStates } from '../services/haClient.js'
import { getSetting, setSetting } from '../settings.js'
import { SCENE_COLORS, SCENE_ICONS } from '../services/smarthomeScenes.js'

// Инвертор Deye SUN-6K: 11 REST-сенсоров, заведённых в Home Assistant интеграцией rest (sensor.deye_*).
// Карточка «Deye Sun 6K» на вкладке «Универсальный» — только чтение показаний, ни одной команды записи нет.
// sensor.deye_load_power с 2026-11-24 под капотом отдаёт ups_load_power (см. deye_sensors.yaml и
// poller.py в ~/deye-monitor) — здесь поле осталось loadPower/ENTITY.loadPower без изменений
const ENTITY = {
  pvPower: 'sensor.deye_pv_power',
  batteryPower: 'sensor.deye_battery_power',
  batterySoc: 'sensor.deye_battery_soc',
  batteryVoltage: 'sensor.deye_battery_voltage',
  batteryTemperature: 'sensor.deye_battery_temperature',
  loadPower: 'sensor.deye_load_power',
  loadFrequency: 'sensor.deye_load_frequency',
  dailyBatteryCharge: 'sensor.deye_daily_battery_charge',
  dailyBatteryDischarge: 'sensor.deye_daily_battery_discharge',
  gridPower: 'sensor.deye_grid_power',
  batteryCurrent: 'sensor.deye_battery_current',
} as const

type Field = { value: number | null; unit: string | null }
type DeyeStatus = { available: boolean } & Record<keyof typeof ENTITY, Field>

const EMPTY_FIELD: Field = { value: null, unit: null }
const EMPTY: DeyeStatus = {
  available: false,
  pvPower: EMPTY_FIELD,
  batteryPower: EMPTY_FIELD,
  batterySoc: EMPTY_FIELD,
  batteryVoltage: EMPTY_FIELD,
  batteryTemperature: EMPTY_FIELD,
  loadPower: EMPTY_FIELD,
  loadFrequency: EMPTY_FIELD,
  dailyBatteryCharge: EMPTY_FIELD,
  dailyBatteryDischarge: EMPTY_FIELD,
  gridPower: EMPTY_FIELD,
  batteryCurrent: EMPTY_FIELD,
}

// Вид (подпись/значок/цвет) восьми плиток — не сами показания: читаются и отображаются они из loadStatus()
// ниже независимо. Набор плиток фиксирован (это не каталог команд, как у TV/MARANTZ) — редактируется только
// то, как плитка выглядит, тем же TileDialog, что у остальных карточек, и тем же settings.ts (ключ deye.view),
// что у led.view. Порядок плиток — не здесь, а общим /api/layout/:page (layout.ts, page='deye-tiles').
// pvPower (солнечные панели) сюда не входит — панелей физически нет, плитку убрали (сам показатель в
// loadStatus/ENTITY выше оставлен, не критично); PUT .../view/deye-pv-power теперь отвечает 400
// deye-load-frequency (редизайн 2026-12-10): отдельной плитки больше нет — объединена с deye-grid-power
// в одну плитку «Сеть» с полноценным графиком на две серии (см. GridFrequencyChart в deye-card.tsx),
// частота на ней берётся из того же ENTITY.loadFrequency напрямую, своего вида (label/icon/color) не имеет;
// сохранённая ранее кастомизация deye-load-frequency (если была) теряется — то же самое, что с pv-power
export const DEYE_VIEW_IDS = [
  'deye-grid-power',
  'deye-battery-power',
  'deye-battery-soc',
  'deye-battery-voltage',
  'deye-battery-current',
  'deye-battery-temperature',
  'deye-load-power',
  'deye-daily-charge',
  'deye-daily-discharge',
] as const
type DeyeTileView = { label: string; icon: string; color: string }

// Подмена чтения HA в тестах — тот же приём, что ledDeps.api в led.ts
export const deyeDeps: { read?: typeof readDeyeStates; history?: typeof fetchHistory; grid?: typeof fetchGrid; monitor?: typeof fetchMonitor; now?: () => number } = {}

// История для спарклайнов под числом каждой плитки (редизайн 2026-12-10, см. docs/universal-tab.md): берётся
// не из HA (там только текущее значение), а напрямую из ~/deye-monitor — отдельный systemd-сервис, который
// уже 5с/раз пишет ВСЕ показания в свою SQLite (poller.py), /api/history отдаёт готовый ряд за N часов.
// localhost-only, без токена — это не Home Assistant, а наш собственный соседний процесс на 127.0.0.1:8097.
type DeyeHistoryRow = {
  ts: number
  battery_power: number
  battery_soc: number
  battery_voltage: number
  battery_current: number
  battery_temp: number
  grid_power: number
  ups_load_power: number
  load_power: number
  load_frequency: number
  daily_battery_charge_kwh: number
  daily_battery_discharge_kwh: number
  // с 2026-12-14 (deye-monitor 668ecd9): напряжение и частота СЕТИ, откалиброваны по истории (reg150/reg79)
  grid_voltage_l1?: number | null
  grid_frequency?: number | null
}
// pvPower сюда не входит — панелей нет, плитки для него нет (см. DEYE_VIEW_IDS)
const HISTORY_FIELD: Partial<Record<keyof typeof ENTITY, keyof DeyeHistoryRow>> = {
  batteryPower: 'battery_power',
  batterySoc: 'battery_soc',
  batteryVoltage: 'battery_voltage',
  batteryCurrent: 'battery_current',
  batteryTemperature: 'battery_temp',
  gridPower: 'grid_power',
  loadPower: 'ups_load_power',
  loadFrequency: 'load_frequency',
  dailyBatteryCharge: 'daily_battery_charge_kwh',
  dailyBatteryDischarge: 'daily_battery_discharge_kwh',
}

// Период графиков (восьмой раунд): 6/12/24 ч, по умолчанию 12 — владельцу чаще интересны последние полсуток.
// С 2026-12-12 есть и живой режим «5 мин»: последние 5 минут сырыми точками (poller.py пишет раз в 2–3 с, ~120
// точек), без прореживания. Выбор — одна настройка на вкладку (deye.historyHours): число часов 6/12/24 или
// строка '5m' для живого режима. Ответ GET /api/deye/period: { hours } или { minutes: 5 }
export const DEYE_HISTORY_HOURS = [6, 12, 24] as const
export type DeyeHistoryHours = (typeof DEYE_HISTORY_HOURS)[number]
export const DEYE_LIVE_MINUTES = 5
const LIVE = '5m'
export type DeyePeriod = DeyeHistoryHours | typeof LIVE
const DEFAULT_HISTORY_HOURS: DeyeHistoryHours = 12
const isHistoryHours = (v: unknown): v is DeyeHistoryHours => (DEYE_HISTORY_HOURS as readonly unknown[]).includes(v)
const isPeriod = (v: unknown): v is DeyePeriod => v === LIVE || isHistoryHours(v)
const periodBody = (p: DeyePeriod) => (p === LIVE ? { minutes: DEYE_LIVE_MINUTES } : { hours: p })
// Чтение истории с недопустимым hours — не 400, а период по умолчанию: тот же приём, что alertDays у
// /api/bots (sites.ts) — эндпоинт только читает. Запись настройки (PUT /api/deye/period) с мусором — 400
const parsePeriod = (q: { hours?: unknown; minutes?: unknown }): DeyePeriod => {
  if (Number(q.minutes) === DEYE_LIVE_MINUTES) return LIVE
  const n = Number(q.hours)
  return isHistoryHours(n) ? n : DEFAULT_HISTORY_HOURS
}

// 2026-12-15: hours=24 перестал укладываться даже в 30 с (база deye-monitor ~3 ГБ, вся строка с raw_json читалась
// с диска, а прореживание шло здесь, после выгрузки ~33 тыс. строк). Теперь deye-monitor сам усредняет по bucket
// секунд в SQL из узкой таблицы samples (ответ ~300 точек, < 1 с), а живой режим берёт ровно minutes=5.
// Старый deye-monitor эти параметры молча игнорирует — тогда ответ полный, и bucketRows ниже прорежет его как раньше
type HistoryQuery = { bucket?: number; minutes?: number }
async function fetchHistory(hours: DeyeHistoryHours | 1, q: HistoryQuery = {}): Promise<DeyeHistoryRow[]> {
  const extra = (q.bucket ? `&bucket=${q.bucket}` : '') + (q.minutes ? `&minutes=${q.minutes}` : '')
  const res = await fetch(`http://127.0.0.1:8097/api/history?hours=${hours}${extra}`, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`deye-monitor history HTTP ${res.status}`)
  return (await res.json()) as DeyeHistoryRow[]
}

// poller.py пишет раз в 2–3 с — за 24 ч в readings ~33 тыс. строк. Для графика это избыточно: на периодах в
// часах строки усредняются по интервалам времени (period/HISTORY_MAX_POINTS), ВЫРОВНЕННЫМ по эпохе. Раньше бралась
// каждая N-я строка от начала окна — при каждом обновлении (раз в 30 с) выбирались другие строки, и форма линий
// заметно дёргалась; у выровненных интервалов уже прошедшие точки от обновления к обновлению не меняются.
// Самая свежая строка добавляется отдельной точкой — правый край графика = «сейчас».
// Живой режим «5 мин» — без прореживания: deye-monitor отдаёт минимум час, отсюда вырезаются последние 5 минут
const HISTORY_MAX_POINTS = 300

/** Средние по выровненным интервалам bucket секунд (+ последняя строка как есть) */
export function bucketRows(rows: DeyeHistoryRow[], bucket: number): DeyeHistoryRow[] {
  if (bucket <= 1 || rows.length < 2) return rows
  const out: DeyeHistoryRow[] = []
  let cur: DeyeHistoryRow[] = []
  const flush = () => {
    if (!cur.length) return
    const avg = {} as Record<string, number>
    for (const k of Object.keys(cur[0])) {
      const vals = cur.map((r) => (r as unknown as Record<string, unknown>)[k]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      if (vals.length) avg[k] = vals.reduce((a, b) => a + b, 0) / vals.length
    }
    avg.ts = Math.round(avg.ts)
    out.push(avg as unknown as DeyeHistoryRow)
    cur = []
  }
  let key = Math.floor(rows[0].ts / bucket)
  for (const r of rows) {
    const k = Math.floor(r.ts / bucket)
    if (k !== key) {
      flush()
      key = k
    }
    cur.push(r)
  }
  flush()
  const last = rows[rows.length - 1]
  if (out[out.length - 1].ts < last.ts) out.push(last)
  return out
}

type HistoryOut = Record<keyof typeof ENTITY | 'gridVoltage' | 'gridFrequency', number[]> & { ts: number[]; stale?: true }

// Последний удачный ответ по каждому периоду: если deye-monitor не ответил (таймаут 5 с, рестарт службы), графики
// показывают его (с пометкой stale), а не пустоту. Только в памяти — после рестарта панели первый же опрос его наполнит
export const deyeHistoryCache = new Map<DeyePeriod, HistoryOut>()

async function loadHistory(period: DeyePeriod): Promise<HistoryOut> {
  const out = {} as HistoryOut
  out.ts = []
  out.gridVoltage = []
  out.gridFrequency = []
  for (const key of Object.keys(ENTITY) as (keyof typeof ENTITY)[]) out[key] = []
  try {
    const get = deyeDeps.history ?? fetchHistory
    let rows: DeyeHistoryRow[]
    if (period === LIVE) {
      const all = await get(1, { minutes: DEYE_LIVE_MINUTES })
      const since = Math.floor(Date.now() / 1000) - DEYE_LIVE_MINUTES * 60
      rows = all.filter((r) => r.ts >= since)
    } else {
      const bucket = Math.ceil((period * 3600) / HISTORY_MAX_POINTS)
      const all = await get(period, { bucket })
      rows = bucketRows(all, bucket)
    }
    // ts — реальные метки времени точек: по ним фронт ставит шкалу настоящих часов и курсор
    out.ts = rows.map((r) => r.ts)
    for (const key of Object.keys(ENTITY) as (keyof typeof ENTITY)[]) {
      const col = HISTORY_FIELD[key]
      if (col) out[key] = rows.map((r) => Number(r[col]) || 0)
    }
    out.gridVoltage = rows.map((r) => Number(r.grid_voltage_l1) || 0)
    out.gridFrequency = rows.map((r) => Number(r.grid_frequency) || 0)
    deyeHistoryCache.set(period, out)
  } catch {
    // deye-monitor недоступен — последний удачный ряд этого периода, если он был, иначе пустые графики;
    // текущие значения (loadStatus ниже) от этого не страдают
    const cached = deyeHistoryCache.get(period)
    if (cached) return { ...cached, stale: true }
  }
  return out
}

// ─── Свет есть / света нет (2026-12-14) ────────────────────────────────────────────────────────────────────
// Признак — напряжение сети (reg150 инвертора, откалибровано по истории за 3 недели: 200–245 V при сети,
// 0–3 V без неё; совпадает с «из сети > 0» и с частотой сети). Интервалы считает deye-monitor по своей базе
// (GET /api/grid, poller.grid_intervals) — панель ничего не держит в памяти, после перезапуска картина та же.
type MonitorGrid = { on: boolean | null; since: number | null; since_exact: boolean; voltage: number | null; frequency: number | null; outages: [number, number | null][] }
async function fetchGrid(hours: number): Promise<MonitorGrid> {
  const res = await fetch(`http://127.0.0.1:8097/api/grid?hours=${hours}`, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`deye-monitor grid HTTP ${res.status}`)
  return (await res.json()) as MonitorGrid
}
const GRID_HOURS = 48 // хватает на «с какого момента» (отключения у владельца — до ~8 ч) и на график 24 ч

/** Полночь по Киеву для момента t (секунды) — граница «сегодня» */
export function kyivMidnight(t: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t * 1000))
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const local = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) / 1000
  return t - (local - Math.floor(local / 86400) * 86400)
}

export type DeyeGrid = {
  available: boolean
  on: boolean | null
  /** с какого момента текущее состояние; sinceExact=false — состояние держится дольше окна (48 ч) */
  since: number | null
  sinceExact: boolean
  voltage: number | null
  frequency: number | null
  /** отключения за 48 ч: [начало, конец]; конец null — света нет до сих пор */
  outages: [number, number | null][]
  /** за сегодня (с полуночи по Киеву): сколько отключений задело день и сколько секунд без света */
  today: { count: number; offSeconds: number }
}
const NO_GRID: DeyeGrid = { available: false, on: null, since: null, sinceExact: false, voltage: null, frequency: null, outages: [], today: { count: 0, offSeconds: 0 } }

async function loadGrid(): Promise<DeyeGrid> {
  try {
    const g = await (deyeDeps.grid ?? fetchGrid)(GRID_HOURS)
    const now = Math.floor((deyeDeps.now ?? Date.now)() / 1000)
    const day = kyivMidnight(now)
    let count = 0
    let off = 0
    for (const [s, e] of g.outages) {
      const end = e ?? now
      if (end < day) continue
      count++
      off += end - Math.max(s, day)
    }
    return { available: g.on !== null, on: g.on, since: g.since, sinceExact: g.since_exact, voltage: g.voltage, frequency: g.frequency, outages: g.outages, today: { count, offSeconds: off } }
  } catch {
    // deye-monitor недоступен или ещё старой версии (без /api/grid) — плитка покажет «нет данных»
    return NO_GRID
  }
}

// ─── Экран Deye (2026-12-17): статистика периода, итог «сегодня», «без света по дням» ─────────────────────────
// Считает deye-monitor по своей базе (stats.py, только чтение): /api/stats?range, /api/today, /api/days?days.
// Здесь — только проверка параметров и прокси. deye-monitor недоступен или ещё без этих эндпоинтов —
// { available: false } (не 500): экран покажет «—», текущие показания (HA) от этого не страдают.
export const DEYE_STAT_RANGES = ['6h', '12h', '24h', '7d', '30d'] as const
export const DEYE_DAY_COUNTS = [7, 30] as const
async function fetchMonitor(pathAndQuery: string): Promise<Record<string, unknown>> {
  const res = await fetch(`http://127.0.0.1:8097${pathAndQuery}`, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`deye-monitor ${pathAndQuery} HTTP ${res.status}`)
  return (await res.json()) as Record<string, unknown>
}
async function proxyMonitor(pathAndQuery: string) {
  try {
    return { available: true, ...(await (deyeDeps.monitor ?? fetchMonitor)(pathAndQuery)) }
  } catch {
    return { available: false }
  }
}

async function loadStatus(): Promise<DeyeStatus> {
  if (!config.ha.token) return EMPTY
  try {
    const states = await (deyeDeps.read ?? readDeyeStates)({ url: config.ha.url, token: config.ha.token })
    const byId = new Map(states.map((s) => [s.entityId, s]))
    const field = (entityId: string): Field => {
      const s = byId.get(entityId)
      if (!s) return EMPTY_FIELD
      const n = Number(s.state)
      const unit = typeof s.attributes.unit_of_measurement === 'string' ? s.attributes.unit_of_measurement : null
      return { value: Number.isFinite(n) ? n : null, unit }
    }
    const out = { available: true } as DeyeStatus
    for (const key of Object.keys(ENTITY) as (keyof typeof ENTITY)[]) out[key] = field(ENTITY[key])
    return out
  } catch {
    return EMPTY
  }
}

export async function deyeRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth)

  app.get('/api/deye/status', async (req) => {
    audit({ ip: req.clientIp, user: 'admin', action: 'deye.status', result: 'ok' })
    return loadStatus()
  })

  app.get<{ Querystring: { hours?: string; minutes?: string } }>('/api/deye/history', async (req) => {
    const period = parsePeriod(req.query)
    // живой режим опрашивается раз в 5 с — в журнал его не пишем, иначе он засыпал бы аудит
    if (period !== LIVE) audit({ ip: req.clientIp, user: 'admin', action: 'deye.history', details: { hours: period }, result: 'ok' })
    return loadHistory(period)
  })

  // свет есть/нет — опрашивается раз в 10 с, в журнал не пишем (как живой режим истории)
  app.get('/api/deye/grid', async () => loadGrid())

  // статистика периода и «сегодня» опрашиваются раз в минуту, «по дням» — раз в 5 минут; в журнал не пишем
  app.get<{ Querystring: { range?: string } }>('/api/deye/stats', async (req, reply) => {
    const range = req.query.range ?? '12h'
    if (!(DEYE_STAT_RANGES as readonly string[]).includes(range)) return reply.code(400).send({ message: 'Период: 6h, 12h, 24h, 7d или 30d' })
    return proxyMonitor(`/api/stats?range=${range}`)
  })

  app.get('/api/deye/today', async () => proxyMonitor('/api/today'))

  app.get<{ Querystring: { days?: string } }>('/api/deye/days', async (req, reply) => {
    const days = Number(req.query.days ?? 7)
    if (!(DEYE_DAY_COUNTS as readonly number[]).includes(days)) return reply.code(400).send({ message: 'Дней: 7 или 30' })
    return proxyMonitor(`/api/days?days=${days}`)
  })

  app.get('/api/deye/period', async () => {
    const saved = getSetting<unknown>('deye.historyHours', DEFAULT_HISTORY_HOURS)
    return periodBody(isPeriod(saved) ? saved : DEFAULT_HISTORY_HOURS)
  })

  app.put<{ Body: { hours?: unknown; minutes?: unknown } }>(
    '/api/deye/period',
    { schema: { body: { type: 'object', additionalProperties: false, properties: { hours: { type: 'number' }, minutes: { type: 'number' } } } } },
    async (req, reply) => {
      const { hours, minutes } = req.body
      const period: DeyePeriod | null = minutes === DEYE_LIVE_MINUTES && hours === undefined ? LIVE : minutes === undefined && isHistoryHours(hours) ? hours : null
      if (period === null) return reply.code(400).send({ message: 'Период: 5 минут, 6, 12 или 24 часа' })
      setSetting('deye.historyHours', period)
      audit({ ip: req.clientIp, user: 'admin', action: 'deye.period', details: periodBody(period), result: 'ok' })
      return periodBody(period)
    }
  )

  app.get('/api/deye/view', async () => getSetting<Record<string, DeyeTileView>>('deye.view', {}))

  app.put<{ Params: { id: string }; Body: { label?: unknown; icon?: unknown; color?: unknown } }>(
    '/api/deye/view/:id',
    {
      schema: {
        body: {
          type: 'object',
          required: ['label', 'icon', 'color'],
          additionalProperties: false,
          properties: { label: { type: 'string' }, icon: { type: 'string' }, color: { type: 'string' } },
        },
      },
    },
    async (req, reply) => {
      const { id } = req.params
      if (!(DEYE_VIEW_IDS as readonly string[]).includes(id)) return reply.code(400).send({ message: 'Неизвестная плитка' })
      const label = typeof req.body.label === 'string' ? req.body.label.trim() : ''
      if (label.length < 1 || label.length > 40) return reply.code(400).send({ message: 'Подпись: от 1 до 40 символов' })
      const icon = req.body.icon
      if (typeof icon !== 'string' || !(SCENE_ICONS as readonly string[]).includes(icon)) return reply.code(400).send({ message: 'Неизвестный значок' })
      const color = req.body.color
      if (typeof color !== 'string' || !(SCENE_COLORS as readonly string[]).includes(color)) return reply.code(400).send({ message: 'Неизвестный цвет' })
      const view = getSetting<Record<string, DeyeTileView>>('deye.view', {})
      view[id] = { label, icon, color }
      setSetting('deye.view', view)
      audit({ ip: req.clientIp, user: 'admin', action: 'deye.view', target: id, details: { label, icon, color }, result: 'ok' })
      return view
    }
  )
}
