// Экран «Deye» (2026-12-17) — по утверждённому макету владельца deye-mockup.html. Раскладка фиксированная (без
// движка «Изменить раскладку»): iPad (контейнер ≥ 820 px) — 4 карточки сверху, большой график, «Без света по
// дням» внизу; телефон — карточки 2×2, график, «Без света по дням», всё в один экран без прокрутки.
// Данные: текущие показания — /deye/status (Home Assistant, 3 с) и /deye/grid (свет есть/нет, 10 с); статистика
// периода, «сегодня» и «по дням» — deye-monitor через /deye/stats|today|days (раз в минуту). Анимаций нет.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/lib/api'
import type { DeyeGrid, DeyeStatus } from '@/lib/deye'
import {
  axisLabel,
  BAT_COLOR,
  barLabel,
  batteryState,
  C,
  DAY_RANGES,
  dayColor,
  dayLabel,
  dayOfMonth,
  daysTop,
  fDs,
  fTemp,
  fW,
  GRID_PALETTE,
  hm,
  isGap,
  kwh,
  loadGridColor,
  loadHidden,
  loadRange,
  loadTop,
  num1,
  peakMarkers,
  RANGE_LABEL,
  saveGridColor,
  saveHidden,
  saveRange,
  smooth3,
  SOC_COLOR,
  socColor,
  sourceOf,
  STAT_RANGES,
  toggleHidden,
  trendVsPrev,
  trendVsYesterday,
  type DayRange,
  type DeyeDay,
  type DeyeDays,
  type DeyeStats,
  type DeyeToday,
  type SeriesKey,
  type StatPoint,
  type StatRange,
} from '@/lib/deye-screen'
import { useAutoCollapseSidebar } from '@/lib/use-auto-collapse-sidebar'
import { useFitHeight } from '@/lib/use-fit-height'
import { useSidebar } from '@/components/ui/sidebar'
import './deye-screen.css'

// ---------- данные ----------
const MINUTE = 60_000
function useDeyeData(range: StatRange, dayRange: DayRange) {
  const status = useQuery({ queryKey: ['deye-status'], queryFn: async () => (await api.get<DeyeStatus>('/deye/status')).data, refetchInterval: 3000 })
  const grid = useQuery({ queryKey: ['deye-grid'], queryFn: async () => (await api.get<DeyeGrid>('/deye/grid')).data, refetchInterval: 10_000 })
  const today = useQuery({ queryKey: ['deye-today'], queryFn: async () => (await api.get<DeyeToday>('/deye/today')).data, refetchInterval: MINUTE })
  const stats = useQuery({
    queryKey: ['deye-stats', range],
    queryFn: async () => (await api.get<DeyeStats>('/deye/stats', { params: { range } })).data,
    refetchInterval: MINUTE,
    placeholderData: keepPreviousData,
  })
  // карточка «Квартира» — всегда 24 ч (если выбран тот же период, запрос общий)
  const day = useQuery({
    queryKey: ['deye-stats', '24h'],
    queryFn: async () => (await api.get<DeyeStats>('/deye/stats', { params: { range: '24h' } })).data,
    refetchInterval: MINUTE,
  })
  const days = useQuery({
    queryKey: ['deye-days', dayRange],
    queryFn: async () => (await api.get<DeyeDays>('/deye/days', { params: { days: dayRange } })).data,
    refetchInterval: MINUTE,
    placeholderData: keepPreviousData,
  })
  return { status: status.data, grid: grid.data, today: today.data, stats: stats.data, day: day.data, days: days.data }
}

const v = (f: { value: number | null } | undefined) => f?.value ?? null
const nowSec = () => Math.floor(Date.now() / 1000)

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

// ---------- значки ----------
const Ico = {
  grid: (c: string) => (
    <svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke={c} strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round'>
      <path d='M13 2 4 14h7l-1 8 9-12h-7z' />
    </svg>
  ),
  bat: (c: string) => (
    <svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke={c} strokeWidth='2.2' strokeLinecap='round'>
      <rect x='2' y='7' width='17' height='10' rx='2' />
      <path d='M22 11v2' />
    </svg>
  ),
  home: (c: string, s = 14) => (
    <svg width={s} height={s} viewBox='0 0 24 24' fill='none' stroke={c} strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round'>
      <path d='M3 11 12 4l9 7' />
      <path d='M5 10v10h14V10' />
    </svg>
  ),
  cal: (c: string) => (
    <svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke={c} strokeWidth='2.2' strokeLinecap='round'>
      <rect x='3' y='5' width='18' height='16' rx='2' />
      <path d='M3 10h18M8 3v4M16 3v4' />
    </svg>
  ),
}

