// Экран «Deye» (2026-12-17, по макету владельца deye-mockup.html): чистая логика — типы ответов deye-monitor
// (через /api/deye/stats|today|days панели), форматирование, шкала графика, цвета, сохранение выбора.
// Знаки (сверены на живой базе): batteryPower > 0 — разряд, < 0 — заряд; нагрузка — ups_load_power (≥ 0).

export const STAT_RANGES = ['6h', '12h', '24h', '7d', '30d'] as const
export type StatRange = (typeof STAT_RANGES)[number]
export const RANGE_LABEL: Record<StatRange, string> = { '6h': '6ч', '12h': '12ч', '24h': '24ч', '7d': '7д', '30d': '30д' }
export const DAY_RANGES = [7, 30] as const
export type DayRange = (typeof DAY_RANGES)[number]

export type OutageSummary = { count: number; avg_min: number | null; longest_min: number | null; ongoing: boolean }
/** [t, средняя нагрузка Вт, доля «нет сети» 0..1, средний SOC %, пик нагрузки внутри точки Вт] — пик по тем же
 *  поминутным значениям, что stats.load_max: самый высокий пик графика = «макс.» в шапке. Старый ответ без пика — null */
export type StatPoint = [number, number | null, number, number | null, (number | null)?]
export type DeyeStats = {
  available: boolean
  range?: StatRange
  from?: number
  to?: number
  step?: number
  stats?: {
    voltage_min: number | null
    voltage_max: number | null
    import_kwh: number | null
    battery_out_kwh: number | null
    battery_in_kwh: number | null
    off_minutes: number | null
    load_max: number | null
    load_min: number | null
    load_avg: number | null
  }
  outages?: OutageSummary
  series?: StatPoint[]
}
export type DeyeToday = {
  available: boolean
  since?: number
  now?: number
  load_kwh?: number | null
  import_kwh?: number | null
  battery_in_kwh?: number | null
  battery_out_kwh?: number | null
  share_battery?: number | null
  share_grid?: number | null
  on_minutes?: number | null
  off_minutes?: number | null
  outages?: number
  yesterday_same_kwh?: number | null
  battery_24h?: { max_charge_w: number | null; max_discharge_w: number | null }
}
export type DeyeDay = {
  day: string
  t0: number
  today: boolean
  off_min: number | null
  outages: number | null
  load_kwh: number | null
  import_kwh: number | null
  charge_kwh: number | null
  discharge_kwh: number | null
  soc_min: number | null
  gap_min: number | null
}
export type DeyeDays = {
  available: boolean
  days?: DeyeDay[]
  total_off_min?: number | null
  prev_off_min?: number | null
  prev_days_known?: number
  outages?: OutageSummary
}

// ---------- цвета ----------
export const C = {
  green: '#36d986',
  teal: '#2dd4bf',
  amber: '#ffb23e',
  orange: '#ff8a3d',
  red: '#ff5a5a',
  blue: '#4a9bff',
  soc: '#b9a7ff',
  mut: '#8a98b5',
} as const
export const BAT_COLOR = C.orange
export const SOC_COLOR = C.soc
export const GRID_PALETTE = ['#2dd4bf', '#36d986', '#4a9bff', '#a78bfa', '#ff6b9a'] as const
export const socColor = (soc: number | null) => (soc == null ? C.mut : soc > 60 ? C.green : soc > 30 ? C.amber : C.red)
/** Цвет столбика «без света» по тяжести (часы за день) */
export const dayColor = (hours: number) => (hours >= 6 ? C.red : hours >= 3 ? C.orange : hours > 0 ? C.amber : C.green)

