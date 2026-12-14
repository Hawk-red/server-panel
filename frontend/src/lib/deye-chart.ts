// Графики вкладки «Deye»: чистая математика без React — шкала времени по настоящим часам (Europe/Kyiv),
// «круглый» верх шкалы, раскладка величины с направлением на две серии по модулю (заряд/разряд, из сети/в сеть),
// разрывы по дырам в данных, поиск ближайшей точки под пальцем. Рисует deye-chart.tsx.

export const KYIV_TZ = 'Europe/Kyiv'

/** Период графиков: 'live' — живые последние 5 минут сырыми точками, иначе часы */
export type DeyePeriod = 'live' | 6 | 12 | 24
export const DEYE_PERIODS: DeyePeriod[] = ['live', 6, 12, 24]
export const LIVE_SECONDS = 5 * 60
export const periodTitle = (p: DeyePeriod) => (p === 'live' ? '5 мин' : `${p}ч`)
export const periodSeconds = (p: DeyePeriod) => (p === 'live' ? LIVE_SECONDS : p * 3600)
/** Шаг меток времени: 5 мин — каждая минута, 6 ч — час, 12 ч — 2 ч, 24 ч — 4 ч */
export const tickStep = (p: DeyePeriod) => (p === 'live' ? 60 : p === 6 ? 3600 : p === 12 ? 7200 : 14400)

/** Смещение Киева от UTC в секундах в момент t (летнее/зимнее время — само, через Intl) */
export function kyivOffset(t: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: KYIV_TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t * 1000))
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) / 1000
  return Math.round((asUtc - t) / 60) * 60
}

/** Метки на круглых значениях местного времени внутри [t0, t1] (10:00, 12:00… или 15:37, 15:38…) */
export function timeTicks(t0: number, t1: number, step: number): number[] {
  if (!(t1 > t0) || step <= 0) return []
  const off = kyivOffset(t1)
  const out: number[] = []
  for (let t = Math.ceil((t0 + off) / step) * step - off; t <= t1; t += step) out.push(t)
  return out
}

