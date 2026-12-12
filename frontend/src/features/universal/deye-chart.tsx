// График вкладки «Deye» по настоящему времени: серии от нуля вверх (заряд и разряд — разные серии по модулю),
// необязательная тонкая линия справа со своей шкалой (напряжение), под графиком — часы по Киеву на круглых
// значениях и вертикальная сетка по ним. Палец/мышь по графику — курсор с точками и подсказкой; курсор общий
// для всех графиков вкладки (DeyeCursorProvider): ведёшь по одному — та же линия в то же время на остальных.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { clock, gapBefore, nearestIndex, niceMax, segments, timeTicks } from '@/lib/deye-chart'

// ─── Общий курсор ──────────────────────────────────────────────────────────────────────────────────────────
type Cursor = { t: number | null; fading: boolean; set: (t: number) => void; release: () => void; clear: () => void }
const CursorCtx = createContext<Cursor | null>(null)
/** После того как палец отпущен, курсор держится столько и плавно гаснет */
const HOLD_MS = 2000
const FADE_MS = 300

export function DeyeCursorProvider({ children }: { children: React.ReactNode }) {
  const [t, setT] = useState<number | null>(null)
  const [fading, setFading] = useState(false)
  const timers = useRef<number[]>([])
  const stop = () => {
    timers.current.forEach((id) => window.clearTimeout(id))
    timers.current = []
  }
  useEffect(() => stop, [])
  const set = useCallback((v: number) => {
    stop()
    setFading(false)
    setT(v)
  }, [])
  const release = useCallback(() => {
    stop()
    timers.current.push(
      window.setTimeout(() => {
        setFading(true)
        timers.current.push(window.setTimeout(() => (setT(null), setFading(false)), FADE_MS))
      }, HOLD_MS),
    )
  }, [])
  const clear = useCallback(() => {
    stop()
    setT(null)
    setFading(false)
  }, [])
  const value = useMemo(() => ({ t, fading, set, release, clear }), [t, fading, set, release, clear])
  return <CursorCtx.Provider value={value}>{children}</CursorCtx.Provider>
}

function useLocalCursor(): Cursor {
  const [t, setT] = useState<number | null>(null)
  return { t, fading: false, set: setT, release: () => setT(null), clear: () => setT(null) }
}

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
  return { ref, ...size }
}

// ─── График ────────────────────────────────────────────────────────────────────────────────────────────────
export type ChartSeries = {
  key: string
  color: string
  values: number[]
  /** left — от нуля по общей левой шкале (с заливкой); right — тонкая линия со своей шкалой min…max справа */
  axis: 'left' | 'right'
}

