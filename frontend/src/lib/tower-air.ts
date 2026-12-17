// Экран «TOWER» (очиститель Electrolux Pure A9): чистая логика без React — чистота воздуха, уровни и цвета,
// пороги точек на карточках, зоны и поток бегунка скорости, цвета графиков. Эталон вида — макет владельца
// tower-mockup.html (17.12.2026); формула и пороги утверждены владельцем.

export const TOWER_METRIC_KEYS = ['pm1', 'pm25', 'pm10', 'humidity', 'temperature', 'tvoc'] as const
export type TowerAirMetric = (typeof TOWER_METRIC_KEYS)[number]
export type TowerRange = '24h' | '7d' | '30d'
export const TOWER_RANGES: { id: TowerRange; label: string }[] = [
  { id: '24h', label: '24ч' },
  { id: '7d', label: '7д' },
  { id: '30d', label: '30д' },
]
/** Переключатели метрики под графиком (PM1 выбирается нажатием на его карточку) */
export const CHART_PILLS: TowerAirMetric[] = ['pm25', 'pm10', 'tvoc', 'humidity', 'temperature']

export const GREEN = '#36d986'
export const LIME = '#b5e04a'
export const AMBER = '#ffb23e'
export const RED = '#ff5a5a'
export const MUTED = '#6a7894'

export const METRIC_META: Record<TowerAirMetric, { label: string; unit: string; color: string; static?: string }> = {
  pm1: { label: 'PM1', unit: 'µg/m³', color: '#36d986', static: 'дым, сажа' },
  pm25: { label: 'PM2.5', unit: 'µg/m³', color: '#36d986', static: 'смог, выхлоп' },
  pm10: { label: 'PM10', unit: 'µg/m³', color: '#4a9bff', static: 'пыль, пыльца' },
  humidity: { label: 'Влажность', unit: '%', color: '#ffb23e' },
  temperature: { label: 'Темп.', unit: '°C', color: '#a78bfa' },
  tvoc: { label: 'TVOC', unit: 'ppb', color: '#ffb23e', static: 'краски, лаки' },
}

// ---------- чистота воздуха ----------
// r = max(PM2.5/35, PM10/50, TVOC/500) по имеющимся показателям; чистота = round(100·(1 − min(1, r)))
export function purity(v: { pm25?: number | null; pm10?: number | null; tvoc?: number | null }): number | null {
  const ratios = [v.pm25 != null ? v.pm25 / 35 : null, v.pm10 != null ? v.pm10 / 50 : null, v.tvoc != null ? v.tvoc / 500 : null].filter(
    (x): x is number => x != null && Number.isFinite(x)
  )
  if (ratios.length === 0) return null
  return Math.round(100 * (1 - Math.min(1, Math.max(0, Math.max(...ratios)))))
}

export type AirLevel = { word: string; color: string }
/** ≥90 Отлично, 80–89 Хорошо (зелёный), 60–79 Нормально (жёлто-зелёный), 35–59 Умеренно (янтарный), <35 Плохо */
export function airLevel(p: number | null): AirLevel {
  if (p == null) return { word: '—', color: MUTED }
  if (p >= 90) return { word: 'Отлично', color: GREEN }
  if (p >= 80) return { word: 'Хорошо', color: GREEN }
  if (p >= 60) return { word: 'Нормально', color: LIME }
  if (p >= 35) return { word: 'Умеренно', color: AMBER }
  return { word: 'Плохо', color: RED }
}

// ---------- точки-статусы и описания карточек ----------
export type Tone = 'good' | 'moderate' | 'bad' | 'unknown'
export const TONE_COLOR: Record<Tone, string> = { good: GREEN, moderate: AMBER, bad: RED, unknown: MUTED }
const band = (v: number, good: number, moderate: number): Tone => (v <= good ? 'good' : v <= moderate ? 'moderate' : 'bad')

export function metricTone(m: TowerAirMetric, v: number | null): Tone {
  if (v == null || !Number.isFinite(v)) return 'unknown'
  switch (m) {
    case 'pm1':
    case 'pm25':
      return band(v, 12, 35)
    case 'pm10':
      return band(v, 25, 50)
    case 'tvoc':
      return band(v, 220, 660)
    case 'humidity':
      return v >= 40 && v <= 60 ? 'good' : 'moderate'
    case 'temperature':
      return v >= 18 && v <= 25 ? 'good' : 'moderate'
  }
}

