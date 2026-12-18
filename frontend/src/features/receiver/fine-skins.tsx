// Скины блока «Тонкая настройка» MARANTZ: «2» — «Микшер» (канальный фейдер с колпачком и шкалой дБ), «3» — «Рэк / DJ»
// (строка с LED-шкалой, крупными −/+ и табло). Скин «1» — прежние крутилки (level-knob.tsx), логика не менялась.
//
// Общие правила всех скинов:
//  • на ресивер уходит ОДНО значение на жест: фейдер/шкала — при отпускании пальца; −/+ — через COMMIT_MS после
//    последнего нажатия/удержания; одиночный тап по шкале — с паузой (вдруг это первый тап двойного «сброс к обычному»).
//    Ресивер держит только 2 telnet-подключения, поток команд недопустим;
//  • пока жест идёт — показывается черновик, после отправки он держится, пока ресивер не ответит тем же числом
//    (иначе колпачок прыгнул бы назад на старое значение до ответа);
//  • положение (колпачок, заливка, сегменты) меняется только transform/opacity — без анимации высоты (Safari-полосы).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { DEFAULT_FINE_SKIN, FINE_SKIN_TITLE, FINE_SKINS, fineTicks, fracOf, ledSegments, parseFineSkin, valueAtFrac, type FineRange, type FineSkin } from '@/lib/fine-skin'
import { cn } from '@/lib/utils'
import { COMMIT_MS, formatLevel, stepLevel } from './fine-tune'
import { ValuePicker } from './level-knob'
import { buzz } from './use-hold'

// ---------- выбор скина (общий для устройств: receiver.fineSkin) ----------
type SkinReply = { skin: string | null; skins: string[] }
const SKIN_KEY = ['receiver-fine-skin']
export function useFineSkin() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: SKIN_KEY, queryFn: async () => (await api.get<SkinReply>('/receiver/fine/skin')).data, staleTime: 300_000 })
  const put = useMutation({
    mutationFn: async (skin: FineSkin) => (await api.put<SkinReply>('/receiver/fine/skin', { skin })).data,
    onMutate: (skin) => void qc.setQueryData<SkinReply>(SKIN_KEY, (old) => ({ skins: [...FINE_SKINS], ...old, skin })),
    onSuccess: (d) => void qc.setQueryData(SKIN_KEY, d),
    onError: () => {
      toast.error('Не удалось сохранить вид тонкой настройки')
      void qc.invalidateQueries({ queryKey: SKIN_KEY })
    },
  })
  return { skin: q.data ? parseFineSkin(q.data.skin) : DEFAULT_FINE_SKIN, setSkin: put.mutate }
}

