// Экран «TOWER» (очиститель воздуха Electrolux Pure A9) — по утверждённому макету владельца tower-mockup.html
// (17.12.2026): шапка с качеством воздуха и кольцом «чистота», 6 карточек показателей со спарклайнами за 24 ч,
// большой график выбранного показателя (24ч / 7д / 30д, история панели — backend/src/services/towerHistory.ts),
// управление Smart / питание / Manual и бегунок скорости 1–9 с вентилятором и анимацией очистки на canvas.
// Всё в один экран без прокрутки: высота по видимой области (useFitHeight), сжимается только график.
// Логика без React — lib/tower-air.ts (формула чистоты, пороги, зоны, поток, цвета).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { TowerCommand, TowerHistory, TowerSparklines, TowerStatus } from '@/lib/tower'
import {
  agoText,
  airLevel,
  axisLabel,
  CHART_PALETTE,
  CHART_PILLS,
  chartColor,
  clampLevel,
  FAN_STEPS,
  flowLabel,
  formatValue,
  formatWithUnit,
  levelColor,
  levelFromRatio,
  levelLight,
  loadChartColors,
  METRIC_META,
  metricDescription,
  metricTone,
  purity,
  saveChartColors,
  spinSeconds,
  stageLabel,
  tipTime,
  TONE_COLOR,
  TOWER_METRIC_KEYS,
  TOWER_RANGES,
  yScale,
  zoneName,
  type TowerAirMetric,
  type TowerRange,
} from '@/lib/tower-air'
import { useAutoCollapseSidebar } from '@/lib/use-auto-collapse-sidebar'
import { useFitHeight } from '@/lib/use-fit-height'
import { useSidebar } from '@/components/ui/sidebar'
import './tower-screen.css'

const errText = (e: unknown, fallback: string) => (e instanceof AxiosError ? (e.response?.data as { message?: string } | undefined)?.message : null) ?? fallback
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ---------- данные ----------
function useTowerStatus() {
  const qc = useQueryClient()
  const key = ['tower-status']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<TowerStatus>('/tower/status')).data, refetchInterval: 3000 })
  const mut = useMutation({
    mutationFn: async (cmd: TowerCommand) => (await api.post<TowerStatus>('/tower/command', cmd)).data,
    onSuccess: (d) => qc.setQueryData(key, d),
  })
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  /** true — команда принята прибором; false — ошибка (тост уже показан) */
  const send = async (cmd: TowerCommand, label: string): Promise<boolean> => {
    setBusy((s) => new Set([...s, cmd.action]))
    try {
      await mut.mutateAsync(cmd)
      return true
    } catch (e) {
      toast.error(errText(e, `Не удалось выполнить «${label}»`))
      return false
    } finally {
      setBusy((s) => new Set([...s].filter((x) => x !== cmd.action)))
    }
  }
  return { data: q.data, updatedAt: q.dataUpdatedAt, isError: q.isError, busy, send }
}

const useSparklines = () =>
  useQuery({ queryKey: ['tower-sparklines'], queryFn: async () => (await api.get<TowerSparklines>('/tower/sparklines')).data, refetchInterval: 5 * 60_000, staleTime: 60_000 }).data

const useHistory = (metric: TowerAirMetric, range: TowerRange) =>
  useQuery({
    queryKey: ['tower-history', metric, range],
    queryFn: async () => (await api.get<TowerHistory>('/tower/history', { params: { metric, range } })).data,
    refetchInterval: range === '24h' ? 60_000 : 5 * 60_000,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  }).data

/** Тикает раз в секунду — для «обновлено N с назад» */
function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

const valueOf = (d: TowerStatus | undefined, m: TowerAirMetric): number | null => d?.[m]?.value ?? null