// ---------- сохранение выбора (localStorage может быть недоступен — приватный режим, квота) ----------
export type SeriesKey = 'grid' | 'bat' | 'soc'
const K_COLOR = 'deye-grid-color'
const K_HIDDEN = 'deye-hidden'
const K_RANGE = 'deye-range'
const store = () => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
const read = (k: string) => {
  try {
    return store()?.getItem(k) ?? null
  } catch {
    return null
  }
}
const write = (k: string, v: string) => {
  try {
    store()?.setItem(k, v)
  } catch {
    /* не сохранилось — не страшно */
  }
}
export const loadGridColor = (): string => {
  const v = read(K_COLOR)
  return v && (GRID_PALETTE as readonly string[]).includes(v) ? v : GRID_PALETTE[0]
}
export const saveGridColor = (c: string) => write(K_COLOR, c)
export const loadHidden = (): Set<SeriesKey> => {
  try {
    const a = JSON.parse(read(K_HIDDEN) ?? '[]') as unknown
    return new Set(Array.isArray(a) ? (a.filter((x) => x === 'grid' || x === 'bat' || x === 'soc') as SeriesKey[]) : [])
  } catch {
    return new Set()
  }
}
export const saveHidden = (h: Set<SeriesKey>) => write(K_HIDDEN, JSON.stringify([...h]))
/** Переключить линию; все три скрыть нельзя — последняя остаётся */
export function toggleHidden(h: Set<SeriesKey>, k: SeriesKey): Set<SeriesKey> {
  const n = new Set(h)
  if (n.has(k)) n.delete(k)
  else n.add(k)
  if (n.size === 3) n.delete(k)
  return n
}
export const loadRange = (): StatRange => {
  const v = read(K_RANGE)
  return (STAT_RANGES as readonly string[]).includes(v ?? '') ? (v as StatRange) : '12h'
}
export const saveRange = (r: StatRange) => write(K_RANGE, r)

// ---------- форматирование ----------
const TZ = 'Europe/Kyiv'
const fmtHM = new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const fmtParts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric' })
const DN: Record<string, string> = { Sun: 'вс', Mon: 'пн', Tue: 'вт', Wed: 'ср', Thu: 'чт', Fri: 'пт', Sat: 'сб' }
const parts = (t: number) => {
  const p = fmtParts.formatToParts(new Date(t * 1000))
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? ''
  return { wd: DN[g('weekday')] ?? '', d: Number(g('day')), m: Number(g('month')) }
}
/** «14:05» по Киеву, t — секунды */
export const hm = (t: number) => fmtHM.format(new Date(t * 1000))
/** «пн 14» */
export const dayLabel = (t: number) => {
  const p = parts(t)
  return `${p.wd} ${p.d}`
}
/** «14.12» */
export const dayMonth = (t: number) => {
  const p = parts(t)
  return `${p.d}.${String(p.m).padStart(2, '0')}`
}
export const dayOfMonth = (t: number) => parts(t).d
/** Подпись оси X для периода */
export const axisLabel = (t: number, r: StatRange) => (r === '7d' ? dayLabel(t) : r === '30d' ? dayMonth(t) : hm(t))

/** Мощность: «174 Вт», «1.2 кВт» */
export function fW(w: number | null | undefined): string {
  if (w == null || !Number.isFinite(w)) return '—'
  return Math.abs(w) < 1000 ? `${Math.round(w)} Вт` : `${(w / 1000).toFixed(1)} кВт`
}
/** «3,9 кВт·ч» */
export const kwh = (v: number | null | undefined) => (v == null ? '—' : `${num1(v)} кВт·ч`)
export const num1 = (v: number) => v.toFixed(1).replace('.', ',')
/** Длительность в минутах, коротко: «4 ч 05 м», «35 м» */
export function fDs(min: number | null | undefined): string {
  if (min == null) return '—'
  const m = Math.round(min)
  const h = Math.floor(m / 60)
  return h ? `${h} ч ${String(m % 60).padStart(2, '0')} м` : `${m} м`
}
/** Длительность в секундах: «4 ч 32 мин», «12 мин»; больше 2 суток — «3 д 4 ч» */
export function fD(sec: number | null | undefined): string {
  if (sec == null || sec < 0) return '—'
  const m = Math.floor(sec / 60)
  const h = Math.floor(m / 60)
  if (h >= 48) return `${Math.floor(h / 24)} д ${h % 24} ч`
  return h ? `${h} ч ${m % 60} мин` : `${m} мин`
}
/** Температура батареи: сбойные показания (−100 °C при чтении 0 из регистра) — «—» */
export const fTemp = (t: number | null | undefined) => (t == null || t <= -40 || t > 90 ? '—' : `${Math.round(t)} °C`)

// ---------- состояние батареи ----------
export function batteryState(powerW: number | null, soc: number | null): { text: string; color: string } {
  if (powerW == null) return { text: 'нет данных', color: C.mut }
  if (powerW > 20) return { text: 'Разряжается', color: C.orange }
  if (powerW < -20) return { text: 'Заряжается', color: C.green }
  return soc != null && soc >= 98 ? { text: 'Заряжена', color: C.green } : { text: 'Покой', color: C.mut }
}