/** Маленький переключатель «1 2 3» в заголовке блока */
export function FineSkinSwitch({ skin, onSkin }: { skin: FineSkin; onSkin: (s: FineSkin) => void }) {
  return (
    <span className='ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-full border p-0.5 normal-case' role='group' aria-label='Вид тонкой настройки' data-fine-switch>
      {FINE_SKINS.map((s) => (
        <button
          key={s}
          type='button'
          data-fine-skin={s}
          aria-pressed={s === skin}
          title={`Вид ${s}: ${FINE_SKIN_TITLE[s]}`}
          aria-label={`Вид ${s}: ${FINE_SKIN_TITLE[s]}`}
          onClick={() => (buzz(), onSkin(s))}
          className={cn('h-6 min-w-7 rounded-full px-1.5 text-xs font-bold tabular-nums transition-colors', s === skin ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}
          style={{ touchAction: 'manipulation' }}
        >
          {s}
        </button>
      ))}
    </span>
  )
}

// ---------- черновик значения: жест → экран сразу, ресивер — одной командой ----------
const HOLD_FIRST_MS = 380 // удержание −/+: первый повтор
const HOLD_EVERY_MS = 110 // дальше — часто (диапазон дБ из 48 шагов проходится за ~5 с)
export const TAP_WAIT_MS = 280 // окно двойного тапа
const KEEP_DRAFT_MS = 4000 // если ресивер так и не ответил тем же числом — вернуться к его значению

export function useDraft(value: number | null, onCommit: (v: number) => void) {
  const [draft, setDraft] = useState<number | null>(null)
  const sent = useRef<{ v: number; at: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commitRef = useRef(onCommit)
  useEffect(() => {
    commitRef.current = onCommit
  })
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  // ответ ресивера совпал с отправленным (или ждём слишком долго) — черновик больше не нужен
  useEffect(() => {
    const s = sent.current
    if (!s || timer.current) return
    if (value === s.v || Date.now() - s.at > KEEP_DRAFT_MS) {
      sent.current = null
      setDraft(null)
    }
  }, [value, draft])
  useEffect(() => {
    if (draft === null || !sent.current) return
    const t = setTimeout(() => {
      sent.current = null
      setDraft(null)
    }, KEEP_DRAFT_MS)
    return () => clearTimeout(t)
  }, [draft])
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  /** Отправить черновик сейчас или через delay мс (новый жест отменяет отложенную отправку) */
  const commit = useCallback(
    (v: number, delay = 0) => {
      cancel()
      setDraft(v)
      const go = () => {
        timer.current = null
        sent.current = { v, at: Date.now() }
        if (v !== value) commitRef.current(v)
        else setDraft(null)
      }
      if (delay > 0) timer.current = setTimeout(go, delay)
      else go()
    },
    [value],
  )
  const move = useCallback((v: number) => {
    cancel()
    sent.current = null
    setDraft(v)
  }, [])
  return { shown: draft ?? value, draft, move, commit, cancel }
}

export type FineLevelProps = {
  title: string
  label?: string // своя подпись владельца (режим правки)
  value: number | null
  range: FineRange
  unit: 'дБ' | 'мс'
  usual?: number // «обычно» — двойной тап сбрасывает к нему
  disabled: boolean
  sending: boolean
  note?: string
  onCommit: (v: number) => void
}

/** Число без единиц для табло/крупной цифры: «+4,5», «−3», «120» */
export const bare = (v: number | null, unit: 'дБ' | 'мс') => formatLevel(v, unit).replace(` ${unit}`, '')

// ---------- жест по шкале: абсолютный (фейдер: точка касания = значение) или относительный (LED: свайп) ----------
type Axis = 'x' | 'y'
export function useTrackGesture(opts: {
  axis: Axis
  relative: boolean
  on: boolean
  range: FineRange
  shown: number | null
  usual?: number
  move: (v: number) => void
  commit: (v: number, delay?: number) => void
}) {
  const g = useRef<{ id: number; x: number; y: number; start: number; moved: boolean; last: number } | null>(null)
  const lastTap = useRef(0)
  const o = useRef(opts)
  useEffect(() => {
    o.current = opts
  })
  const fracAt = (el: HTMLElement, e: React.PointerEvent) => {
    const r = el.getBoundingClientRect()
    return o.current.axis === 'y' ? 1 - (e.clientY - r.top) / Math.max(1, r.height) : (e.clientX - r.left) / Math.max(1, r.width)
  }
  const valueAt = (el: HTMLElement, e: React.PointerEvent) => {
    const { range, relative, axis } = o.current
    const s = g.current
    if (!relative || !s) return valueAtFrac(fracAt(el, e), range)
    const r = el.getBoundingClientRect()
    const d = axis === 'x' ? (e.clientX - s.x) / Math.max(1, r.width) : (s.y - e.clientY) / Math.max(1, r.height)
    return valueAtFrac(fracOf(s.start, range) + d, range)
  }
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (!o.current.on || g.current) return
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      const start = o.current.shown ?? valueAtFrac(0.5, o.current.range)
      g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start, moved: false, last: start }
      if (!o.current.relative) {
        const v = valueAt(e.currentTarget, e)
        g.current.last = v
        o.current.move(v)
      } else o.current.move(start)
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const s = g.current
      if (!s || s.id !== e.pointerId) return
      if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return
      s.moved = true
      const v = valueAt(e.currentTarget, e)
      if (v !== s.last) {
        s.last = v
        o.current.move(v)
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const s = g.current
      if (!s || s.id !== e.pointerId) return
      g.current = null
      const now = Date.now()
      if (s.moved) {
        buzz()
        o.current.commit(s.last) // протяжка — одна команда при отпускании
        lastTap.current = 0
        return
      }
      // тап: второй подряд — сброс к «обычно», одиночный — значение точки касания с паузой
      if (o.current.usual !== undefined && now - lastTap.current < TAP_WAIT_MS * 1.4) {
        lastTap.current = 0
        buzz()
        o.current.commit(o.current.usual)
        return
      }
      lastTap.current = now
      if (o.current.relative) o.current.commit(s.start, TAP_WAIT_MS)
      else o.current.commit(s.last, TAP_WAIT_MS)
    },
    onPointerCancel: () => {
      const s = g.current
      g.current = null
      if (s) o.current.commit(s.moved ? s.last : s.start)
    },
  }
}