// ---------- шапка ----------
function Hero({ data, updatedAt, isError }: { data?: TowerStatus; updatedAt: number; isError: boolean }) {
  const { toggleSidebar } = useSidebar()
  const now = useNow()
  const p = purity({ pm25: valueOf(data, 'pm25'), pm10: valueOf(data, 'pm10'), tvoc: valueOf(data, 'tvoc') })
  const lv = airLevel(data?.available ? p : null)
  const available = data?.available ?? false
  const live = !available
    ? { color: '#ff5a5a', text: isError ? 'ошибка запроса' : 'Home Assistant недоступен' }
    : data?.online === false
      ? { color: '#ff5a5a', text: `нет связи с прибором · обновлено ${agoText(now - updatedAt)}` }
      : { color: '#36d986', text: `онлайн · обновлено ${agoText(now - updatedAt)}` }
  const pct = p ?? 0
  return (
    <div className='tw-hero'>
      <div className='tw-hl'>
        <div className='tw-htop'>
          <button type='button' className='tw-menu' aria-label='Открыть меню' onClick={toggleSidebar}>
            <span />
            <span />
            <span />
          </button>
          <div className='tw-brand'>
            <b>TOWER</b> · ВОЗДУХ
          </div>
        </div>
        <div className='tw-q'>
          <span className='t1'>Качество воздуха</span>
          <span className='t2' style={{ color: lv.color }}>
            {lv.word}
          </span>
        </div>
        <div className='tw-live'>
          <i style={{ background: live.color, boxShadow: `0 0 8px ${live.color}` }} />
          {live.text}
        </div>
      </div>
      <div
        className='tw-ring'
        role='img'
        aria-label={p == null ? 'Чистота воздуха: нет данных' : `Чистота воздуха ${p}%`}
        style={{ background: `conic-gradient(${lv.color} 0 ${pct}%, #1b2742 ${pct}% 100%)`, boxShadow: `0 0 18px ${lv.color}40` }}
      >
        <div className='rv'>
          <b>{p == null ? '—' : `${p}%`}</b>
          <small>чистота</small>
        </div>
      </div>
    </div>
  )
}

// ---------- карточки ----------
function Spark({ values, color }: { values?: number[]; color: string }) {
  if (!values || values.length < 2) return <svg viewBox='0 0 100 14' aria-hidden />
  const w = 100
  const h = 14
  const mn = Math.min(...values)
  const mx = Math.max(...values)
  const r = mx - mn || 1
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 1.5 - ((v - mn) / r) * (h - 3)).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio='none' aria-hidden>
      <polyline points={pts} fill='none' stroke={color} strokeWidth='1.5' vectorEffect='non-scaling-stroke' strokeLinejoin='round' />
    </svg>
  )
}

function Cards({ data, sparks, cur, colors, onPick }: { data?: TowerStatus; sparks?: TowerSparklines; cur: TowerAirMetric; colors: Partial<Record<TowerAirMetric, string>>; onPick: (m: TowerAirMetric) => void }) {
  return (
    <div className='tw-grid'>
      {TOWER_METRIC_KEYS.map((m) => {
        const v = valueOf(data, m)
        return (
          <button type='button' key={m} className={`tw-m${m === cur ? ' sel' : ''}`} aria-pressed={m === cur} aria-label={`${METRIC_META[m].label}: ${formatWithUnit(m, v)}`} onClick={() => onPick(m)}>
            <div className='h'>
              <div className='dot' style={{ background: TONE_COLOR[metricTone(m, v)] }} />
              <div className='lbl'>{METRIC_META[m].label}</div>
            </div>
            <div className='vu'>
              <span className='v'>{formatValue(m, v)}</span>
              <span className='u'>{METRIC_META[m].unit}</span>
            </div>
            <div className='d'>{metricDescription(m, v)}</div>
            <Spark values={sparks?.[m]} color={chartColor(m, colors)} />
          </button>
        )
      })}
    </div>
  )
}

// ---------- большой график ----------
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