// Короткие описания для квадратных карточек (≤ 2 строк): число с «%»/«°» и диапазон не переносятся посередине
// (word joiner после тире), «сухо ·» не отрывается от слова (неразрывный пробел)
const HUM_RANGE = '40–\u206060%'
const TEMP_RANGE = '18–\u206025°'
export function metricDescription(m: TowerAirMetric, v: number | null): string {
  const s = METRIC_META[m].static
  if (s) return s
  if (m === 'humidity') {
    if (v == null) return `норма ${HUM_RANGE}`
    return v < 40 ? `сухо\u00a0· ${HUM_RANGE}` : v > 60 ? 'влажно' : 'норма'
  }
  if (v == null) return `норма ${TEMP_RANGE}`
  return v < 18 ? `прохладно\u00a0· ${TEMP_RANGE}` : v > 25 ? 'жарко' : 'уютно'
}

export const formatValue = (m: TowerAirMetric, v: number | null) => (v == null || !Number.isFinite(v) ? '—' : m === 'temperature' ? v.toFixed(1) : String(Math.round(v)))
export const formatWithUnit = (m: TowerAirMetric, v: number | null) => `${formatValue(m, v)} ${METRIC_META[m].unit}`

// ---------- бегунок скорости 1–9 ----------
// Цвет уровня: 1–4 зелёный (светлый → тёмный), 5–7 жёлтый (светлый → оранжевый), 8–9 красный
export const LEVEL_COLOR = ['#9cf7bb', '#5fe08a', '#2fbf68', '#1e9a50', '#ffe97a', '#ffc93e', '#ff9a2e', '#ff5a5a', '#e0283a'] as const
export const LEVEL_LIGHT = ['#e2fff0', '#c8ffd9', '#a6f5c2', '#8ee8ae', '#fff8cf', '#fff0a8', '#ffd29a', '#ffb3b3', '#ff9aa5'] as const
export const FAN_STEPS = 9
export const clampLevel = (n: number) => Math.max(1, Math.min(FAN_STEPS, Math.round(n)))
export const levelColor = (n: number) => LEVEL_COLOR[clampLevel(n) - 1]
export const levelLight = (n: number) => LEVEL_LIGHT[clampLevel(n) - 1]
export const zoneName = (n: number) => (n <= 4 ? 'Тихий режим' : n <= 7 ? 'Активная очистка' : 'Максимум мощности')
/** Строка над бегунком: «ступень N/9» */
export const stageLabel = (n: number) => `ступень ${clampLevel(n)}/${FAN_STEPS}`

// Поток воздуха, м³/ч по ступеням — ОЦЕНКА: Electrolux публикует только максимум. Прибор его не отдаёт.
// В реестре устройств HA модель записана как «A9» / «PUREA9» без суффикса, поэтому взята таблица PA91-40x
// (404/405/406, максимум ≈ 440 м³/ч). Для PA91-60x (максимум ≈ 620): 70, 125, 185, 245, 310, 380, 450, 530, 620.
export const TOWER_FLOW_M3H = [50, 90, 130, 175, 220, 270, 320, 380, 440] as const
export const flowLabel = (n: number) => `≈ ${TOWER_FLOW_M3H[clampLevel(n) - 1]} м³/ч`
/** Длительность одного оборота лопастей ручки, с: чем выше ступень, тем быстрее (как в макете) */
export const spinSeconds = (n: number) => +(2.6 / clampLevel(n)).toFixed(2)
/** Позиция пальца (0..1 по дорожке) → ступень 1..9 */
export const levelFromRatio = (r: number) => Math.round(Math.max(0, Math.min(1, r)) * (FAN_STEPS - 1)) + 1

