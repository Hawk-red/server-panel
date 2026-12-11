// Круглая ручка уровня (Громкость диалогов, Уровень сабвуфера): поворот пальцем или мышью по кругу с шагом 0,5 дБ,
// отправка на ресивер — одна команда по отпусканию. Касание по центру — окно с точным выбором (все значения списком),
// чтобы с −3 на +6 не жать двенадцать раз. Метка «обычное значение» на шкале и кнопка «вернуть».
// Задержка звука — компактный регулятор −/+ с тем же окном точного выбора.
import { useEffect, useRef, useState } from 'react'
import { Loader2, Minus, Plus, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatLevel, stepLevel } from './fine-tune'
import { buzz } from './use-hold'

const SWEEP = 270 // градусов шкалы: от −135° до +135° (0° — вверх)
const HOLD_MS = 1500 // после отпускания недолго показываем своё значение, пока ресивер не ответит

type Range = { min: number; max: number; step: number }
const snap = (v: number, r: Range) =>
  Math.min(r.max, Math.max(r.min, Math.round(v / r.step) * r.step))
const frac = (v: number, r: Range) => (v - r.min) / (r.max - r.min)
const angleOf = (v: number, r: Range) => -SWEEP / 2 + frac(v, r) * SWEEP
const polar = (deg: number, rad: number) => {
  const a = ((deg - 90) * Math.PI) / 180
  return [50 + rad * Math.cos(a), 50 + rad * Math.sin(a)]
}
const arc = (from: number, to: number, rad: number) => {
  const [x1, y1] = polar(from, rad)
  const [x2, y2] = polar(to, rad)
  const large = Math.abs(to - from) > 180 ? 1 : 0
  return `M ${x1} ${y1} A ${rad} ${rad} 0 ${large} ${to > from ? 1 : 0} ${x2} ${y2}`
}
export const valuesOf = (r: Range) => {
  const out: number[] = []
  for (let v = r.min; v <= r.max + 1e-9; v += r.step)
    out.push(Math.round(v * 10) / 10)
  return out
}