function Plot({ metric, range, hist, color }: { metric: TowerAirMetric; range: TowerRange; hist?: TowerHistory; color: string }) {
  const [ref, { w: W, h: H }] = useSize<HTMLDivElement>()
  const series = `${metric}:${range}`
  // подсказка привязана к ряду: при смене метрики/периода исчезает сама
  const [hoverAt, setHoverAt] = useState<{ series: string; i: number } | null>(null)
  const hover = hoverAt?.series === series ? hoverAt.i : null
  const setHover = (i: number | null) => setHoverAt(i == null ? null : { series, i })
  const tipRef = useRef<HTMLDivElement>(null)
  const [tipW, setTipW] = useState(110)
  const d = useMemo(() => (hist?.metric === metric && hist.range === range ? hist.points : []), [hist, metric, range])
  useLayoutEffect(() => {
    if (tipRef.current) setTipW(tipRef.current.offsetWidth)
  }, [hover])

  const g = useMemo(() => {
    if (!W || !H || d.length < 2) return null
    const ys = d.map((p) => p[1])
    // шкала по данным: верх — 95-й перцентиль +15%, пик выше обрезается по верху и помечается «▲ N»
    const { bot, top, peak } = yScale(metric, ys)
    const L = 34
    const R = 6
    const T = peak ? 16 : 6
    const B = 24
    const w = W - L - R
    const h = H - T - B
    const t0 = d[0][0]
    const t1 = d[d.length - 1][0]
    const X = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * w
    const Y = (y: number) => T + h - ((Math.min(top, Math.max(bot, y)) - bot) / (top - bot)) * h
    // разрыв линии, если между точками больше трёх шагов (прибор был офлайн / панель не опрашивала)
    const gap = (hist?.step ?? 300_000) * 3
    let path = ''
    let area = ''
    let seg: [number, number][] = []
    const flush = () => {
      if (seg.length === 0) return
      const s = seg.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('')
      path += s
      area += `${s}L${X(seg[seg.length - 1][0]).toFixed(1)} ${T + h}L${X(seg[0][0]).toFixed(1)} ${T + h}Z`
      seg = []
    }
    d.forEach((p, i) => {
      if (i > 0 && p[0] - d[i - 1][0] > gap) flush()
      seg.push(p)
    })
    flush()
    const yTicks = [0, 1, 2].map((k) => bot + ((top - bot) * k) / 2)
    const nx = range === '30d' ? 5 : 6
    const xTicks = Array.from({ length: nx }, (_, k) => d[Math.round(((k + 0.5) * (d.length - 1)) / nx)][0])
    const peakAt = peak ? { x: X(d[peak.index][0]), value: peak.value } : null
    return { X, Y, L, T, w, h, path, area, yTicks, xTicks, peakAt }
  }, [W, H, d, metric, range, hist?.step])

  const pick = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!g) return
    const b = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - b.left
    const t = d[0][0] + ((x - g.L) / g.w) * (d[d.length - 1][0] - d[0][0])
    let best = 0
    for (let i = 1; i < d.length; i++) if (Math.abs(d[i][0] - t) < Math.abs(d[best][0] - t)) best = i
    setHover(best)
  }
  const hp = hover != null && g && d[hover] ? { x: g.X(d[hover][0]), y: g.Y(d[hover][1]), p: d[hover] } : null
  const fmtAxis = (v: number) => (metric === 'temperature' ? v.toFixed(1) : String(Math.round(v)))
  const gid = `tw-gf-${metric}`

  return (
    <div
      ref={ref}
      className='tw-plot'
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pick(e)
      }}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse' || e.buttons) pick(e)
      }}
      onPointerLeave={() => setHover(null)}
      onPointerCancel={() => setHover(null)}
    >
      {g ? (
        <svg aria-label={`График ${METRIC_META[metric].label}`}>
          <defs>
            <linearGradient id={gid} x1='0' x2='0' y1='0' y2='1'>
              <stop offset='0' stopColor={color} stopOpacity='.3' />
              <stop offset='1' stopColor={color} stopOpacity='0' />
            </linearGradient>
          </defs>
          {g.yTicks.map((v) => (
            <g key={`y${v}`}>
              <line x1={g.L} x2={W - 6} y1={g.Y(v)} y2={g.Y(v)} stroke='#1a2540' />
              <text x={g.L - 6} y={g.Y(v) + 4} fill='#6f7d99' fontSize='10' textAnchor='end'>
                {fmtAxis(v)}
              </text>
            </g>
          ))}
          {g.xTicks.map((t) => (
            <g key={`x${t}`}>
              <line x1={g.X(t)} x2={g.X(t)} y1={g.T} y2={g.T + g.h} stroke='#141e34' />
              <text x={g.X(t)} y={H - 7} fill='#6f7d99' fontSize='10' textAnchor='middle'>
                {axisLabel(t, range)}
              </text>
            </g>
          ))}
          <path d={g.area} fill={`url(#${gid})`} />
          <path d={g.path} fill='none' stroke={color} strokeWidth='2' strokeLinejoin='round' />
          {g.peakAt && (
            <text
              x={Math.max(g.L + 18, Math.min(W - 24, g.peakAt.x))}
              y={g.T - 4}
              fill={color}
              fontSize='10'
              fontWeight='700'
              textAnchor='middle'
              className='tw-peak'
            >
              ▲ {formatValue(metric, g.peakAt.value)}
            </text>
          )}
          {hp && (
            <>
              <line x1={hp.x} x2={hp.x} y1={g.T} y2={g.T + g.h} stroke='#cfd8ea' opacity='.8' />
              <circle cx={hp.x} cy={hp.y} r='5' fill={color} stroke='#0b1322' strokeWidth='2' />
            </>
          )}
        </svg>
      ) : (
        <div className='empty'>{hist ? 'История ещё копится — точки появятся в течение нескольких минут' : 'Загрузка…'}</div>
      )}
      {hp && (
        <div ref={tipRef} className='tw-tip' style={{ left: Math.max(4, Math.min(W - tipW - 4, hp.x - tipW / 2)), top: Math.max(2, hp.y - 58) }}>
          <b>{tipTime(hp.p[0], range)}</b>
          <span style={{ color }}>
            {METRIC_META[metric].label} {formatWithUnit(metric, hp.p[1])}
          </span>
        </div>
      )}
    </div>
  )
}