function Split({ a, b, ca, cb }: { a: number; b: number; ca: string; cb: string }) {
  const t = a + b
  return (
    <div className='split'>
      <i style={{ width: `${t ? (a / t) * 100 : 0}%`, background: ca }} />
      <i style={{ width: `${t ? (b / t) * 100 : 0}%`, background: cb }} />
    </div>
  )
}

// ---------- карточки ----------
function GridCard({ grid, status }: { grid?: DeyeGrid; status?: DeyeStatus }) {
  const now = nowSec()
  const on = grid?.available ? grid.on : null
  const offMin = grid?.today ? grid.today.offSeconds / 60 : null
  const sinceMidnight = minutesSinceKyivMidnight(now)
  const onMin = offMin == null ? null : Math.max(0, sinceMidnight - offMin)
  const todayLine = (
    <>
      <Split a={onMin ?? 0} b={offMin ?? 0} ca={C.green} cb={C.red} />
      <div className='legend2'>
        <span className='wo'>
          сегодня: свет <b style={{ color: C.green }}>{fDs(onMin)}</b>
        </span>
        <span>
          <span className='no'>сегодня </span>без света <b style={{ color: C.red }}>{offMin ? fDs(offMin) : offMin === 0 ? '0 м' : '—'}</b>
        </span>
      </div>
    </>
  )
  const since = grid?.since ?? null
  const sinceText = since == null ? '' : grid?.sinceExact ? `с ${hm(since)}` : 'больше 48 ч'
  if (on === false)
    return (
      <div className='card k off' data-k='grid'>
        <div className='kh'>{Ico.grid(C.red)}СЕТЬ</div>
        <div className='big' style={{ color: C.red }}>
          Нет света <small>{since != null ? fDs((now - since) / 60) : ''}</small>
        </div>
        <div className='sub'>
          {sinceText} · <span className='wo'>работаем </span>от батареи
        </div>
        {todayLine}
      </div>
    )
  return (
    <div className={`card k ${on ? 'on' : ''}`} data-k='grid'>
      <div className='kh'>{Ico.grid(on ? C.green : C.mut)}СЕТЬ</div>
      <div className='big' style={{ color: on ? C.green : C.mut }}>
        {on ? 'Свет есть' : 'нет данных'} <small>{on && since != null ? fDs((now - since) / 60) : ''}</small>
      </div>
      <div className='sub'>
        {sinceText}
        {on && (
          <>
            {' '}
            · <span className='wo'>из сети </span>
            <b>{fW(v(status?.gridPower))}</b> · {grid?.voltage != null ? `${Math.round(grid.voltage)} V` : '— V'}
            <span className='wo'> · {grid?.frequency != null ? `${Math.round(grid.frequency)} Гц` : '— Гц'}</span>
          </>
        )}
      </div>
      {todayLine}
    </div>
  )
}

const kyivHM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
function minutesSinceKyivMidnight(t: number) {
  const [h, m, s] = kyivHM.format(new Date(t * 1000)).split(':').map(Number)
  return h * 60 + m + s / 60
}