/** Сравнение потребления со вчера на то же время */
export function trendVsYesterday(today: number | null | undefined, yesterday: number | null | undefined): { text: string; color: string } | null {
  if (today == null || yesterday == null || yesterday <= 0) return null
  const dv = (today / yesterday - 1) * 100
  if (Math.abs(dv) < 5) return { text: '≈ как вчера', color: C.mut }
  return dv > 0 ? { text: `↑ ${Math.round(dv)}% к вчера`, color: C.amber } : { text: `↓ ${Math.round(-dv)}% к вчера`, color: C.green }
}
/** Без света: текущий период к предыдущему такой же длины */
export function trendVsPrev(cur: number | null | undefined, prev: number | null | undefined): { text: string; color: string } | null {
  if (cur == null || prev == null || prev <= 0) return null
  const d = (cur / prev - 1) * 100
  if (Math.abs(d) < 5) return { text: '≈ как', color: C.mut }
  return d > 0 ? { text: `↑ ${Math.round(d)}%`, color: C.red } : { text: `↓ ${Math.round(-d)}%`, color: C.green }
}

// ---------- шкала графика ----------
/** Перцентиль по выборке (как в макете: элемент с индексом floor(p·n)) */
export function pctile(vals: number[], p: number): number {
  if (!vals.length) return 0
  const s = [...vals].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]
}
/** «Круглый» верх шкалы: 1 / 1.5 / 2 / 2.5 / 3 / 5 / 10 × 10ⁿ */
export function niceTop(v: number): number {
  if (!(v > 0)) return 1
  const e = 10 ** Math.floor(Math.log10(v))
  const f = v / e
  return (f <= 1 ? 1 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 3 ? 3 : f <= 5 ? 5 : 10) * e
}
/** Верх шкалы нагрузки (Вт): 97-й перцентиль видимых точек с запасом, не меньше 400 Вт; пики выше срезаются */
export const loadTop = (visible: number[]) => niceTop(Math.max(pctile(visible, 0.97) * 1.35, 400))
/** Сглаживание по трём точкам (короткие периоды шумные); пики ищутся по несглаженным */
export const smooth3 = (a: number[]) => a.map((v, i) => (a[Math.max(0, i - 1)] + 2 * v + a[Math.min(a.length - 1, i + 1)]) / 4)
/** Срезанные пики: локальные максимумы выше top, не больше `limit` самых высоких */
export function clippedPeaks(raw: number[], top: number, visible: (i: number) => boolean, limit = 4): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i]
    if (!visible(i) || !(v > top)) continue
    if (i > 0 && raw[i - 1] > v) continue
    if (i < raw.length - 1 && raw[i + 1] > v) continue
    out.push([i, v])
  }
  return out.sort((a, b) => b[1] - a[1]).slice(0, limit)
}
/** Маркеры «▲ N» по пикам точек: срезанные пики выше шкалы; самый высокий видимый пик (= «макс.» в шапке)
 *  помечается всегда, даже если он ниже верха шкалы */
export function peakMarkers(peaks: number[], top: number, visible: (i: number) => boolean, limit = 4): [number, number][] {
  const out = clippedPeaks(peaks, top, visible, limit)
  let best = -1
  for (let i = 0; i < peaks.length; i++) if (visible(i) && (best < 0 || peaks[i] > peaks[best])) best = i
  if (best >= 0 && peaks[best] > 0 && !out.some(([i]) => i === best)) {
    if (out.length >= limit) out.pop()
    out.unshift([best, peaks[best]])
  }
  return out.sort((a, b) => b[1] - a[1])
}
/** Источник точки: больше половины интервала без сети — «от батареи» */
export const sourceOf = (offShare: number): 'grid' | 'bat' => (offShare > 0.5 ? 'bat' : 'grid')
/** Разрыв линии: между точками больше полутора шагов (служба не опрашивала) */
export const isGap = (prevT: number, t: number, step: number) => t - prevT > step * 1.5

/** Шкала часов «без света по дням»: чётное число часов с запасом, не меньше 6 */
export const daysTop = (hours: number[]) => Math.max(6, Math.ceil(Math.max(0, ...hours) / 2) * 2 + 1)
/** Подпись над столбиком: «35м», «4,5», «12» */
export function barLabel(offMin: number): string {
  const v = offMin / 60
  if (!v) return '0'
  if (v < 1) return `${Math.round(offMin)}м`
  return v < 10 ? num1(v) : String(Math.round(v))
}