// ---------- цвета графиков (localStorage, с защитой от недоступного хранилища) ----------
export const CHART_PALETTE = ['#36d986', '#22c3e6', '#4a9bff', '#a78bfa', '#ffb23e', '#ff6b9a'] as const
export const COLORS_KEY = 'tower-colors'
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
const storage = (): StorageLike | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
export function loadChartColors(s: StorageLike | null = storage()): Partial<Record<TowerAirMetric, string>> {
  try {
    const raw = JSON.parse(s?.getItem(COLORS_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Partial<Record<TowerAirMetric, string>> = {}
    for (const m of TOWER_METRIC_KEYS) {
      const c = (raw as Record<string, unknown>)[m]
      if (typeof c === 'string' && (CHART_PALETTE as readonly string[]).includes(c)) out[m] = c
    }
    return out
  } catch {
    return {}
  }
}
export function saveChartColors(colors: Partial<Record<TowerAirMetric, string>>, s: StorageLike | null = storage()) {
  try {
    s?.setItem(COLORS_KEY, JSON.stringify(colors))
  } catch {
    // приватный режим / переполнено — цвет просто не запомнится
  }
}
export const chartColor = (m: TowerAirMetric, custom: Partial<Record<TowerAirMetric, string>>) => custom[m] ?? METRIC_META[m].color

// ---------- оси графика ----------
/** «Красивая» верхняя граница оси: 1, 2, 2.5, 5, 10 × 10^n */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 1
  const e = 10 ** Math.floor(Math.log10(v))
  const f = v / e
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e
}
/** Нижняя граница: для PM/TVOC — 0, для влажности/температуры — чуть ниже минимума */
export const axisBottom = (m: TowerAirMetric, min: number) => (m === 'temperature' || m === 'humidity' ? Math.floor(min - 1) : 0)

/** Перцентиль (0..1) по выборке, линейная интерполяция */
export function percentile(values: number[], q: number): number {
  if (values.length === 0) return 0
  const a = [...values].sort((x, y) => x - y)
  const pos = (a.length - 1) * Math.min(1, Math.max(0, q))
  const lo = Math.floor(pos)
  return a[lo] + (a[Math.min(a.length - 1, lo + 1)] - a[lo]) * (pos - lo)
}

/** Округление вверх до «половины порядка»: 23 → 25, 57.5 → 60, 9.2 → 9.5, 580 → 600 */
export function roundUpHalfStep(v: number): number {
  if (!(v > 0)) return 1
  const half = 10 ** Math.floor(Math.log10(v)) / 2
  return Math.ceil(v / half - 1e-9) * half
}

export type YScale = { bot: number; top: number; peak: { index: number; value: number } | null }
/** Шкала Y по данным периода. PM/TVOC: от 0 до 95-го перцентиля +15%, редкие пики выше обрезаются по верху и
 *  помечаются маркером «▲ N» (peak — самая высокая точка). Влажность/температура: от минимума до максимума с
 *  запасом в 1 единицу, без обрезки. */
export function yScale(m: TowerAirMetric, values: number[]): YScale {
  if (values.length === 0) return { bot: 0, top: 1, peak: null }
  const mn = Math.min(...values)
  const mx = Math.max(...values)
  if (m === 'temperature' || m === 'humidity') return { bot: Math.floor(mn - 1), top: Math.ceil(mx + 1), peak: null }
  const top = roundUpHalfStep(Math.max(percentile(values, 0.95) * 1.15, mx > 0 ? Math.min(mx, 1) : 1))
  if (mx <= top) return { bot: 0, top, peak: null }
  return { bot: 0, top, peak: { index: values.indexOf(mx), value: mx } }
}

const p2 = (n: number) => String(n).padStart(2, '0')
const DAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
/** Подпись оси X */
export function axisLabel(t: number, range: TowerRange): string {
  const d = new Date(t)
  if (range === '24h') return `${p2(d.getHours())}:${p2(d.getMinutes())}`
  if (range === '7d') return `${DAYS[d.getDay()]} ${d.getDate()}`
  return `${d.getDate()}.${p2(d.getMonth() + 1)}`
}
/** Время в подсказке под пальцем */
export function tipTime(t: number, range: TowerRange): string {
  const d = new Date(t)
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`
  return range === '24h' ? hm : `${d.getDate()}.${p2(d.getMonth() + 1)} ${hm}`
}

/** «обновлено N с назад» */
export function agoText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} с назад`
  const m = Math.round(s / 60)
  return m < 60 ? `${m} мин назад` : `${Math.round(m / 60)} ч назад`
}