function BatteryCard({ status, today }: { status?: DeyeStatus; today?: DeyeToday }) {
  const soc = v(status?.batterySoc)
  const bp = v(status?.batteryPower)
  const c = socColor(soc)
  const st = batteryState(bp, soc)
  const volt = v(status?.batteryVoltage)
  const amp = v(status?.batteryCurrent)
  const b24 = today?.available ? today.battery_24h : undefined
  return (
    <div className='card k' data-k='bat'>
      <div className='kh'>
        {Ico.bat(c)}БАТАРЕЯ
        <span className='r wo'>
          <b style={{ color: C.green }}>↑</b> заряд · <b style={{ color: C.orange }}>↓</b> разряд
        </span>
      </div>
      <div className='batrow'>
        <div className='batico'>
          <div className='cap' />
          <div className='body'>
            <div className='lvl' style={{ height: `${Math.max(0, Math.min(100, soc ?? 0))}%`, background: `linear-gradient(0deg, ${c}, ${c}bb)`, boxShadow: `0 0 10px ${c}66` }} />
          </div>
        </div>
        <div style={{ minWidth: 0 }}>
          <div className='pct' style={{ color: c }}>
            {soc != null ? `${Math.round(soc)}%` : '—'}
          </div>
          <div className='bstate' style={{ color: st.color }}>
            {st.text}
          </div>
          <div className='sub'>
            {volt != null ? `${volt.toFixed(1)} V` : '— V'} · {amp != null ? `${Math.abs(amp).toFixed(1)} A` : '— A'} · {fTemp(v(status?.batteryTemperature))}
          </div>
        </div>
      </div>
      <div className='bgrid'>
        <span>сейчас</span>
        <span>
          <b style={{ color: C.green }}>↑{fW(bp == null ? null : Math.max(-bp, 0))}</b> <b style={{ color: C.orange }}>↓{fW(bp == null ? null : Math.max(bp, 0))}</b>
        </span>
        <span>
          <span className='wo'>макс. за 24 ч</span>
          <span className='no'>макс. 24ч</span>
        </span>
        <span>
          <b style={{ color: C.green }}>↑{fW(b24?.max_charge_w)}</b> <b style={{ color: C.orange }}>↓{fW(b24?.max_discharge_w)}</b>
        </span>
      </div>
    </div>
  )
}

function LoadCard({ status, day }: { status?: DeyeStatus; day?: DeyeStats }) {
  const st = day?.available ? day.stats : undefined
  const series = day?.available ? day.series : undefined
  const pts = useMemo(() => {
    const s = (series ?? []).map((p) => p[1]).filter((x): x is number => x != null)
    const sp = s.filter((_, j) => j % 6 === 0)
    const mx = Math.max(1, ...sp)
    return sp.length > 1 ? sp.map((x, j) => `${((j / (sp.length - 1)) * 100).toFixed(1)},${(30 - (x / mx) * 28).toFixed(1)}`).join(' ') : ''
  }, [series])
  return (
    <div className='card k' data-k='load'>
      <div className='kh'>{Ico.home(C.teal)}КВАРТИРА</div>
      <div className='big' style={{ color: C.teal }}>
        {fW(v(status?.loadPower))}
      </div>
      <div className='sub'>
        24 ч: макс. <b>{fW(st?.load_max)}</b>
        <span className='wo'> · мин. {fW(st?.load_min)}</span>
      </div>
      <div className='sub no'>мин. {fW(st?.load_min)}</div>
      {pts && (
        <svg className='spark' viewBox='0 0 100 30' preserveAspectRatio='none' aria-hidden>
          <polyline points={pts} fill='none' stroke={C.teal} strokeWidth='1.5' vectorEffect='non-scaling-stroke' />
        </svg>
      )}
    </div>
  )
}

function TodayCard({ today }: { today?: DeyeToday }) {
  const t = today?.available ? today : undefined
  const tr = trendVsYesterday(t?.load_kwh, t?.yesterday_same_kwh)
  const sb = t?.share_battery ?? null
  return (
    <div className='card k' data-k='today'>
      <div className='kh'>
        {Ico.cal(C.blue)}СЕГОДНЯ<span className='r'>с 00:00</span>
      </div>
      <div className='tbig'>
        <span className='big'>
          {t?.load_kwh != null ? num1(t.load_kwh) : '—'}
          <small>кВт·ч</small>
        </span>
        {tr && (
          <span className='trend' style={{ color: tr.color }}>
            {tr.text}
          </span>
        )}
      </div>
      <div className='sub'>
        из сети <b>{kwh(t?.import_kwh)}</b> · <span className='wo'>в батарею</span>
        <span className='no'>в бат.</span>{' '}
        <b>
          {t?.battery_in_kwh != null ? num1(t.battery_in_kwh) : '—'}
          <span className='wo'> кВт·ч</span>
        </b>
      </div>
      <Split a={sb == null ? 0 : 1 - sb} b={sb ?? 0} ca={C.teal} cb={C.orange} />
      <div className='legend2'>
        <span>
          <span className='wo'>квартира </span>от сети <b style={{ color: C.teal }}>{sb == null ? '—' : `${Math.round((1 - sb) * 100)}%`}</b>
        </span>
        <span>
          от батареи <b style={{ color: C.orange }}>{sb == null ? '—' : `${Math.round(sb * 100)}%`}</b>
        </span>
      </div>
    </div>
  )
}

// ---------- график «Потребление» ----------
type Hover = { i: number; key: string } | null