/** Клавиатура на шкале: стрелки — шаг, отправка через COMMIT_MS после последнего нажатия */
export function useKeys(on: boolean, shown: number | null, range: FineRange, commit: (v: number, delay?: number) => void) {
  return (e: React.KeyboardEvent) => {
    if (!on || shown === null) return
    const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    commit(stepLevel(shown, dir, range), COMMIT_MS)
  }
}

// ---------- «2» Микшер: канальный фейдер ----------
/** Вертикальный (dialog/sub) или горизонтальный (задержка — строка во всю ширину блока) фейдер.
 *  Палец ведёт колпачок по всей длине паза, тап по шкале — сразу туда, двойной тап — «обычно», тап по числу — точный ввод. */
export function FaderLevel(p: FineLevelProps & { orientation: 'v' | 'h' }) {
  const { shown, draft, move, commit } = useDraft(p.value, p.onCommit)
  const [picking, setPicking] = useState(false)
  const on = !p.disabled && p.value !== null
  const v = p.orientation === 'v'
  const gesture = useTrackGesture({ axis: v ? 'y' : 'x', relative: false, on, range: p.range, shown, usual: p.usual, move, commit })
  const keys = useKeys(on, shown, p.range, commit)
  const zero = fracOf(Math.min(p.range.max, Math.max(p.range.min, 0)), p.range)
  const at = shown === null ? zero : fracOf(shown, p.range)
  const lo = Math.min(zero, at)
  const hi = Math.max(zero, at)
  const live = draft !== null
  const title = p.label ?? p.title
  const value = (
    <button
      type='button'
      disabled={!on}
      onClick={() => setPicking(true)}
      aria-label={`${title}: точное значение`}
      data-fine-value
      className={cn('flex min-h-[44px] shrink-0 flex-col items-center justify-center rounded-xl px-1 leading-none tabular-nums hover:bg-muted', v ? 'w-full' : 'w-[4.5rem]')}
    >
      <span className={cn('font-black tracking-tight', v ? 'text-3xl' : 'text-2xl', live ? 'text-cyan-500' : 'text-foreground')}>{bare(shown, p.unit)}</span>
      <span className='mt-0.5 text-[10px] font-semibold text-muted-foreground'>{p.sending ? <Loader2 className='inline size-3 animate-spin' /> : p.unit}</span>
    </button>
  )
  // Паз со шкалой: деления-подписи вдоль паза, заливка от нуля, колпачок с индексной чертой
  const track = (
    <div
      role='slider'
      tabIndex={on ? 0 : -1}
      aria-label={title}
      aria-orientation={v ? 'vertical' : 'horizontal'}
      aria-valuemin={p.range.min}
      aria-valuemax={p.range.max}
      aria-valuenow={shown ?? undefined}
      aria-valuetext={formatLevel(shown, p.unit)}
      aria-disabled={!on}
      data-fader={title}
      data-value={shown ?? ''}
      className={cn('relative min-h-0 min-w-0 flex-1 cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-ring', v ? 'h-full' : 'h-[44px] w-full')}
      style={{ touchAction: 'none' }}
      onKeyDown={keys}
      {...gesture}
    >
      {/* шкала */}
      {/* горизонтально (задержка в узком блоке «Звук») подписи через одну — иначе «150» и «200» слипаются */}
      {fineTicks(p.range).filter((_, i, all) => v || all.length <= 3 || i % 2 === 0).map((t) => {
        const f = fracOf(t, p.range)
        return (
          <span
            key={t}
            aria-hidden
            className={cn('pointer-events-none absolute text-[9px] leading-none font-semibold text-muted-foreground tabular-nums', t === 0 && p.range.min < 0 && 'text-foreground')}
            style={v ? { left: 0, top: `${(1 - f) * 100}%`, transform: 'translateY(-50%)' } : { top: 0, left: `${f * 100}%`, transform: `translateX(${f > 0.95 ? '-100%' : f < 0.05 ? '0' : '-50%'})` }}
          >
            {t > 0 && p.range.min < 0 ? `+${t}` : t < 0 ? `−${-t}` : t}
          </span>
        )
      })}
      {/* риски */}
      <span aria-hidden className={cn('pointer-events-none absolute', v ? 'top-0 bottom-0 left-6 w-2.5' : 'right-0 left-0 top-3 h-2')}>
        {Array.from({ length: 13 }, (_, i) => (
          <span key={i} className={cn('absolute bg-muted-foreground/40', v ? 'left-0 h-px' : 'top-0 w-px', i % 3 === 0 ? (v ? 'w-2.5' : 'h-2') : v ? 'w-1.5' : 'h-1.5')} style={v ? { top: `${(i / 12) * 100}%` } : { left: `${(i / 12) * 100}%` }} />
        ))}
      </span>
      {/* паз */}
      <span aria-hidden className={cn('pointer-events-none absolute overflow-hidden rounded-full bg-black/35 shadow-inner ring-1 ring-white/10 dark:bg-black/60', v ? 'top-0 bottom-0 left-[2.6rem] w-2' : 'right-0 left-0 bottom-2 h-2')}>
        <span
          className='absolute inset-0 rounded-full bg-cyan-500/80'
          style={v ? { transformOrigin: '50% 0', transform: `translateY(${(1 - hi) * 100}%) scaleY(${hi - lo})` } : { transformOrigin: '0 50%', transform: `translateX(${lo * 100}%) scaleX(${hi - lo})` }}
        />
      </span>
      {/* колпачок: обёртка во всю длину паза двигается transform'ом, сам колпачок — у её края */}
      <span aria-hidden className={cn('pointer-events-none absolute', v ? 'top-0 bottom-0 left-[1.6rem] w-10' : 'right-0 left-0 bottom-0 h-6')} style={{ transform: v ? `translateY(${(1 - at) * 100}%)` : `translateX(${at * 100}%)` }}>
        <span
          data-fader-cap
          className={cn(
            'absolute flex items-center justify-center rounded-md border border-white/20 bg-gradient-to-b from-zinc-300 to-zinc-600 shadow-[0_3px_6px_rgba(0,0,0,.45)] dark:from-zinc-400 dark:to-zinc-700',
            v ? 'top-0 left-0 h-7 w-10 -translate-y-1/2' : 'bottom-0 left-0 h-6 w-7 -translate-x-1/2',
            live && 'ring-2 ring-cyan-400',
          )}
        >
          <span className={cn('rounded-full bg-white', v ? 'h-0.5 w-8' : 'h-5 w-0.5')} />
        </span>
      </span>
    </div>
  )
  return (
    <div className={cn('flex h-full min-h-0 min-w-0', v ? 'flex-row justify-center gap-3' : 'flex-row items-center gap-2', !on && 'opacity-50')} data-level={p.unit === 'мс' ? 'delay' : p.title} data-skin='fader'>
      {v ? (
        <>
          <div className='flex h-full w-[4.25rem] min-w-0 shrink-0 py-3'>{track}</div>
          <div className='flex w-32 max-w-[60%] min-w-0 flex-col items-center justify-center gap-1 text-center'>
            <div className='line-clamp-2 text-xs leading-tight font-semibold'>{title}</div>
            {value}
            {p.usual !== undefined && (
              <div className='text-[10px] leading-tight text-muted-foreground'>
                обычно {formatLevel(p.usual, p.unit)}
                <br />
                двойной тап — сброс
              </div>
            )}
            {p.note && <div className='text-[10px] leading-tight text-muted-foreground'>{p.note}</div>}
          </div>
        </>
      ) : (
        <>
          <div className='w-28 min-w-0 shrink-0 px-1'>
            <div className='line-clamp-2 text-sm leading-tight font-semibold'>{title}</div>
            {p.note && <div className='line-clamp-2 text-[10px] leading-tight text-muted-foreground'>{p.note}</div>}
          </div>
          <div className='flex min-w-0 flex-1 px-3'>{track}</div>
          {value}
        </>
      )}
      {picking && <ValuePicker title={title} value={shown} range={p.range} unit={p.unit} usual={p.usual} onPick={(x) => commit(x)} onClose={() => setPicking(false)} />}
    </div>
  )
}

