// График вкладки «Deye» по настоящему времени: серии от нуля вверх (заряд и разряд — разные серии по модулю),
// лёгкая сетка значений с подписями слева (0, середина, верх), под графиком — часы по Киеву на круглых значениях
// и вертикальная сетка по ним, полупрозрачные полосы (интервалы без света). Палец/мышь по графику — курсор с
// точками и подсказкой; курсор общий для всех графиков вкладки (DeyeCursorProvider).
//
// Живое движение (2026-12-14): окно времени непрерывно едет влево по часам устройства. React перерисовывает
// график только при новых данных/курсоре — относительно «базового» момента base; между перерисовками сдвиг
// окна (now − base) применяется к слою с линиями, сеткой, часами и курсором одним transform: translateX — каждый
// кадр (requestAnimationFrame) в живом режиме, раз в секунду в периодах в часах. Правый край в живом режиме
// отстаёт на LIVE_DELAY: новые точки приходят за краем и въезжают сами — без рывка. Скрытая вкладка — цикл
// стоит (visibilitychange), prefers-reduced-motion — без сдвига между обновлениями данных.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { clock, gapBefore, nearestIndex, niceMax, segments, slidePx, timeTicks, valueTicks } from '@/lib/deye-chart'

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

// ─── Плавный сдвиг окна ────────────────────────────────────────────────────────────────────────────────────
const nowSec = () => Date.now() / 1000
function useReducedMotion() {
  const [r, setR] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!m) return
    const on = () => setR(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return r
}
/** Каждый кадр (или раз в секунду, smooth=false) сдвигает три слоя (линии, курсор, часы) на −(now − base) секунд
 *  в пикселях. Возвращает ref этих слоёв */
function useSlide(base: number, w: number, span: number, smooth: boolean) {
  const reduced = useReducedMotion()
  const lines = useRef<SVGGElement>(null)
  const cursorLayer = useRef<HTMLDivElement>(null)
  const axis = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    let last = NaN
    const apply = () => {
      const dx = -slidePx(nowSec() - base, w, span)
      if (Math.abs(dx - last) < 0.05) return
      last = dx
      for (const el of [lines.current, cursorLayer.current, axis.current]) if (el) el.style.transform = `translate3d(${dx.toFixed(2)}px,0,0)`
      // подпись часов, которая у края не помещается целиком, прячем (а не показываем обрезанной «06:5»)
      for (const t of axis.current?.querySelectorAll<HTMLElement>('[data-x]') ?? []) {
        const cx = Number(t.dataset.x) + dx
        const half = t.offsetWidth / 2
        t.style.visibility = cx - half < 0 || cx + half > w ? 'hidden' : 'visible'
      }
    }
    apply()
    if (reduced || w <= 0) return
    let raf = 0
    let iv = 0
    const start = () => {
      if (document.hidden) return
      if (smooth) {
        const loop = () => {
          apply()
          raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
      } else iv = window.setInterval(apply, 1000)
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      window.clearInterval(iv)
      raf = 0
      iv = 0
    }
    const onVis = () => (document.hidden ? stop() : (apply(), start()))
    start()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [base, w, span, smooth, reduced])
  return { lines, cursorLayer, axis }
}

// ─── График ────────────────────────────────────────────────────────────────────────────────────────────────
export type ChartSeries = {
  key: string
  color: string
  values: number[]
}
export type ChartBand = { from: number; to: number; color: string; title: string }