function Chart({
  status,
  stats,
  range,
  setRange,
  gridC,
  setGridC,
  hidden,
  setHidden,
}: {
  status?: DeyeStatus
  stats?: DeyeStats
  range: StatRange
  setRange: (r: StatRange) => void
  gridC: string
  setGridC: (c: string) => void
  hidden: Set<SeriesKey>
  setHidden: (h: Set<SeriesKey>) => void
}) {
  const { toggleSidebar } = useSidebar()
  const [wrapRef, { w: W, h: H }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<Hover>(null)
  const ok = stats?.available ? stats : undefined
  const st = ok?.stats
  const series = useMemo(() => ok?.series ?? [], [ok])
  const step = ok?.step ?? 300
  const seriesKey = `${ok?.range}:${series.length}:${series[0]?.[0]}`

  const g = useMemo(() => {
    const n = series.length
    if (!W || !H || n < 2) return null
    const wide = W > 600
    const raw = series.map((p) => p[1] ?? 0)
    const l = range === '6h' || range === '12h' || range === '24h' ? smooth3(raw) : raw
    const src = (i: number) => sourceOf(series[i][2])
    const vis = (i: number) => !hidden.has(src(i))
    const showSoc = !hidden.has('soc')
    const top = loadTop(raw.filter((_, i) => vis(i)))
    const Lp = wide ? 50 : 42
    const Rp = showSoc ? (wide ? 40 : 32) : 8
    const T = 14
    const Bp = 26
    const w = W - Lp - Rp
    const h = H - T - Bp
    const t0 = series[0][0]
    const t1 = series[n - 1][0]
    const X = (i: number) => Lp + ((series[i][0] - t0) / Math.max(1, t1 - t0)) * w
    const Y = (y: number) => T + h - (Math.min(Math.max(y, 0), top) / top) * h
    const YS = (s: number) => T + h - (Math.min(100, Math.max(0, s)) / 100) * h
    // участки одного источника без разрывов → площадь + линия
    const runs: { a: number; b: number; bat: boolean }[] = []
    let a = 0
    for (let i = 1; i <= n; i++) {
      const brk = i === n || src(i) !== src(a) || isGap(series[i - 1][0], series[i][0], step)
      if (!brk) continue
      // соседние участки разных источников соединяем, чтобы не было щели; после разрыва данных — нет
      const gap = i < n && isGap(series[i - 1][0], series[i][0], step)
      const b = i === n || gap ? i - 1 : i
      if (vis(a)) runs.push({ a, b, bat: src(a) === 'bat' })
      a = i
    }
    const paths = runs.map(({ a: ra, b: rb, bat }) => {
      let d = ''
      for (let j = ra; j <= rb; j++) d += `${j === ra ? 'M' : 'L'}${X(j).toFixed(1)} ${Y(l[j]).toFixed(1)}`
      return { line: d, area: `${d} L${X(rb).toFixed(1)} ${T + h} L${X(ra).toFixed(1)} ${T + h} Z`, bat }
    })
    let socPath = ''
    if (showSoc) {
      let prev = -1
      series.forEach((p, i) => {
        if (p[3] == null) return
        const cont = prev >= 0 && !isGap(series[prev][0], p[0], step)
        socPath += `${cont ? 'L' : 'M'}${X(i).toFixed(1)} ${YS(p[3]).toFixed(1)}`
        prev = i
      })
    }
    const strip = series.map((p, i) => {
      const xa = i > 0 ? (X(i - 1) + X(i)) / 2 : X(0)
      const xb = i < n - 1 ? (X(i) + X(i + 1)) / 2 : X(n - 1)
      return { x: xa, w: Math.max(0.5, xb - xa + 0.5), off: p[2] > 0.5 }
    })
    // пик внутри точки (поминутный максимум); у старого ответа без пика — среднее точки
    const pk = series.map((p, i) => p[4] ?? raw[i])
    const peaks = peakMarkers(pk, top, vis).map(([i, val]) => ({ x: X(i), val }))
    const nx = wide ? 7 : 4
    const xt = Array.from({ length: nx }, (_, k) => Math.round(((k + 0.5) * (n - 1)) / nx))
    return { n, wide, raw, pk, l, src, vis, showSoc, top, Lp, Rp, T, h, w, X, Y, YS, paths, socPath, strip, peaks, xt }
  }, [series, W, H, hidden, range, step])

  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!g) return
    const b = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - b.left
    let best = 0
    let bd = Infinity
    for (let i = 0; i < g.n; i++) {
      const d = Math.abs(g.X(i) - x)
      if (d < bd) {
        bd = d
        best = i
      }
    }
    setHover({ i: best, key: seriesKey })
  }
  const hv = hover && hover.key === seriesKey && g && hover.i < g.n ? hover.i : null

  const keys: [SeriesKey, string, string, string][] = [
    ['grid', 'от сети', gridC, ''],
    ['bat', 'от батареи', BAT_COLOR, ''],
    ['soc', 'заряд батареи, %', SOC_COLOR, 'ln'],
  ]
  const off = st?.off_minutes ?? null
  return (
    <div className='card chart'>
      <div className='ch-head'>
        <button type='button' className='dy-menu' aria-label='Открыть меню' onClick={toggleSidebar}>
          <span />
          <span />
          <span />
        </button>
        <div className='ch-ico'>{Ico.home(C.teal, 16)}</div>
        <div className='ch-name'>Потребление</div>
        <div className='ch-val' style={{ color: gridC }}>
          {fW(v(status?.loadPower))}
        </div>
        <div className='ch-stats'>
          <div>
            напряжение<span className='wo'> сети</span>
            <b>{st?.voltage_min != null && st.voltage_max != null ? `${Math.round(st.voltage_min)}–${Math.round(st.voltage_max)} V` : '—'}</b>
          </div>
          <div>
            взяли из сети<b style={{ color: gridC }}>{kwh(st?.import_kwh)}</b>
          </div>
          <div>
            отдала батарея<b style={{ color: BAT_COLOR }}>{kwh(st?.battery_out_kwh)}</b>
          </div>
          <div>
            без света<b style={{ color: off ? C.red : C.green }}>{off == null ? '—' : off ? fDs(off) : 'нет'}</b>
          </div>
        </div>
        <div className='ch-mm'>
          макс. {fW(st?.load_max)} · мин. {fW(st?.load_min)}
          <br />
          среднее {fW(st?.load_avg)} · за {RANGE_LABEL[range]}
        </div>
      </div>
      <div className='ch-bar'>
        <div className='keys'>
          {keys.map(([k, label, color, cls]) => (
            <button
              type='button'
              key={k}
              className={hidden.has(k) ? 'offs' : ''}
              data-key={k}
              aria-pressed={!hidden.has(k)}
              onClick={() => setHidden(toggleHidden(hidden, k))}
            >
              <i className={cls} style={{ background: color }} />
              {label}
            </button>
          ))}
        </div>
        <div className='cols'>
          {GRID_PALETTE.map((c) => (
            <button
              type='button'
              key={c}
              className={`cdot ${c === gridC ? 'on' : ''}`}
              style={{ background: c, boxShadow: `0 0 8px ${c}88` }}
              aria-label={`Цвет линии «от сети» ${c}`}
              onClick={() => setGridC(c)}
            />
          ))}
        </div>
        <div className='rng'>
          {STAT_RANGES.map((r) => (
            <button type='button' key={r} className={`pill ${r === range ? 'on' : ''}`} onClick={() => setRange(r)}>
              {RANGE_LABEL[r]}
            </button>
          ))}
        </div>
      </div>
      <div
        className='plot'
        ref={wrapRef}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          pick(e)
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || e.buttons) pick(e)
        }}
        onPointerLeave={() => setHover(null)}
      >
        {!g ? (
          <div className='empty'>{stats && !stats.available ? 'deye-monitor недоступен' : 'загрузка…'}</div>
        ) : (
          <svg width={W} height={H}>
            <defs>
              <linearGradient id='dyG' x1='0' x2='0' y1='0' y2='1'>
                <stop offset='0' stopColor={gridC} stopOpacity='.45' />
                <stop offset='1' stopColor={gridC} stopOpacity='.04' />
              </linearGradient>
              <linearGradient id='dyB' x1='0' x2='0' y1='0' y2='1'>
                <stop offset='0' stopColor={BAT_COLOR} stopOpacity='.55' />
                <stop offset='1' stopColor={BAT_COLOR} stopOpacity='.06' />
              </linearGradient>
            </defs>
            {[0, 1, 2].map((k) => {
              const val = (g.top * k) / 2
              const y = g.Y(val)
              return (
                <g key={k}>
                  <line x1={g.Lp} x2={W - g.Rp} y1={y} y2={y} stroke='#16213a' />
                  <text x={g.Lp - 6} y={y + 4} fill='#6f7d99' fontSize='10' textAnchor='end'>
                    {val === 0 ? '0' : fW(val)}
                  </text>
                  {g.showSoc && (
                    <text x={W - g.Rp + 6} y={y + 4} fill='#8a7fc4' fontSize='10'>
                      {k * 50}%
                    </text>
                  )}
                </g>
              )
            })}
            {g.xt.map((i) => (
              <text key={i} x={g.X(i)} y={H - 5} fill='#6f7d99' fontSize='10' textAnchor='middle'>
                {axisLabel(series[i][0], range)}
              </text>
            ))}
            {g.paths.map((p, k) => (
              <g key={k}>
                <path d={p.area} fill={`url(#${p.bat ? 'dyB' : 'dyG'})`} />
                <path d={p.line} fill='none' stroke={p.bat ? BAT_COLOR : gridC} strokeWidth='2' strokeLinejoin='round' strokeLinecap='round' />
              </g>
            ))}
            {g.strip.map((s, k) => (
              <rect key={k} x={s.x} y={g.T + g.h + 3} width={s.w} height='4' fill={s.off ? C.red : '#1f6b4c'} />
            ))}
            {g.showSoc && g.socPath && <path d={g.socPath} fill='none' stroke={SOC_COLOR} strokeWidth='1.6' strokeDasharray='4 3' opacity='.9' />}
            {g.peaks.map((p, k) => (
              <text key={k} className='dy-peak' x={Math.max(g.Lp + 22, Math.min(W - g.Rp - 22, p.x))} y={g.T - 3} fill='#ffd28a' fontSize='10' fontWeight='700' textAnchor='middle'>
                ▲{fW(p.val)}
              </text>
            ))}
            {hv != null && (
              <>
                <line x1={g.X(hv)} x2={g.X(hv)} y1={g.T} y2={g.T + g.h} stroke='#cfd8ea' opacity='.6' />
                {g.vis(hv) && <circle cx={g.X(hv)} cy={g.Y(g.l[hv])} r='4.5' fill={g.src(hv) === 'bat' ? BAT_COLOR : gridC} stroke='#0b1322' strokeWidth='2' />}
                {g.showSoc && series[hv][3] != null && <circle cx={g.X(hv)} cy={g.YS(series[hv][3]!)} r='3.5' fill={SOC_COLOR} stroke='#0b1322' strokeWidth='2' />}
              </>
            )}
          </svg>
        )}
        {g && hv != null && <ChartTip g={g} i={hv} series={series} range={range} gridC={gridC} W={W} />}
      </div>
    </div>
  )
}