function Chart({ data, cur, setCur, colors, setColor }: { data?: TowerStatus; cur: TowerAirMetric; setCur: (m: TowerAirMetric) => void; colors: Partial<Record<TowerAirMetric, string>>; setColor: (c: string) => void }) {
  const [range, setRange] = useState<TowerRange>('24h')
  const hist = useHistory(cur, range)
  const color = chartColor(cur, colors)
  const own = hist?.metric === cur && hist.range === range
  return (
    <div className='tw-chart'>
      <div className='tw-ch-head'>
        <div className='tw-chr'>
          <div className='tw-ch-ico' style={{ background: `${color}22` }}>
            <svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke={color} strokeWidth='2' strokeLinecap='round' aria-hidden>
              <path d='M3 8h11a3 3 0 1 0-3-3' />
              <path d='M3 12h15a3 3 0 1 1-3 3' />
              <path d='M3 16h7' />
            </svg>
          </div>
          <div className='tw-ch-name'>{METRIC_META[cur].label}</div>
          <div className='tw-ch-val' style={{ color }}>
            {formatWithUnit(cur, valueOf(data, cur))}
          </div>
          <div className='tw-ch-mm'>
            макс. {formatWithUnit(cur, own ? hist.max : null)}
            <br />
            мин. {formatWithUnit(cur, own ? hist.min : null)}
          </div>
        </div>
        <div className='tw-colors'>
          <span>цвет графика</span>
          {CHART_PALETTE.map((c) => (
            <button type='button' key={c} aria-label={`Цвет графика ${c}`} aria-pressed={c === color} className={`tw-cdot${c === color ? ' on' : ''}`} style={{ background: c, boxShadow: `0 0 8px ${c}88` }} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
      <div className='tw-ch-ctl'>
        {TOWER_RANGES.map((r) => (
          <button type='button' key={r.id} className={`tw-pill${r.id === range ? ' on' : ''}`} aria-pressed={r.id === range} onClick={() => setRange(r.id)}>
            {r.label}
          </button>
        ))}
        <div className='tw-sep' />
        {CHART_PILLS.map((m) => (
          <button type='button' key={m} className={`tw-pill${m === cur ? ' on' : ''}`} aria-pressed={m === cur} onClick={() => setCur(m)}>
            {METRIC_META[m].label}
          </button>
        ))}
      </div>
      <Plot metric={cur} range={range} hist={hist} color={color} />
    </div>
  )
}

// ---------- анимация очистки (canvas) ----------
type Particle = {
  k: 'crumb' | 'fiber' | 'speck' | 'clean' | 'spark'
  x: number
  y: number
  vx: number
  vy: number
  s?: number
  rot?: number
  vr?: number
  col?: string
  pts?: [number, number][]
  len?: number
  bend?: number
  wob?: number
  life?: number
}
const DEBRIS = ['#8d7a63', '#a08b6d', '#6f6658', '#b5a184', '#7c7f86', '#5d5247']

/** Мусор затягивается в вентилятор, сверху выходят струйки чистого воздуха. requestAnimationFrame; цикл
 *  останавливается, когда вкладка скрыта, при «уменьшении движения» и когда питание выключено и частиц не осталось. */
function PurifierCanvas({ state, on }: { state: React.RefObject<{ lvl: number; on: boolean; cx: number; cy: number }>; on: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = canvas.current
    const g = cv?.getContext('2d')
    if (!cv || !g) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let PW = 0
    let PH = 0
    let parts: Particle[] = []
    let acc = 0
    let raf = 0
    const size = () => {
      const dpr = window.devicePixelRatio || 1
      PW = cv.clientWidth
      PH = cv.clientHeight
      cv.width = PW * dpr
      cv.height = PH * dpr
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const ro = new ResizeObserver(size)
    ro.observe(cv)
    size()
    const spawn = (c: { x: number; y: number }) => {
      const a = Math.random() * Math.PI * 2
      const r = 70 + Math.random() * 60
      const t = Math.random()
      const p: Particle = {
        k: t < 0.45 ? 'crumb' : t < 0.72 ? 'fiber' : 'speck',
        x: c.x + Math.cos(a) * r,
        y: c.y + Math.sin(a) * r * 0.5,
        s: 1.4 + Math.random() * 2.4,
        rot: Math.random() * 6.3,
        vr: (Math.random() - 0.5) * 0.15,
        col: DEBRIS[(Math.random() * DEBRIS.length) | 0],
        vx: 0,
        vy: 0,
      }
      if (p.k === 'crumb') {
        const n = 3 + ((Math.random() * 3) | 0)
        p.pts = Array.from({ length: n }, (_, i) => {
          const an = (i / n) * 6.283 + Math.random() * 0.6
          return [Math.cos(an) * (0.6 + Math.random() * 0.6), Math.sin(an) * (0.6 + Math.random() * 0.6)]
        })
      }
      if (p.k === 'fiber') {
        p.len = 5 + Math.random() * 6
        p.bend = (Math.random() - 0.5) * 5
      }
      parts.push(p)
    }
    const tick = () => {
      raf = 0
      const st = state.current
      const lvl = st.lvl
      const powerOn = st.on
      const c = { x: st.cx, y: st.cy }
      const lc = levelColor(lvl)
      const lc2 = levelLight(lvl)
      if (powerOn) {
        acc += lvl * 0.11
        while (acc >= 1) {
          acc--
          spawn(c)
        }
      }
      g.clearRect(0, 0, PW, PH)
      if (powerOn) {
        g.strokeStyle = lc
        g.globalAlpha = 0.08 + lvl * 0.012
        g.lineWidth = 1
        for (let k = 0; k < 2; k++) {
          g.beginPath()
          g.ellipse(c.x, c.y, 30 + k * 16, (30 + k * 16) * 0.5, 0, 0, 6.3)
          g.stroke()
        }
        g.globalAlpha = 1
      }
      const next: Particle[] = []
      for (const p of parts) {
        if (p.k === 'clean' || p.k === 'spark') {
          p.x += p.vx
          p.y += p.vy
          p.vy -= 0.006
          p.life = (p.life ?? 1) - (p.k === 'spark' ? 0.06 : 0.022)
          if (p.life <= 0) continue
          g.globalAlpha = p.life * (p.k === 'spark' ? 0.9 : 0.6)
          if (p.k === 'spark') {
            g.fillStyle = lc2
            g.beginPath()
            g.arc(p.x, p.y, 1.2, 0, 6.3)
            g.fill()
          } else {
            g.strokeStyle = lc2
            g.lineWidth = 1.3
            g.beginPath()
            g.moveTo(p.x, p.y)
            g.quadraticCurveTo(p.x - p.vx * 3 + (p.wob ?? 0), p.y - p.vy * 3, p.x - p.vx * 7, p.y - p.vy * 7)
            g.stroke()
          }
          g.globalAlpha = 1
          next.push(p)
          continue
        }
        const dx = c.x - p.x
        const dy = c.y - p.y
        const dist = Math.hypot(dx, dy) || 1
        const pull = (0.025 + lvl * 0.018) * (powerOn ? 1 : 0.15) * (1 + 40 / dist)
        p.vx = p.vx * 0.9 + ((dx / dist) * pull + (dy / dist) * pull * 0.7) * 1.6
        p.vy = p.vy * 0.9 + ((dy / dist) * pull - (dx / dist) * pull * 0.7) * 1.6
        p.x += p.vx
        p.y += p.vy
        p.rot = (p.rot ?? 0) + (p.vr ?? 0) + (powerOn ? lvl * 0.01 : 0)
        if (dist < 13) {
          for (let i = 0; i < 2; i++) {
            const a = Math.random() * 6.3
            next.push({ k: 'spark', x: c.x + Math.cos(a) * 6, y: c.y + Math.sin(a) * 6, vx: Math.cos(a) * 0.8, vy: Math.sin(a) * 0.8, life: 1 })
          }
          continue
        }
        const sc = Math.min(1, dist / 34)
        g.save()
        g.translate(p.x, p.y)
        g.rotate(p.rot)
        g.globalAlpha = Math.min(0.9, dist / 26)
        if (p.k === 'crumb' && p.pts) {
          g.fillStyle = p.col ?? DEBRIS[0]
          g.beginPath()
          p.pts.forEach((q, i) => {
            const X = q[0] * (p.s ?? 2) * sc * 1.3
            const Y = q[1] * (p.s ?? 2) * sc * 1.3
            if (i) g.lineTo(X, Y)
            else g.moveTo(X, Y)
          })
          g.closePath()
          g.fill()
        } else if (p.k === 'fiber') {
          g.strokeStyle = p.col ?? DEBRIS[0]
          g.lineWidth = 0.9
          g.lineCap = 'round'
          g.beginPath()
          const l = (p.len ?? 6) * sc
          g.moveTo(-l / 2, 0)
          g.quadraticCurveTo(0, (p.bend ?? 0) * sc, l / 2, 0)
          g.stroke()
        } else {
          g.fillStyle = p.col ?? DEBRIS[0]
          g.beginPath()
          g.arc(0, 0, (p.s ?? 2) * 0.6 * sc, 0, 6.3)
          g.fill()
        }
        g.restore()
        g.globalAlpha = 1
        next.push(p)
      }
      if (powerOn && Math.random() < lvl * 0.06) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.8
        const sp = 0.5 + lvl * 0.11
        next.push({ k: 'clean', x: c.x + Math.cos(a) * 14, y: c.y + Math.sin(a) * 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, wob: (Math.random() - 0.5) * 6, life: 1 })
      }
      parts = next
      if (document.hidden) return
      if (!powerOn && parts.length === 0) {
        g.clearRect(0, 0, PW, PH)
        return
      }
      raf = requestAnimationFrame(tick)
    }
    const start = () => {
      if (!raf && !document.hidden) raf = requestAnimationFrame(tick)
    }
    const onVis = () => {
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf)
        raf = 0
      } else start()
    }
    document.addEventListener('visibilitychange', onVis)
    start()
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
    }
    // `on` в зависимостях — чтобы после включения питания цикл, остановившийся при выключенном, запустился снова
  }, [state, on])
  return <canvas ref={canvas} aria-hidden />
}