// ---------- «3» Рэк / DJ: LED-строка ----------
const LED_COLOR = { low: 'bg-emerald-400', mid: 'bg-amber-400', hot: 'bg-rose-500' } as const

/** Кнопка −/+ с автоповтором при удержании: каждый шаг — только на экране, отправка — после отпускания */
function HoldStep({ dir, disabled, label, onStep, onDone }: { dir: 1 | -1; disabled: boolean; label: string; onStep: () => void; onDone: () => void }) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const held = useRef(false)
  const step = useRef(onStep)
  useEffect(() => {
    step.current = onStep
  })
  const stop = () => {
    if (t.current) clearTimeout(t.current)
    t.current = null
    if (held.current) {
      held.current = false
      onDone()
    }
  }
  useEffect(() => () => void (t.current && clearTimeout(t.current)), [])
  const loop = (ms: number) => {
    t.current = setTimeout(() => {
      step.current()
      loop(HOLD_EVERY_MS)
    }, ms)
  }
  const Icon = dir > 0 ? Plus : Minus
  return (
    <button
      type='button'
      aria-label={label}
      disabled={disabled}
      data-fine-step={dir > 0 ? '+' : '-'}
      onPointerDown={(e) => {
        if (disabled) return
        e.preventDefault()
        buzz()
        held.current = true
        step.current()
        loop(HOLD_FIRST_MS)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          step.current()
          onDone()
        }
      }}
      className='flex size-[44px] shrink-0 items-center justify-center rounded-xl border bg-gradient-to-b from-zinc-100 to-zinc-300 text-zinc-900 shadow-sm select-none active:translate-y-px active:from-zinc-200 disabled:opacity-40 dark:from-zinc-700 dark:to-zinc-900 dark:text-zinc-100'
      style={{ touchAction: 'none' }}
    >
      <Icon className='size-5' strokeWidth={3} />
    </button>
  )
}