function ChartTip({
  g,
  i,
  series,
  range,
  gridC,
  W,
}: {
  g: { X: (i: number) => number; raw: number[]; pk: number[]; vis: (i: number) => boolean; src: (i: number) => 'grid' | 'bat'; showSoc: boolean }
  i: number
  series: StatPoint[]
  range: StatRange
  gridC: string
  W: number
}) {
  const p = series[i]
  const bat = g.src(i) === 'bat'
  const x = g.X(i)
  // сбоку от линии курсора, у верха графика: в правой половине — слева от линии
  const side = x > W * 0.55 ? { right: W - x + 12 } : { left: x + 12 }
  const ts = (range === '7d' || range === '30d' ? `${dayLabel(p[0])}, ` : '') + hm(p[0])
  return (
    <div className='tip' style={{ ...side, top: 4 }}>
      <div className='tt'>{ts}</div>
      {g.vis(i) && (
        <span>
          <i style={{ background: bat ? BAT_COLOR : gridC }} />
          средн. <b>{fW(g.raw[i])}</b> · пик <b>{fW(g.pk[i])}</b> · {bat ? <b style={{ color: BAT_COLOR }}>от батареи</b> : 'от сети'}
        </span>
      )}
      {g.showSoc && p[3] != null && (
        <span>
          <i style={{ background: SOC_COLOR }} />
          батарея <b>{Math.round(p[3])}%</b>
        </span>
      )}
    </div>
  )
}