// ---------- управление ----------
/** центр ручки по вертикали внутри бегунка, px (см. .tw-knob в tower-screen.css: top 2 + 23) */
const KNOB_CY = 25
function Controls({ data, busy, send }: { data?: TowerStatus; busy: ReadonlySet<string>; send: (c: TowerCommand, label: string) => Promise<boolean> }) {
  const available = data?.available ?? false
  const on = data?.on ?? false
  const mode = data?.mode ?? null
  const [drag, setDrag] = useState<number | null>(null)
  /** ступень, отправленная прибору и ещё не подтверждённая им («ожидание») */
  const [pending, setPending] = useState<number | null>(null)
  const lvl = clampLevel(drag ?? pending ?? data?.speed ?? 1)
  const faderRef = useRef<HTMLDivElement>(null)
  const [faderW, setFaderW] = useState(0)
  useLayoutEffect(() => {
    const el = faderRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setFaderW(el.clientWidth))
    ro.observe(el)
    setFaderW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const pct = (lvl - 1) / (FAN_STEPS - 1)
  // центр вентилятора и ступень для canvas: цикл анимации читает их из ref, не перезапускаясь на каждый шаг
  const anim = useRef({ lvl, on, cx: 0, cy: KNOB_CY })
  useLayoutEffect(() => {
    anim.current = { lvl, on: on && available, cx: 22 + pct * faderW, cy: KNOB_CY }
  }, [lvl, on, available, pct, faderW])

  const pickMode = async (m: 'manual' | 'auto') => {
    if (m === mode) return
    const ok = await send({ action: 'mode', value: m }, m === 'auto' ? 'Smart' : 'Manual')
    // Переход в Manual: HA сам не применяет видимую скорость — отправляем ту, что показана (как раньше в tower-card).
    // Пауза — облако Electrolux иногда «проглатывает» вторую команду сразу вслед за первой (живой тест 10.12.2026).
    if (ok && m === 'manual' && data?.speed != null) {
      await sleep(1000)
      await send({ action: 'speed', value: data.speed }, 'Скорость')
    }
  }

  /** После отпускания пальца — одна отправка: в Smart сначала «Manual», затем скорость. «Ожидание» держится, пока
   *  backend не подтвердит ступень по факту (он сам перечитывает прибор и при нужде повторяет команду, см.
   *  verifySpeedApplied в backend/src/routes/tower.ts); при ошибке ручка возвращается к реальной скорости */
  const commit = async (n: number) => {
    if (n === data?.speed && mode === 'manual') return
    setPending(n)
    try {
      let ok = true
      if (mode !== 'manual') {
        ok = await send({ action: 'mode', value: 'manual' }, 'Manual')
        if (ok) await sleep(1000)
      }
      if (ok) await send({ action: 'speed', value: n }, 'Скорость')
    } finally {
      setPending(null)
    }
  }

  const fromX = (clientX: number) => {
    const b = faderRef.current?.getBoundingClientRect()
    if (!b || !b.width) return null
    return levelFromRatio((clientX - b.left) / b.width)
  }
  const disabled = !available || busy.has('speed') || busy.has('mode')
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const n = fromX(e.clientX)
    if (n != null) setDrag(n)
  }
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag == null) return
    const n = fromX(e.clientX)
    if (n != null && n !== drag) {
      setDrag(n)
      navigator.vibrate?.(8)
    }
  }
  const onUp = () => {
    if (drag == null) return
    const n = drag
    setDrag(null)
    void commit(n)
  }

  const c = levelColor(lvl)
  const c2 = levelLight(lvl)
  const waiting = pending != null
  const knobCls = ['tw-knob', !(on && available) && 'stop', mode !== 'manual' && drag == null && !waiting && 'smart', waiting && 'pending'].filter(Boolean).join(' ')

  return (
    <div className='tw-ctl'>
      <div className='tw-modes'>
        <button type='button' className={`tw-mode${mode === 'auto' ? ' on' : ''}`} aria-pressed={mode === 'auto'} disabled={!available || busy.has('mode')} onClick={() => void pickMode('auto')}>
          <div className='mt'>Smart</div>
          <div className='ms'>{mode === 'auto' ? 'ВКЛ' : 'ВЫКЛ'}</div>
        </button>
        <button
          type='button'
          className={`tw-power${on ? '' : ' off'}${busy.has('power') ? ' busy' : ''}`}
          aria-label={on ? 'Выключить TOWER' : 'Включить TOWER'}
          aria-pressed={on}
          disabled={!available || busy.has('power')}
          onClick={() => void send({ action: 'power', value: on ? 'off' : 'on' }, on ? 'Выключение' : 'Включение')}
        >
          <svg viewBox='0 0 24 24' width='25' height='25' fill='none' stroke='currentColor' strokeWidth='2.3' strokeLinecap='round' aria-hidden>
            <path d='M12 3.2v8.4' />
            <path d='M6.4 7.1a8 8 0 1 0 11.2 0' />
          </svg>
        </button>
        <button type='button' className={`tw-mode${mode === 'manual' ? ' on' : ''}`} aria-pressed={mode === 'manual'} disabled={!available || busy.has('mode')} onClick={() => void pickMode('manual')}>
          <div className='mt'>Manual</div>
          <div className='ms'>{mode === 'manual' ? 'ВКЛ' : 'ВЫКЛ'}</div>
        </button>
      </div>
      <div className='tw-stage' aria-hidden>
        <span style={{ color: c }}>
          {stageLabel(lvl)}
          {waiting ? ' · ожидание…' : mode === 'auto' && drag == null ? ' · Smart' : ''}
        </span>
        <span className='flow' style={{ color: c }}>
          {flowLabel(lvl)}
        </span>
      </div>
      <div
        ref={faderRef}
        className={`tw-fader${drag != null ? ' drag' : ''}${disabled && !waiting ? ' dis' : ''}`}
        role='slider'
        aria-label='Скорость вентилятора'
        aria-valuemin={1}
        aria-valuemax={FAN_STEPS}
        aria-valuenow={lvl}
        aria-valuetext={`${lvl}: ${zoneName(lvl)}${waiting ? ', ожидание' : ''}`}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(e) => {
          if (disabled) return
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') void commit(clampLevel(lvl + 1))
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') void commit(clampLevel(lvl - 1))
        }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => setDrag(null)}
      >
        <PurifierCanvas state={anim} on={on && available} />
        <div className='tw-zbar'>
          <div className='tw-grad tw-under' />
          <div className='tw-fill' style={{ width: `calc(${pct * 100}% + 4px)` }}>
            <div className='tw-grad' style={{ width: faderW }} />
          </div>
        </div>
        <div className={knobCls} style={{ left: `${pct * 100}%`, filter: `drop-shadow(0 0 6px ${c}cc) drop-shadow(0 0 14px ${c}55)` }}>
          <svg viewBox='0 0 48 48' style={{ animationDuration: `${spinSeconds(lvl)}s` }} aria-hidden>
            <defs>
              <linearGradient id='tw-bl' x1='0' y1='0' x2='1' y2='1'>
                <stop offset='0' stopColor={c2} />
                <stop offset='1' stopColor={c} />
              </linearGradient>
            </defs>
            <g fill='url(#tw-bl)'>
              <path d='M24 24 C22 14 25 6 31 5 C36 5 36 12 31 16 C28 19 26 21 24 24Z' />
              <path d='M24 24 C22 14 25 6 31 5 C36 5 36 12 31 16 C28 19 26 21 24 24Z' transform='rotate(120 24 24)' />
              <path d='M24 24 C22 14 25 6 31 5 C36 5 36 12 31 16 C28 19 26 21 24 24Z' transform='rotate(240 24 24)' />
            </g>
            <circle cx='24' cy='24' r='4.2' fill='#0b1322' stroke={c2} strokeWidth='1.6' />
          </svg>
        </div>
      </div>
    </div>
  )
}