export function TimeChart({
  ts,
  span,
  step,
  live,
  series,
  leftFmt,
  rightFmt,
  tip,
  fill,
  floor = 1,
  label,
}: {
  ts: number[]
  /** окно в секундах: правый край — последняя точка, левый — на span раньше */
  span: number
  /** шаг меток времени, с */
  step: number
  /** живой режим: подсказка с секундами */
  live: boolean
  series: ChartSeries[]
  leftFmt: (v: number) => string
  rightFmt?: (v: number) => string
  /** строки подсказки для точки i (значения всех серий словами) */
  tip: (i: number) => { text: string; color?: string }[]
  /** растягиваться по высоте блока (вкладка на движке раскладки); иначе фиксированная высота (телефон) */
  fill: boolean
  /** минимальный верх левой шкалы (чтобы почти нулевой ряд не раздувался во весь график) */
  floor?: number
  label: string
}) {
  const shared = useContext(CursorCtx)
  const local = useLocalCursor()
  const cursor = shared ?? local
  const { ref: plotRef, w, h } = useSize<HTMLDivElement>()
  const n = ts.length
  const t1 = n ? ts[n - 1] : 0
  const t0 = t1 - span
  const gaps = useMemo(() => gapBefore(ts), [ts])

  const left = series.filter((s) => s.axis === 'left')
  const right = series.find((s) => s.axis === 'right')
  const top = niceMax(Math.max(0, ...left.flatMap((s) => s.values)), floor)
  const rr = right && right.values.length ? { min: Math.min(...right.values), max: Math.max(...right.values) } : null
  const PAD = 3
  const x = (t: number) => ((t - t0) / span) * w
  const yL = (v: number) => h - PAD - (Math.min(v, top) / top) * (h - 2 * PAD)
  const yR = (v: number) => (rr ? h - PAD - ((v - rr.min) / Math.max(1e-6, rr.max - rr.min)) * (h - 2 * PAD) : 0)
  const ticks = n ? timeTicks(t0, t1, step) : []

  const pathOf = (idx: number[], y: (v: number) => number, vals: number[]) => idx.map((i, k) => `${k ? 'L' : 'M'}${x(ts[i]).toFixed(1)},${y(vals[i]).toFixed(1)}`).join(' ')
  const tFrom = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return t0 + Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width))) * span
  }

  const ct = cursor.t != null && n > 1 && cursor.t >= t0 - span * 0.02 && cursor.t <= t1 + span * 0.02 ? cursor.t : null
  const ci = ct != null ? nearestIndex(ts, ct) : -1
  const cx = ct != null ? x(Math.min(t1, Math.max(t0, ct))) : 0
  const lines = ci >= 0 ? tip(ci) : []

  return (
    <div className={cn('flex w-full min-w-0 flex-col gap-0.5', fill && 'min-h-0 flex-1')}>
      <div className={cn('flex w-full min-w-0 gap-1.5', fill ? 'min-h-16 flex-1' : 'h-36')}>
        {/* левая шкала: максимум сверху, «0» снизу */}
        <div className='flex w-11 shrink-0 flex-col justify-between py-0.5 text-right text-[10px] leading-3 text-muted-foreground tabular-nums'>
          <span>{n > 1 ? leftFmt(top) : ''}</span>
          <span>{leftFmt(0)}</span>
        </div>
        <div
          ref={plotRef}
          role='img'
          aria-label={label}
          data-deye-chart={label}
          className='relative min-w-0 flex-1 cursor-crosshair rounded-md bg-muted/20 select-none'
          style={{ touchAction: 'none' }}
          onPointerDown={(e) => {
            if (e.pointerType !== 'mouse') e.currentTarget.setPointerCapture(e.pointerId)
            cursor.set(tFrom(e.clientX, e.currentTarget))
          }}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' || e.buttons || e.pressure > 0) cursor.set(tFrom(e.clientX, e.currentTarget))
          }}
          onPointerUp={(e) => e.pointerType !== 'mouse' && cursor.release()}
          onPointerCancel={() => cursor.release()}
          onPointerLeave={(e) => e.pointerType === 'mouse' && cursor.clear()}
        >
          {w > 0 && h > 0 && n > 1 && (
            <svg width={w} height={h} className='absolute inset-0 overflow-visible' aria-hidden>
              {ticks.map((t) => (
                <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={h} className='text-border' stroke='currentColor' strokeWidth={1} />
              ))}
              <line x1={0} x2={w} y1={yL(top / 2)} y2={yL(top / 2)} className='text-border' stroke='currentColor' strokeWidth={1} strokeDasharray='2 4' />
              <line x1={0} x2={w} y1={yL(0)} y2={yL(0)} className='text-muted-foreground/60' stroke='currentColor' strokeWidth={1} />
              {left.map((s) =>
                segments(s.values, gaps).map((seg, k) => (
                  <g key={`${s.key}-${k}`}>
                    <path d={`${pathOf(seg, yL, s.values)} L${x(ts[seg[seg.length - 1]]).toFixed(1)},${yL(0)} L${x(ts[seg[0]]).toFixed(1)},${yL(0)} Z`} fill={s.color} fillOpacity={0.22} />
                    <path d={pathOf(seg, yL, s.values)} fill='none' stroke={s.color} strokeWidth={2} strokeLinejoin='round' strokeLinecap='round' />
                  </g>
                )),
              )}
              {right &&
                segments(
                  right.values.map(() => 1),
                  gaps,
                ).map((seg, k) => <path key={`r-${k}`} d={pathOf(seg, yR, right.values)} fill='none' stroke={right.color} strokeWidth={1.25} strokeOpacity={0.9} />)}
            </svg>
          )}
          {ci >= 0 && (
            <div className={cn('pointer-events-none absolute inset-0 transition-opacity', cursor.fading ? 'opacity-0' : 'opacity-100')} style={{ transitionDuration: `${FADE_MS}ms` }} data-deye-cursor>
              <div className='absolute top-0 bottom-0 w-px bg-foreground/70' style={{ left: cx }} />
              {left.map((s) => (
                <span key={s.key} className='absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background' style={{ left: x(ts[ci]), top: yL(s.values[ci]), background: s.color, opacity: s.values[ci] > 0 ? 1 : 0.35 }} />
              ))}
              {right && <span className='absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background' style={{ left: x(ts[ci]), top: yR(right.values[ci]), background: right.color }} />}
              <div
                className='absolute top-1 z-10 rounded-md border bg-card/95 px-2 py-1 text-xs whitespace-nowrap shadow-md'
                style={{ left: cx, transform: `translateX(${cx > w * 0.7 ? 'calc(-100% - 8px)' : '8px'})` }}
              >
                <div className='font-semibold tabular-nums'>{clock(ts[ci], live)}</div>
                {lines.map((l) => (
                  <div key={l.text} className='tabular-nums' style={l.color ? { color: l.color } : undefined}>
                    {l.text}
                  </div>
                ))}
              </div>
            </div>
          )}
          {n < 2 && <div className='absolute inset-0 flex items-center justify-center text-xs text-muted-foreground'>Нет данных за период</div>}
        </div>
        {/* правая шкала — только у тонкой линии (напряжение): min…max её цветом */}
        {/* правое поле есть всегда — графики в одной колонке совпадают по ширине и времени */}
        <div className='flex w-11 shrink-0 flex-col justify-between py-0.5 text-[10px] leading-3 tabular-nums' style={right ? { color: right.color } : undefined}>
          <span>{rr && rightFmt ? rightFmt(rr.max) : ''}</span>
          <span>{rr && rightFmt ? rightFmt(rr.min) : ''}</span>
        </div>
      </div>
      {/* часы под графиком — по тем же меткам, что вертикальная сетка */}
      <div className='flex gap-1.5'>
        <div className='w-11 shrink-0' />
        <div className='relative h-3.5 min-w-0 flex-1 text-[10px] leading-3.5 text-muted-foreground tabular-nums'>
          {w > 0 &&
            ticks.map((t) => {
              const px = x(t)
              return (
                <span key={t} className='absolute top-0 -translate-x-1/2 whitespace-nowrap' style={{ left: Math.min(w - 14, Math.max(14, px)) }}>
                  {clock(t)}
                </span>
              )
            })}
        </div>
        <div className='w-11 shrink-0' />
      </div>
    </div>
  )
}