// ---------- «Без света по дням» ----------
function Days({ days, dayRange, setDayRange }: { days?: DeyeDays; dayRange: DayRange; setDayRange: (d: DayRange) => void }) {
  const [wrapRef, { w: W, h: H }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<{ i: number; key: number } | null>(null)
  const ok = days?.available ? days : undefined
  const ds = useMemo(() => ok?.days ?? [], [ok])
  const full = ds.filter((d) => !d.today && d.off_min != null)
  const avgH = full.length ? full.reduce((a, d) => a + (d.off_min ?? 0), 0) / full.length / 60 : null
  const totH = ok?.total_off_min != null ? ok.total_off_min / 60 : null
  const ct = trendVsPrev(ok?.total_off_min, ok?.prev_off_min)
  const o = ok?.outages

  const g = useMemo(() => {
    const n = ds.length
    if (!W || !H || !n) return null
    const mx = daysTop(ds.map((d) => (d.off_min ?? 0) / 60))
    const lbl = dayRange === 7 || W > 700
    const Lp = 26
    const T = lbl ? 14 : 4
    const Bp = 16
    const w = W - Lp - 4
    const h = H - T - Bp
    const bw = w / n
    return { n, mx, lbl, Lp, T, h, w, bw }
  }, [ds, W, H, dayRange])
  const hv = hover && hover.key === dayRange && g && hover.i < g.n ? hover.i : null
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!g) return
    const b = e.currentTarget.getBoundingClientRect()
    const i = Math.max(0, Math.min(g.n - 1, Math.floor((e.clientX - b.left - g.Lp) / g.bw)))
    setHover({ i, key: dayRange })
  }
  return (
    <div className='card days'>
      <div className='dh'>
        <span className='t'>
          Без света<span className='pd'> по дням</span>
        </span>
        <div className='rng' style={{ marginLeft: 6 }}>
          {DAY_RANGES.map((r) => (
            <button type='button' key={r} className={`pill ${r === dayRange ? 'on' : ''}`} onClick={() => setDayRange(r)}>
              {r}д
            </button>
          ))}
        </div>
        <div className='dmid'>
          <span>
            <b>{o ? o.count : '—'}</b>отключений
          </span>
          <span>
            <b>{fDs(o?.avg_min)}</b>в среднем одно
          </span>
          <span>
            <b>{fDs(o?.longest_min)}</b>самое долгое
          </span>
          <span>
            <b style={{ color: ct?.color }}>{ct ? ct.text : '—'}</b>к пред. {dayRange === 7 ? 'неделе' : '30 дн.'}
          </span>
        </div>
        <div className='dsum'>
          <span>
            <b>{totH == null ? '—' : `${Math.round(totH)} ч`}</b>всего
          </span>
          <span>
            <b>{avgH == null ? '—' : `${num1(avgH)} ч`}</b>в день
          </span>
        </div>
      </div>
      <div
        className='dplot'
        ref={wrapRef}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          pick(e)
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || e.buttons) pick(e)
        }}
        onPointerLeave={() => setHover(null)}
      >
        {g && (
          <svg width={W} height={H}>
            {[0, 1, 2].map((k) => {
              const val = (g.mx * k) / 2
              const y = g.T + g.h - (val / g.mx) * g.h
              return (
                <g key={k}>
                  <line x1={g.Lp} x2={W - 4} y1={y} y2={y} stroke='#16213a' />
                  <text x={g.Lp - 5} y={y + 4} fill='#6f7d99' fontSize='10' textAnchor='end'>
                    {Math.round(val)}ч
                  </text>
                </g>
              )
            })}
            {ds.map((d, i) => {
              const known = d.off_min != null
              const hrs = (d.off_min ?? 0) / 60
              const bh = Math.max((hrs / g.mx) * g.h, 2)
              const x = g.Lp + i * g.bw + g.bw * 0.16
              const bwid = g.bw * 0.68
              const c = known ? dayColor(hrs) : '#2a3858'
              const show = dayRange === 7 || i % Math.ceil(g.n / 12) === 0 || d.today
              return (
                <g key={d.day}>
                  {known && (
                    <rect
                      x={x}
                      y={g.T + g.h - bh}
                      width={bwid}
                      height={bh}
                      rx={Math.min(5, bwid / 3)}
                      fill={c}
                      {...(d.today ? { fillOpacity: 0.35, stroke: c, strokeWidth: 1.5, strokeDasharray: '3 2' } : {})}
                    />
                  )}
                  {g.lbl && (
                    <text x={x + bwid / 2} y={g.T + g.h - (known ? bh : 0) - 4} fill={known ? '#cfd8ea' : '#4a5878'} fontSize='10' fontWeight='700' textAnchor='middle'>
                      {known ? barLabel(d.off_min!) : '—'}
                    </text>
                  )}
                  {show && (
                    <text x={x + bwid / 2} y={H - 3} fill={d.today ? '#eaf0fb' : '#6f7d99'} fontSize='10' textAnchor='middle' fontWeight={d.today ? 700 : 400}>
                      {dayRange === 7 ? (d.today ? 'сегодня' : dayLabel(d.t0)) : dayOfMonth(d.t0)}
                    </text>
                  )}
                </g>
              )
            })}
            {avgH != null && (
              <>
                <line x1={g.Lp} x2={W - 4} y1={g.T + g.h - (avgH / g.mx) * g.h} y2={g.T + g.h - (avgH / g.mx) * g.h} stroke={SOC_COLOR} strokeDasharray='5 4' opacity='.7' />
                <text x={W - 6} y={g.T + g.h - (avgH / g.mx) * g.h - 4} fill={SOC_COLOR} fontSize='10' textAnchor='end'>
                  среднее {num1(avgH)} ч
                </text>
              </>
            )}
          </svg>
        )}
        {g && hv != null && <DayTip d={ds[hv]} x={g.Lp + hv * g.bw + g.bw / 2} W={W} />}
      </div>
    </div>
  )
}