// ---------- экран ----------
export function TowerScreen() {
  const { data, updatedAt, isError, busy, send } = useTowerStatus()
  const sparks = useSparklines()
  const [cur, setCur] = useState<TowerAirMetric>('pm25')
  const [colors, setColors] = useState(() => loadChartColors())
  const ref = useRef<HTMLDivElement>(null)
  const height = useFitHeight(ref)
  // iPad с раскрытым меню: экран TOWER рассчитан на свою полную ширину (520 px, .tw-app max-width)
  useAutoCollapseSidebar(ref, 520)

  // плавающая кнопка меню панели на этом экране не нужна (своя в шапке) — см. tower-screen.css
  useLayoutEffect(() => {
    document.documentElement.dataset.towerScreen = ''
    window.dispatchEvent(new Event('resize'))
    return () => {
      delete document.documentElement.dataset.towerScreen
      window.dispatchEvent(new Event('resize'))
    }
  }, [])

  const setColor = (c: string) =>
    setColors((prev) => {
      const next = { ...prev, [cur]: c }
      saveChartColors(next)
      return next
    })

  return (
    <div ref={ref} className='tw-app' style={{ height: height ?? '100svh' }}>
      <Hero data={data} updatedAt={updatedAt} isError={isError} />
      <Cards data={data} sparks={sparks} cur={cur} colors={colors} onPick={setCur} />
      <Chart data={data} cur={cur} setCur={setCur} colors={colors} setColor={setColor} />
      <Controls data={data} busy={busy} send={send} />
    </div>
  )
}
