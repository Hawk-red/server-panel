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
export const deyeDeps: { read?: typeof readDeyeStates; history?: typeof fetchHistory } = {}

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

// Период графиков карточки (восьмой раунд): только 6/12/24 ч, по умолчанию 12 — владельцу чаще интересны
// последние полсуток. Выбор хранится в settings (deye.historyHours), одна настройка на всю карточку
export const DEYE_HISTORY_HOURS = [6, 12, 24] as const
export type DeyeHistoryHours = (typeof DEYE_HISTORY_HOURS)[number]
const DEFAULT_HISTORY_HOURS: DeyeHistoryHours = 12
const isHistoryHours = (v: unknown): v is DeyeHistoryHours => (DEYE_HISTORY_HOURS as readonly unknown[]).includes(v)
// Чтение истории с недопустимым hours — не 400, а период по умолчанию: тот же приём, что alertDays у
// /api/bots (sites.ts) — эндпоинт только читает, фронт всегда шлёт одно из трёх значений. Запись настройки
// (PUT /api/deye/period) с мусором, наоборот, — 400: в settings не должно попадать неизвестное значение
const parseHistoryHours = (v: unknown): DeyeHistoryHours => {
  const n = Number(v)
  return isHistoryHours(n) ? n : DEFAULT_HISTORY_HOURS
}

async function fetchHistory(hours: DeyeHistoryHours): Promise<DeyeHistoryRow[]> {
  const res = await fetch(`http://127.0.0.1:8097/api/history?hours=${hours}`, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`deye-monitor history HTTP ${res.status}`)
  return (await res.json()) as DeyeHistoryRow[]
}

// poller.py пишет раз в 2с (interval в poll_forever) — за 24ч в readings набирается ~33 тыс. строк.
// Предел точек один на любой период: на 6 ч это в 4 раза больше деталей, чем на 24 ч, так и задумано.
// Для спарклайна/графика это избыточно (огромный JSON + тяжёлый SVG-путь на фронте ради визуально той же
// линии), поэтому берём каждую N-ю строку, а не все — прореживание (stride), не усреднение: проще, и
// сглаживание тренда уже делает movingAverage на фронте (Sparkline/GridFrequencyChart в deye-card.tsx)
const HISTORY_MAX_POINTS = 200

async function loadHistory(hours: DeyeHistoryHours): Promise<Record<keyof typeof ENTITY, number[]> & { ts: number[] }> {
  const out = {} as Record<keyof typeof ENTITY, number[]> & { ts: number[] }
  out.ts = []
  for (const key of Object.keys(ENTITY) as (keyof typeof ENTITY)[]) out[key] = []
  try {
    const all = await (deyeDeps.history ?? fetchHistory)(hours)
    const step = Math.max(1, Math.ceil(all.length / HISTORY_MAX_POINTS))
    // + последняя строка всегда: шаг идёт от начала, и без неё правый край графиков («сейчас») отставал от
    // реальности до step×2с ≈ 5.5 мин (проверено 2026-12-10: ряд кончался на 23:01, а в БД уже было 23:07)
    const rows = step === 1 ? all : all.filter((_, i) => i % step === 0 || i === all.length - 1)
    // ts — реальные метки времени точек (не предположение «раз в N секунд»): сами же точки уже проредили
    // неравномерно по времени относительно опроса, и если deye-monitor недавно перезапущен, окна 24ч может
    // не быть целиком — настоящие ts нужны, чтобы подписи «N назад» на GridFrequencyChart были верными
    out.ts = rows.map((r) => r.ts)
    for (const key of Object.keys(ENTITY) as (keyof typeof ENTITY)[]) {
      const col = HISTORY_FIELD[key]
      if (col) out[key] = rows.map((r) => Number(r[col]) || 0)
    }
  } catch {
    // deye-monitor недоступен — графики просто пустые (Sparkline на фронте не рисует линию короче 2 точек),
    // текущие значения (loadStatus выше) от этого не страдают — разные источники
  }
  return out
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

  app.get<{ Querystring: { hours?: string } }>('/api/deye/history', async (req) => {
    const hours = parseHistoryHours(req.query.hours)
    audit({ ip: req.clientIp, user: 'admin', action: 'deye.history', details: { hours }, result: 'ok' })
    return loadHistory(hours)
  })

  app.get('/api/deye/period', async () => {
    const saved = getSetting<number>('deye.historyHours', DEFAULT_HISTORY_HOURS)
    return { hours: isHistoryHours(saved) ? saved : DEFAULT_HISTORY_HOURS }
  })

  app.put<{ Body: { hours?: unknown } }>(
    '/api/deye/period',
    { schema: { body: { type: 'object', required: ['hours'], additionalProperties: false, properties: { hours: { type: 'number' } } } } },
    async (req, reply) => {
      const { hours } = req.body
      if (!isHistoryHours(hours)) return reply.code(400).send({ message: 'Период: 6, 12 или 24 часа' })
      setSetting('deye.historyHours', hours)
      audit({ ip: req.clientIp, user: 'admin', action: 'deye.period', details: { hours }, result: 'ok' })
      return { hours }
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