function DayTip({ d, x, W }: { d: DeyeDay; x: number; W: number }) {
  // над столбиком; у краёв — прижата к краю, чтобы не вылезала (без замера ширины)
  const pos = x < 120 ? { left: 4 } : x > W - 120 ? { right: 4 } : { left: x, transform: 'translateX(-50%)' }
  return (
    <div className='tip' style={{ ...pos, top: 0 }}>
      <div className='tt'>
        {dayLabel(d.t0)}
        {d.today ? ' · сегодня' : ''}
      </div>
      {d.off_min == null ? (
        <span>нет истории за этот день</span>
      ) : (
        <>
          <span>
            без света <b style={{ color: '#ff8a8a' }}>{d.off_min ? fDs(d.off_min) : 'нет'}</b>
            {d.outages ? ` · ${d.outages} раз` : ''}
          </span>
          <span>
            квартира <b>{kwh(d.load_kwh)}</b> · из сети <b>{kwh(d.import_kwh)}</b>
          </span>
          <span>
            батарея: мин. <b>{d.soc_min != null ? `${Math.round(d.soc_min)}%` : '—'}</b> · отдала <b>{kwh(d.discharge_kwh)}</b>
          </span>
        </>
      )}
    </div>
  )
}

// ---------- экран ----------
const IPAD_MIN_WIDTH = 840
export function DeyeScreen() {
  const [range, setRangeState] = useState<StatRange>(() => loadRange())
  const [dayRange, setDayRange] = useState<DayRange>(7)
  const [gridC, setGridCState] = useState(() => loadGridColor())
  const [hidden, setHiddenState] = useState(() => loadHidden())
  const d = useDeyeData(range, dayRange)
  const ref = useRef<HTMLDivElement>(null)
  const height = useFitHeight(ref)
  // iPad с раскрытым меню: раскладке «4 в ряд» нужно 820 px контента (+ 2×10 px отступов экрана)
  useAutoCollapseSidebar(ref, IPAD_MIN_WIDTH)

  // плавающая кнопка меню панели на этом экране не нужна (своя — в шапке графика), см. deye-screen.css
  useLayoutEffect(() => {
    document.documentElement.dataset.deyeScreen = ''
    window.dispatchEvent(new Event('resize'))
    return () => {
      delete document.documentElement.dataset.deyeScreen
      window.dispatchEvent(new Event('resize'))
    }
  }, [])

  const setRange = (r: StatRange) => {
    setRangeState(r)
    saveRange(r)
  }
  const setGridC = (c: string) => {
    setGridCState(c)
    saveGridColor(c)
  }
  const setHidden = (h: Set<SeriesKey>) => {
    setHiddenState(h)
    saveHidden(h)
  }

  return (
    <div ref={ref} className='dy-app' style={{ height: height ?? '100svh' }}>
      <div className='lay'>
        <div className='kpis'>
          <GridCard grid={d.grid} status={d.status} />
          <BatteryCard status={d.status} today={d.today} />
          <LoadCard status={d.status} day={d.day} />
          <TodayCard today={d.today} />
        </div>
        <Chart status={d.status} stats={d.stats} range={range} setRange={setRange} gridC={gridC} setGridC={setGridC} hidden={hidden} setHidden={setHidden} />
        <Days days={d.days} dayRange={dayRange} setDayRange={setDayRange} />
      </div>
    </div>
  )
}