const fmtHM = new Intl.DateTimeFormat('ru-RU', { timeZone: KYIV_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const fmtHMS = new Intl.DateTimeFormat('ru-RU', { timeZone: KYIV_TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
/** ЧЧ:ММ (или ЧЧ:ММ:СС) по Киеву */
export const clock = (t: number, seconds = false) => (seconds ? fmtHMS : fmtHM).format(new Date(t * 1000))

/** Верх шкалы от нуля: максимум с запасом ~10%, округлённый до 1/1.5/2/2.5/3/4/5/6/8 × 10^k; не меньше floor */
export function niceMax(v: number, floor = 1): number {
  const want = Math.max(floor, v * 1.1)
  const k = Math.pow(10, Math.floor(Math.log10(want)))
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * k >= want - 1e-9) return m * k
  return 10 * k
}

/** Величина со знаком → две серии по модулю. posWhenNegative: у батареи «минус» — это заряд (первая серия).
 *  Около нуля (|v| < thr) — обе серии 0: покой, а не дрожание между цветами */
export function splitFlow(raw: number[], thr: number, firstIsNegative: boolean): [number[], number[]] {
  const a: number[] = []
  const b: number[] = []
  for (const v of raw) {
    const s = firstIsNegative ? -v : v
    a.push(s >= thr ? s : 0)
    b.push(-s >= thr ? -s : 0)
  }
  return [a, b]
}

/** Скользящее среднее (для периодов в часах: прореженный ряд шумит; живой режим не сглаживаем) */
export function movingAverage(arr: number[], window: number): number[] {
  if (window <= 1) return arr
  return arr.map((_, i) => {
    const s = arr.slice(Math.max(0, i - window + 1), i + 1)
    return s.reduce((x, y) => x + y, 0) / s.length
  })
}

/** Разрыв линии перед точкой i: интервал больше 5 медианных (и не меньше минуты) — deye-monitor не писал */
export function gapBefore(ts: number[]): boolean[] {
  if (ts.length < 3) return ts.map(() => false)
  const d = ts.slice(1).map((t, i) => t - ts[i])
  const med = [...d].sort((x, y) => x - y)[Math.floor(d.length / 2)]
  const lim = Math.max(60, med * 5)
  return ts.map((t, i) => i > 0 && t - ts[i - 1] > lim)
}

/** Отрезки линии серии: точки разбиваются на разрывах, а «выключенные» участки (значение 0 и соседи 0 — например,
 *  разряд во время заряда) не рисуются; линия спускается к нулю на краях участка */
export function segments(values: number[], gaps: boolean[]): number[][] {
  const on = values.map((v, i) => v > 0 || (values[i - 1] ?? 0) > 0 || (values[i + 1] ?? 0) > 0)
  const out: number[][] = []
  let cur: number[] = []
  values.forEach((_, i) => {
    if (gaps[i] || !on[i]) {
      if (cur.length > 1) out.push(cur)
      cur = []
    }
    if (on[i]) cur.push(i)
  })
  if (cur.length > 1) out.push(cur)
  return out
}

/** Индекс точки, ближайшей по времени к t (ts по возрастанию) */
export function nearestIndex(ts: number[], t: number): number {
  if (ts.length === 0) return -1
  let lo = 0
  let hi = ts.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (ts[mid] <= t) lo = mid
    else hi = mid
  }
  return Math.abs(ts[lo] - t) <= Math.abs(ts[hi] - t) ? lo : hi
}

/** Максимум по модулю за период, вместе с текущим значением (число на экране не выходит за свой «макс.») */
export const maxOf = (arr: number[], now?: number | null) => Math.max(0, ...arr, now ?? 0)

/** Ток: до 10 А — с десятыми, дальше целым */
export const fmtAmp = (v: number) => `${Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)} A`
export const fmtVolt = (v: number) => `${v.toFixed(1)} V`

// ─── Живое окно (2026-12-14) ───────────────────────────────────────────────────────────────────────────────
/** Правый край окна отстаёт от «сейчас» на столько секунд: новые точки (опрос раз в 2.5 с) успевают прийти
 *  ЗА правым краем и въезжают в окно сами при плавном сдвиге — без рывка и без дорисовки последнего отрезка.
 *  Периоды в часах — без отставания (точки раз в 2–5 мин, сдвиг за секунду меньше пикселя) */
export const LIVE_DELAY = 6
export const windowDelay = (p: DeyePeriod) => (p === 'live' ? LIVE_DELAY : 0)
/** Сдвиг окна в пикселях за dt секунд при ширине w и окне span */
export const slidePx = (dt: number, w: number, span: number) => (span > 0 ? (dt * w) / span : 0)

/** Подписи левой шкалы: 0, половина и верх — лёгкие линии сетки с числами слева (вместо безымянного пунктира) */
export const valueTicks = (top: number) => [0, top / 2, top]

// ─── Свет есть / света нет ─────────────────────────────────────────────────────────────────────────────────
/** «2 ч 15 мин», «45 мин», «меньше минуты», «1 д 3 ч» */
export function fmtSpan(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  if (s < 60) return 'меньше минуты'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d} д ${h} ч`
  if (h > 0) return `${h} ч ${String(m).padStart(2, '0')} мин`
  return `${m} мин`
}
export type GridState = { on: boolean | null; since: number | null; sinceExact: boolean }
/** «Свет есть 2 ч 15 мин» + «с 04:22» (или «больше 48 ч», если начало за пределами истории) */
export function presence(g: GridState, now: number): { title: string; since: string } | null {
  if (g.on == null || g.since == null) return null
  const word = g.on ? 'Свет есть' : 'Света нет'
  if (!g.sinceExact) return { title: `${word} больше ${fmtSpan(now - g.since)}`, since: '' }
  return { title: `${word} ${fmtSpan(now - g.since)}`, since: `с ${clock(g.since)}` }
}
/** Интервалы без света, попадающие в окно [t0, t1] (конец null — до сих пор) */
export function bandsIn(outages: [number, number | null][], t0: number, t1: number, now: number): { from: number; to: number }[] {
  return outages
    .map(([s, e]) => ({ from: s, to: e ?? now }))
    .filter((b) => b.to > t0 && b.from < t1)
}