export function TimeChart({
  ts,
  span,
  step,
  live,
  delay = 0,
  series,
  leftFmt,
  tip,
  fill,
  floor = 1,
  label,
  bands = [],
}: {
  ts: number[]
  /** окно в секундах: правый край — «сейчас» минус delay, левый — на span раньше */
  span: number
  /** шаг меток времени, с */
  step: number
  /** живой режим: подсказка с секундами, сдвиг окна каждый кадр */
  live: boolean
  /** отставание правого края от «сейчас», с (см. LIVE_DELAY) */
  delay?: number
  series: ChartSeries[]
  leftFmt: (v: number) => string
  /** строки подсказки для точки i (значения всех серий словами) */
  tip: (i: number) => { text: string; color?: string }[]
  /** растягиваться по высоте блока (вкладка на движке раскладки); иначе фиксированная высота (телефон) */
  fill: boolean
  /** минимальный верх левой шкалы (чтобы почти нулевой ряд не раздувался во весь график) */
  floor?: number
  label: string
  /** полупрозрачные полосы по времени (интервалы без света) */
  bands?: ChartBand[]
}) {
  const shared = useContext(CursorCtx)
  const local = useLocalCursor()
  const cursor = shared ?? local
  const { ref: plotRef, w, h } = useSize<HTMLDivElement>()
  const n = ts.length
  // «База» — момент этой перерисовки: координаты считаются от окна в этот момент, дальше окно едет transform'ом
  // eslint-disable-next-line react-hooks/exhaustive-deps -- новая база только при новых данных, размере, окне
  const base = useMemo(() => nowSec(), [ts, w, h, span, delay])
  const t1 = base - delay
  const t0 = t1 - span
  const gaps = useMemo(() => gapBefore(ts), [ts])
  const { lines: linesRef, cursorLayer: cursorRef, axis: axisRef } = useSlide(base, w, span, live)

  const top = niceMax(Math.max(0, ...series.flatMap((s) => s.values)), floor)
  const PAD = 3
  const x = (t: number) => ((t - t0) / span) * w
  const yL = (v: number) => h - PAD - (Math.min(v, top) / top) * (h - 2 * PAD)
  // метки и вертикальная сетка — с запасом справа (въезжают при сдвиге) и слева (уезжают)
  const ticks = n ? timeTicks(t0 - span * 0.1, t1 + span * 0.25, step) : []

  const pathOf = (idx: number[], vals: number[]) => idx.map((i, k) => `${k ? 'L' : 'M'}${x(ts[i]).toFixed(1)},${yL(vals[i]).toFixed(1)}`).join(' ')
  // время под пальцем — по окну в момент касания (окно едет), а не в момент перерисовки
  const tFrom = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    const end = nowSec() - delay
    return end - span + Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width))) * span
  }

  const ct = cursor.t != null && n > 1 && cursor.t >= t0 - span * 0.05 && cursor.t <= t1 + span * 0.05 ? cursor.t : null
  const ci = ct != null ? nearestIndex(ts, ct) : -1
  const cx = ct != null ? x(ct) : 0
  const lines = ci >= 0 ? tip(ci) : []
  const vt = valueTicks(top)

  return (
    <div className={cn('flex w-full min-w-0 flex-col gap-0.5', fill && 'min-h-0 flex-1')}>
      <div className={cn('flex w-full min-w-0 gap-1.5', fill ? 'min-h-16 flex-1' : 'h-36')}>
        {/* левая шкала: подписи на уровне линий сетки (0, середина, верх) */}
        <div className='relative w-11 shrink-0 text-right text-[10px] leading-3 text-muted-foreground tabular-nums' aria-hidden>
          {h > 0 &&
            n > 1 &&
            vt.map((v, k) => (
              <span key={k} className='absolute right-0 whitespace-nowrap' style={{ top: Math.min(h - 12, Math.max(0, yL(v) - 6)) }} data-value-tick>
                {leftFmt(v)}
              </span>
            ))}
        </div>
        <div
          ref={plotRef}
          role='img'
          aria-label={label}
          data-deye-chart={label}
          className='relative min-w-0 flex-1 cursor-crosshair overflow-hidden rounded-md bg-muted/20 select-none'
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
            <svg width={w} height={h} className='absolute inset-0' aria-hidden>
              {/* горизонтальная сетка значений — неподвижна */}
              {vt.slice(1).map((v, k) => (
                <line key={k} x1={0} x2={w} y1={yL(v)} y2={yL(v)} className='text-border' stroke='currentColor' strokeOpacity={0.6} strokeWidth={1} />
              ))}
              <line x1={0} x2={w} y1={yL(0)} y2={yL(0)} className='text-muted-foreground/60' stroke='currentColor' strokeWidth={1} />
              <g ref={linesRef} data-deye-slide style={{ willChange: 'transform' }}>
                {bands.map((b) => (
                  <rect key={`${b.from}`} x={x(b.from)} width={Math.max(1, x(b.to) - x(b.from))} y={0} height={h} fill={b.color} fillOpacity={0.12} data-deye-band>
                    <title>{b.title}</title>
                  </rect>
                ))}
                {ticks.map((t) => (
                  <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={h} className='text-border' stroke='currentColor' strokeWidth={1} />
                ))}
                {series.map((s) =>
                  segments(s.values, gaps).map((seg, k) => (
                    <g key={`${s.key}-${k}`}>
                      <path d={`${pathOf(seg, s.values)} L${x(ts[seg[seg.length - 1]]).toFixed(1)},${yL(0)} L${x(ts[seg[0]]).toFixed(1)},${yL(0)} Z`} fill={s.color} fillOpacity={0.22} />
                      <path d={pathOf(seg, s.values)} fill='none' stroke={s.color} strokeWidth={2} strokeLinejoin='round' strokeLinecap='round' />
                    </g>
                  )),
                )}
              </g>
            </svg>
          )}
          {ci >= 0 && (
            <div className={cn('pointer-events-none absolute inset-0 transition-opacity', cursor.fading ? 'opacity-0' : 'opacity-100')} style={{ transitionDuration: `${FADE_MS}ms` }} data-deye-cursor>
              <div ref={cursorRef} className='absolute inset-0' style={{ willChange: 'transform' }}>
                <div className='absolute top-0 bottom-0 w-px bg-foreground/70' style={{ left: cx }} />
                {series.map((s) => (
                  <span key={s.key} className='absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background' style={{ left: x(ts[ci]), top: yL(s.values[ci]), background: s.color, opacity: s.values[ci] > 0 ? 1 : 0.35 }} />
                ))}
                <div
                  className='absolute top-1 z-10 rounded-md border bg-card/95 px-2 py-1 text-xs whitespace-nowrap shadow-md'
                  style={{ left: cx, transform: `translateX(${cx > w * 0.6 ? 'calc(-100% - 8px)' : '8px'})` }}
                >
                  <div className='font-semibold tabular-nums'>{clock(ts[ci], live)}</div>
                  {lines.map((l) => (
                    <div key={l.text} className='tabular-nums' style={l.color ? { color: l.color } : undefined}>
                      {l.text}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {n < 2 && <div className='absolute inset-0 flex items-center justify-center text-xs text-muted-foreground'>Нет данных за период</div>}
        </div>
        <div className='w-2 shrink-0' />
      </div>
      {/* часы под графиком — по тем же меткам, что вертикальная сетка, едут вместе с ней */}
      <div className='flex gap-1.5' data-deye-axis>
        <div className='w-11 shrink-0' />
        <div className='relative h-3.5 min-w-0 flex-1 overflow-hidden text-[10px] leading-3.5 text-muted-foreground tabular-nums'>
          <div ref={axisRef} className='absolute inset-0' style={{ willChange: 'transform' }}>
            {w > 0 &&
              ticks.map((t) => (
                <span key={t} className='absolute top-0 -translate-x-1/2 whitespace-nowrap' style={{ left: x(t) }} data-x={x(t)} data-deye-tick>
                  {clock(t)}
                </span>
              ))}
          </div>
        </div>
        <div className='w-2 shrink-0' />
      </div>
    </div>
  )
}