/** Окно точного выбора значения: все значения сеткой, обычное отмечено */
export function ValuePicker({
  title,
  value,
  range,
  unit,
  usual,
  onPick,
  onClose,
}: {
  title: string
  value: number | null
  range: Range
  unit: 'дБ' | 'мс'
  usual?: number
  onPick: (v: number) => void
  onClose: () => void
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className='max-h-[90dvh] overflow-y-auto sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Сейчас {formatLevel(value, unit)}
            {usual !== undefined && <> · обычно {formatLevel(usual, unit)}</>}.
            Выберите значение — оно уйдёт на ресивер одной командой.
          </DialogDescription>
        </DialogHeader>
        <div
          className='grid grid-cols-5 gap-1.5 sm:grid-cols-7'
          role='listbox'
          aria-label={title}
        >
          {valuesOf(range).map((v) => (
            <Button
              key={v}
              type='button'
              role='option'
              aria-selected={v === value}
              variant={v === value ? 'default' : 'outline'}
              className={cn(
                'h-11 px-0 text-sm tabular-nums',
                v === usual &&
                  v !== value &&
                  'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              )}
              onClick={() => {
                buzz()
                onPick(v)
                onClose()
              }}
            >
              {formatLevel(v, unit).replace(` ${unit}`, '')}
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function LevelKnob({
  title,
  hint,
  value,
  range,
  usual,
  disabled,
  sending,
  onCommit,
  label,
}: {
  title: string
  hint?: string
  value: number | null
  range: Range
  usual?: number
  disabled?: boolean
  sending?: boolean
  onCommit: (v: number) => void
  /** подпись владельца вместо title */
  label?: string
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const [picking, setPicking] = useState(false)
  const ref = useRef<SVGSVGElement>(null)
  const pid = useRef(-1)
  const moved = useRef(false)
  const startCenter = useRef(false)
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (hold.current && clearTimeout(hold.current)), [])
  const shown = drag ?? value
  const name = label ?? title

  const valueAt = (x: number, y: number): number | null => {
    const el = ref.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    const dx = x - (r.left + r.width / 2)
    const dy = y - (r.top + r.height / 2)
    let deg = (Math.atan2(dx, -dy) * 180) / Math.PI // 0° вверх, по часовой
    deg = Math.max(-SWEEP / 2, Math.min(SWEEP / 2, deg))
    return snap(
      range.min + ((deg + SWEEP / 2) / SWEEP) * (range.max - range.min),
      range
    )
  }
  const inCenter = (x: number, y: number) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return false
    return (
      Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) <
      r.width * 0.28
    )
  }
  const commit = (v: number) => {
    if (hold.current) clearTimeout(hold.current)
    setDrag(v)
    hold.current = setTimeout(() => setDrag(null), HOLD_MS)
    if (v !== value) onCommit(v)
  }

  const on = !disabled && value !== null
  const valDeg = shown === null ? -SWEEP / 2 : angleOf(shown, range)
  const zeroDeg = angleOf(Math.min(range.max, Math.max(range.min, 0)), range)
  const usualDeg = usual === undefined ? null : angleOf(usual, range)
  const [kx, ky] = polar(valDeg, 38)
  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-col items-center gap-1',
        !on && 'opacity-50'
      )}
      data-knob={title}
    >
      <div
        className='w-full min-w-0 truncate px-1 text-center text-sm font-semibold'
        title={hint}
      >
        {name}
      </div>
      <div className='relative aspect-square min-h-0 w-full max-w-full flex-1'>
        <svg
          ref={ref}
          viewBox='0 0 100 100'
          className={cn(
            'absolute inset-0 m-auto h-full max-h-full w-auto max-w-full touch-none select-none',
            on ? 'cursor-grab active:cursor-grabbing' : 'cursor-not-allowed'
          )}
          role='slider'
          tabIndex={on ? 0 : -1}
          aria-label={name}
          aria-valuemin={range.min}
          aria-valuemax={range.max}
          aria-valuenow={shown ?? undefined}
          aria-valuetext={formatLevel(shown, 'дБ')}
          onPointerDown={(e) => {
            if (!on) return
            e.preventDefault()
            e.currentTarget.setPointerCapture?.(e.pointerId)
            pid.current = e.pointerId
            moved.current = false
            startCenter.current = inCenter(e.clientX, e.clientY)
            if (!startCenter.current) {
              const v = valueAt(e.clientX, e.clientY)
              if (v !== null) setDrag(v)
              moved.current = true
            }
          }}
          onPointerMove={(e) => {
            if (pid.current !== e.pointerId) return
            if (
              startCenter.current &&
              inCenter(e.clientX, e.clientY) &&
              !moved.current
            )
              return
            const v = valueAt(e.clientX, e.clientY)
            if (v === null) return
            if (v !== drag) buzz()
            moved.current = true
            setDrag(v)
          }}
          onPointerUp={(e) => {
            if (pid.current !== e.pointerId) return
            pid.current = -1
            if (!moved.current && startCenter.current) {
              setPicking(true)
              return
            }
            const v = drag ?? valueAt(e.clientX, e.clientY)
            if (v !== null) commit(v)
          }}
          onPointerCancel={() => {
            pid.current = -1
            setDrag(null)
          }}
          onKeyDown={(e) => {
            if (!on || shown === null) return
            const dir =
              e.key === 'ArrowUp' || e.key === 'ArrowRight'
                ? 1
                : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
                  ? -1
                  : 0
            if (e.key === 'Enter') return setPicking(true)
            if (!dir) return
            e.preventDefault()
            commit(stepLevel(shown, dir as 1 | -1, range))
          }}
        >
          <path
            d={arc(-SWEEP / 2, SWEEP / 2, 42)}
            className='fill-none stroke-muted'
            strokeWidth='8'
            strokeLinecap='round'
          />
          {shown !== null && Math.abs(valDeg - zeroDeg) > 0.5 && (
            <path
              d={arc(Math.min(zeroDeg, valDeg), Math.max(zeroDeg, valDeg), 42)}
              className='fill-none stroke-info'
              strokeWidth='8'
              strokeLinecap='round'
            />
          )}
          {usualDeg !== null && (
            <line
              x1={polar(usualDeg, 33)[0]}
              y1={polar(usualDeg, 33)[1]}
              x2={polar(usualDeg, 49)[0]}
              y2={polar(usualDeg, 49)[1]}
              className='stroke-emerald-500'
              strokeWidth='2.5'
              strokeLinecap='round'
            />
          )}
          <circle
            cx='50'
            cy='50'
            r='27'
            className='fill-card stroke-border'
            strokeWidth='1'
          />
          {shown !== null && (
            <circle
              cx={kx}
              cy={ky}
              r='5'
              className='fill-background stroke-info'
              strokeWidth='2.5'
            />
          )}
          <text
            x='50'
            y='52'
            textAnchor='middle'
            dominantBaseline='middle'
            className='fill-foreground text-[13px] font-bold tabular-nums'
          >
            {shown === null ? '—' : formatLevel(shown, 'дБ').replace(' дБ', '')}
          </text>
          <text
            x='50'
            y='65'
            textAnchor='middle'
            className='fill-muted-foreground text-[6px]'
          >
            {sending ? 'отправляю…' : 'дБ · касание — точно'}
          </text>
        </svg>
      </div>
      {usual !== undefined && (
        <button
          type='button'
          className='flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/50 px-2 py-0.5 text-[11px] text-emerald-600 disabled:opacity-40 dark:text-emerald-400'
          disabled={!on || shown === usual}
          onClick={() => {
            buzz()
            commit(usual)
          }}
          title={`Вернуть обычное значение ${formatLevel(usual, 'дБ')}`}
        >
          <RotateCcw className='size-3' aria-hidden /> обычно{' '}
          {formatLevel(usual, 'дБ')}
        </button>
      )}
      {picking && (
        <ValuePicker
          title={name}
          value={value}
          range={range}
          unit='дБ'
          usual={usual}
          onPick={commit}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}

/** Задержка звука: −/+ по 10 мс, касание по числу — окно точного выбора */
export function DelayControl({
  value,
  max,
  disabled,
  sending,
  onCommit,
  label,
  note,
}: {
  value: number | null
  max: number
  disabled?: boolean
  sending?: boolean
  onCommit: (v: number) => void
  label?: string
  note?: string
}) {
  const [picking, setPicking] = useState(false)
  const range = { min: 0, max, step: 10 }
  const on = !disabled && value !== null
  return (
    <div
      className={cn(
        'flex h-full min-h-0 items-center gap-2',
        !on && 'opacity-50'
      )}
      data-level='delay'
    >
      <div className='min-w-0 flex-1 px-1'>
        <div className='truncate text-sm font-semibold'>
          {label ?? 'Задержка звука'}
        </div>
        {note && (
          <div className='truncate text-[11px] leading-tight text-muted-foreground'>
            {note}
          </div>
        )}
      </div>
      <Button
        variant='outline'
        size='icon'
        className='size-11 shrink-0 rounded-xl'
        aria-label='Задержка: меньше'
        disabled={!on || (value ?? 0) <= 0}
        onClick={() => (buzz(), onCommit(stepLevel(value ?? 0, -1, range)))}
      >
        <Minus />
      </Button>
      <button
        type='button'
        className='h-11 w-24 shrink-0 rounded-xl border text-center text-base font-semibold tabular-nums hover:bg-muted'
        disabled={!on}
        onClick={() => setPicking(true)}
        aria-label='Задержка: точное значение'
      >
        {sending ? (
          <Loader2 className='mx-auto size-4 animate-spin' />
        ) : (
          formatLevel(value, 'мс')
        )}
      </button>
      <Button
        variant='outline'
        size='icon'
        className='size-11 shrink-0 rounded-xl'
        aria-label='Задержка: больше'
        disabled={!on || (value ?? 0) >= max}
        onClick={() => (buzz(), onCommit(stepLevel(value ?? 0, 1, range)))}
      >
        <Plus />
      </Button>
      {picking && (
        <ValuePicker
          title='Задержка звука'
          value={value}
          range={range}
          unit='мс'
          onPick={onCommit}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}