export function RackLevel(p: FineLevelProps) {
  const { shown, draft, move, commit } = useDraft(p.value, p.onCommit)
  const [picking, setPicking] = useState(false)
  const on = !p.disabled && p.value !== null
  const gesture = useTrackGesture({ axis: 'x', relative: true, on, range: p.range, shown, usual: p.usual, move, commit })
  const keys = useKeys(on, shown, p.range, commit)
  const live = draft !== null
  const n = p.unit === 'мс' ? Math.round((p.range.max - p.range.min) / p.range.step) : 24
  const segs = ledSegments(shown, p.range, n)
  const zeroAt = p.range.min < 0 ? fracOf(0, p.range) : null
  const title = p.label ?? p.title
  const latest = useRef(shown) // последнее значение для автоповтора −/+ (между перерисовками)
  useEffect(() => {
    latest.current = shown
  }, [shown])
  const stepBy = (dir: 1 | -1) => {
    const base = latest.current ?? 0
    const nx = stepLevel(base, dir, p.range)
    latest.current = nx
    move(nx)
  }
  return (
    <div className={cn('flex h-full min-h-0 min-w-0 items-center gap-1.5', !on && 'opacity-50')} data-level={p.unit === 'мс' ? 'delay' : p.title} data-skin='rack'>
      <div className='w-[5.5rem] min-w-0 shrink-0 pl-1'>
        <div className='truncate text-[13px] leading-tight font-semibold'>{title}</div>
        <div className='truncate text-[10px] leading-tight text-muted-foreground'>{p.note ?? (p.usual !== undefined ? `обычно ${bare(p.usual, p.unit)}` : '')}</div>
      </div>
      <HoldStep dir={-1} label={`${title}: меньше`} disabled={!on || (shown ?? 0) <= p.range.min} onStep={() => stepBy(-1)} onDone={() => latest.current !== null && commit(latest.current, COMMIT_MS)} />
      <div
        role='slider'
        tabIndex={on ? 0 : -1}
        aria-label={title}
        aria-valuemin={p.range.min}
        aria-valuemax={p.range.max}
        aria-valuenow={shown ?? undefined}
        aria-valuetext={formatLevel(shown, p.unit)}
        aria-disabled={!on}
        data-meter={title}
        data-value={shown ?? ''}
        className='relative flex h-[44px] min-w-0 flex-1 cursor-ew-resize items-center gap-[2px] rounded-lg bg-zinc-950 px-1.5 shadow-inner ring-1 ring-white/10 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring'
        style={{ touchAction: 'none' }}
        onKeyDown={keys}
        {...gesture}
      >
        {segs.map((s, i) => (
          <span key={i} aria-hidden className='relative h-5 min-w-0 flex-1 rounded-[2px] bg-zinc-800'>
            <span className={cn('absolute inset-0 rounded-[2px] transition-opacity duration-100', LED_COLOR[s.zone], s.lit ? 'opacity-100 shadow-[0_0_6px_currentColor]' : 'opacity-0')} />
          </span>
        ))}
        {zeroAt !== null && <span aria-hidden className='pointer-events-none absolute top-1 bottom-1 w-px bg-white/70' style={{ left: `calc(0.375rem + (100% - 0.75rem) * ${zeroAt})` }} />}
      </div>
      <HoldStep dir={1} label={`${title}: больше`} disabled={!on || (shown ?? 0) >= p.range.max} onStep={() => stepBy(1)} onDone={() => latest.current !== null && commit(latest.current, COMMIT_MS)} />
      <button
        type='button'
        disabled={!on}
        onClick={() => setPicking(true)}
        aria-label={`${title}: точное значение`}
        data-fine-value
        className={cn(
          'flex h-[44px] w-[4.75rem] shrink-0 items-center justify-end rounded-lg bg-zinc-950 px-2 font-mono text-xl font-bold tabular-nums shadow-inner ring-1 ring-white/10',
          live ? 'text-cyan-300' : 'text-amber-300',
        )}
        style={{ textShadow: '0 0 8px currentColor' }}
      >
        {p.sending ? <Loader2 className='size-4 animate-spin' /> : bare(shown, p.unit)}
        <span className='ml-0.5 self-end pb-2 text-[9px] text-zinc-400'>{p.unit}</span>
      </button>
      {picking && <ValuePicker title={title} value={shown} range={p.range} unit={p.unit} usual={p.usual} onPick={(x) => commit(x)} onClose={() => setPicking(false)} />}
    </div>
  )
}
