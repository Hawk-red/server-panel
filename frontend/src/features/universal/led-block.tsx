// Блок «LED» вкладки UNIVERSAL. Вторая правка 2026-12-14 (по скриншотам владельца в режиме «Изменить раскладку»):
// кнопки LED снова элементы движка раскладки (как плитки TV/MARANTZ) — в режиме правки их держат и перетаскивают внутри
// блока и в другие блоки, прячут в «Скрытые», меняют размер, подпись и цвет. Здесь — сами элементы:
//   AbyLight, Dark Screen Light (выключатели), Dream, чувствительность Low/Mid/High, образцы палитры и «Свой»,
//   «Насыщ.» и «Сегм.» (маленькие регуляторы: касание слева «−», справа «+», ведение вбок — плавно),
//   «Яркость» — вертикальный фейдер, по умолчанию столбец во всю высоту блока (размер «во всю высоту», h = 0),
//   «Кольцо» — круг оттенков (только в виде «Кольцо», элемент 3×3).
// Вид блока (led.skin, значками в заголовке) меняет состав и подачу элементов: «Пульт» — все квадраты; «Кольцо» — круг
// вместо цветных образцов (остаются белый и «Свой»); «Сцены» — образцы с названиями. Раскладка — в led-pad.tsx.
// Отправка на ленту — по отпусканию (commit-on-release): во время ведения меняется только картинка, запрос — один.
// Свой цвет из системного пикера — по событию change (выбор закрыт), а не на каждое движение внутри пикера.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AudioWaveform, Check, CircleDot, LayoutGrid, Lightbulb, Pipette, SlidersHorizontal, Sparkles, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { hueHex, hueOf, LED_SKIN_TITLE, LED_SKINS, parseLedSkin, ringHit, ringHue, ringPoint, scrubValue, stepValue, verticalValue, type LedSkin } from '@/lib/led-skin'
import type { LedCommand, LedView } from '@/lib/led'
import type { SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import { StatusText } from '@/components/status-text'
import { SCENE_BG, SCENE_ICON } from '@/features/smarthome/scene-style'
import { buzz } from '@/features/receiver/use-hold'
import { LED_COLOR_PRESETS, RAINBOW_GRADIENT, readableOn, useLed, useLedColorOrder, useLedView } from './led-card'

// ---------- вид блока (led.skin) ----------
type SkinReply = { skin: string | null; skins: string[] }
const SKIN_KEY = ['led-skin']
export function useLedSkin() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: SKIN_KEY, queryFn: async () => (await api.get<SkinReply>('/led/remote/skin')).data, staleTime: 300_000 })
  const put = useMutation({
    mutationFn: async (skin: LedSkin) => (await api.put<SkinReply>('/led/remote/skin', { skin })).data,
    onMutate: (skin) => void qc.setQueryData<SkinReply>(SKIN_KEY, (old) => ({ skins: [...LED_SKINS], ...old, skin })),
    onSuccess: (d) => void qc.setQueryData(SKIN_KEY, d),
    onError: () => {
      toast.error('Не удалось сохранить вид блока LED')
      void qc.invalidateQueries({ queryKey: SKIN_KEY })
    },
  })
  return { skin: parseLedSkin(q.data?.skin), setSkin: put.mutate }
}

const SKIN_ICON: Record<LedSkin, LucideIcon> = { a: SlidersHorizontal, b: CircleDot, c: LayoutGrid }
const SKIN_LETTER: Record<LedSkin, string> = { a: 'А', b: 'Б', c: 'В' }

/** Переключатель вида в заголовке блока: значки (не цифры), касание 44 px */
export function LedSkinSwitch({ skin, onSkin }: { skin: LedSkin; onSkin: (s: LedSkin) => void }) {
  return (
    <span
      className='ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-full border p-0.5'
      role='group'
      aria-label='Вид блока LED'
      data-led-switch
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {LED_SKINS.map((s) => {
        const Icon = SKIN_ICON[s]
        return (
          <button
            key={s}
            type='button'
            data-led-skin={s}
            aria-pressed={s === skin}
            aria-label={`Вид ${SKIN_LETTER[s]}: ${LED_SKIN_TITLE[s]}`}
            title={`Вид ${SKIN_LETTER[s]}: ${LED_SKIN_TITLE[s]}`}
            onClick={() => s !== skin && onSkin(s)}
            className={cn('flex h-11 w-12 items-center justify-center rounded-full transition-colors', s === skin ? 'bg-info text-white' : 'text-muted-foreground hover:bg-muted')}
            style={{ touchAction: 'manipulation' }}
          >
            <Icon className='size-5' aria-hidden />
          </button>
        )
      })}
    </span>
  )
}

// ---------- общее: данные блока ----------
type Led = ReturnType<typeof useLed>
export type LedCtx = {
  data: LedView | undefined
  off: boolean
  busy: Led['busy']
  send: (cmd: LedCommand, label: string) => void
  views: ReturnType<typeof useLedView>['viewOf']
  order: string[]
}
type Ctx = LedCtx
/** Данные блока — один раз на вкладку (запрос ленты общий, «в полёте» — общий набор команд) */
export function useLedCtx(): LedCtx {
  const { data, busy, send } = useLed()
  const { viewOf } = useLedView()
  const { order } = useLedColorOrder()
  return { data, off: !data?.available, busy, send: (cmd, label) => void send(cmd, label), views: viewOf, order }
}
/** Подпись и цвет элемента из правки раскладки (pad.look) — поверх вида ленты (led.view) */
type Look = { label?: string; color?: SceneColor }

/** Размер элемента (ResizeObserver): по нему считаются квадраты, кольцо и фейдер */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [s, setS] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const m = () => setS((p) => (p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }))
    m()
    const ro = new ResizeObserver(m)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, ...s }
}

// общий вид квадратной кнопки; подпись — от стороны квадрата, но не мельче 11 px
const SQ = 'relative flex size-full min-h-[44px] min-w-[44px] flex-col justify-between overflow-hidden rounded-2xl p-[clamp(4px,calc(var(--s)*0.08),10px)] text-left shadow-sm transition-transform select-none active:scale-95 disabled:opacity-50'
const SQ_TEXT = 'text-[length:clamp(11px,calc(var(--s)*0.15),16px)] leading-tight font-semibold'
const SQ_ICON = 'flex size-[clamp(22px,calc(var(--s)*0.34),36px)] shrink-0 items-center justify-center rounded-full [&>svg]:size-[60%]'

/** Выключатель (AbyLight, Dark Screen Light): квадрат, включён — залит цветом плитки; бейдж ON/OFF в углу как у плиток */
function Power({ c, which, look }: { c: Ctx; which: 'light' | 'dark'; look: Look }) {
  const base = c.views(which === 'light' ? 'led-light' : 'led-dark-scene')
  const v = { ...base, label: look.label ?? base.label, color: look.color ?? base.color }
  const on = (which === 'light' ? c.data?.light.state : c.data?.darkScene.state) === 'on'
  const action = which === 'light' ? 'light' : 'dark_scene'
  const Icon = SCENE_ICON[v.icon] ?? Lightbulb
  return (
    <button
      type='button'
      data-led-power={which}
      aria-pressed={c.off ? undefined : on}
      aria-label={v.label}
      title={`${v.label} — ${on ? 'включено' : 'выключено'}`}
      disabled={c.off || c.busy.has(action)}
      onClick={() => {
        buzz()
        c.send({ action, value: on ? 'off' : 'on' } as LedCommand, v.label)
      }}
      className={cn(SQ, on && !c.off ? cn(SCENE_BG[v.color as SceneColor], 'text-white') : 'bg-muted text-foreground')}
      style={{ touchAction: 'manipulation' }}
    >
      <span className='flex items-start justify-between gap-1'>
        <span className={cn(SQ_ICON, on ? 'bg-white/20' : 'bg-foreground/10')}>
          <Icon aria-hidden />
        </span>
        {!c.off && <StatusText on={on} className='text-[length:clamp(9px,calc(var(--s)*0.11),13px)]' />}
      </span>
      <span className={cn(SQ_TEXT, 'line-clamp-2 break-words')}>{v.label}</span>
    </button>
  )
}

/** Режим «Light and Shadow Dream» — разовая активация (не выключатель, без ON/OFF) */
function Dream({ c, look }: { c: Ctx; look: Look }) {
  const base = c.views('led-activate')
  const v = { ...base, color: look.color ?? base.color }
  const Icon = SCENE_ICON[v.icon] ?? Sparkles
  return (
    <button
      type='button'
      data-led-dream
      title='Light and Shadow Dream'
      aria-label='Light and Shadow Dream'
      disabled={c.off || c.busy.has('activate')}
      onClick={() => {
        buzz()
        c.send({ action: 'activate' }, 'Light and Shadow Dream')
      }}
      className={cn(SQ, 'text-white', SCENE_BG[v.color as SceneColor])}
      style={{ touchAction: 'manipulation' }}
    >
      <span className={cn(SQ_ICON, 'bg-white/20')}>
        <Icon aria-hidden />
      </span>
      <span className={SQ_TEXT}>{look.label ?? 'Dream'}</span>
    </button>
  )
}

/** Чувствительность к музыке: три квадрата Low / Mid / High (отправляются те же значения, что и раньше) */
const SENS_LEVELS = ['Low', 'Mid', 'High'] as const
function Sens({ c, level, look }: { c: Ctx; level: 0 | 1 | 2; look: Look }) {
  const opt = c.data?.sensitivity.options?.[level]
  const on = opt !== undefined && opt === c.data?.sensitivity.current
  const name = SENS_LEVELS[level]
  return (
    <button
      type='button'
      role='radio'
      aria-checked={on}
      data-led-sens={name.toLowerCase()}
      aria-label={`Чувствительность ${name}${opt ? ` (${opt})` : ''}`}
      title={`Чувствительность к музыке: ${name}`}
      disabled={c.off || !opt || c.busy.has('sensitivity')}
      onClick={() => {
        if (!opt) return
        buzz()
        c.send({ action: 'sensitivity', value: opt }, 'Чувствительность')
      }}
      className={cn(SQ, on ? cn(look.color ? SCENE_BG[look.color] : 'bg-emerald-500', 'text-white') : 'bg-muted text-foreground')}
      style={{ touchAction: 'manipulation' }}
    >
      <AudioWaveform className={cn('size-[clamp(14px,calc(var(--s)*0.2),22px)]', on ? 'text-white' : 'text-info')} aria-hidden />
      <span className='text-[length:clamp(13px,calc(var(--s)*0.2),22px)] leading-none font-extrabold'>{look.label ?? name}</span>
    </button>
  )
}
/** Свой цвет: системный пикер, отправка по событию change (пикер закрыт/цвет выбран), а не на каждое движение */
function ColorPick({ c, label }: { c: Ctx; label?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  const send = useRef(c.send)
  useEffect(() => {
    send.current = c.send
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const on = () => send.current({ action: 'color', value: el.value }, 'Цвет ленты')
    el.addEventListener('change', on)
    return () => el.removeEventListener('change', on)
  }, [])
  const current = c.data?.color.hex?.toLowerCase() ?? null
  const custom = current !== null && !LED_COLOR_PRESETS.some((p) => p.hex === current)
  const fg = custom ? readableOn(current) : '#fff'
  return (
    <label className={cn('relative block size-full cursor-pointer', c.off && 'pointer-events-none opacity-50')} title='Свой цвет' data-led-pick>
      <input ref={ref} type='color' defaultValue={current ?? '#ffffff'} key={current ?? ''} disabled={c.off} aria-label='Свой цвет ленты' className='absolute inset-0 size-full cursor-pointer opacity-0' />
      <span aria-hidden style={custom ? { backgroundColor: current, color: fg } : { background: RAINBOW_GRADIENT, color: fg }} className={cn(SQ, 'border-2', custom ? 'border-ring ring-2 ring-ring' : 'border-transparent')}>
        <Pipette className='size-[clamp(16px,calc(var(--s)*0.26),28px)]' />
        {label && <span className='text-[length:clamp(11px,calc(var(--s)*0.125),15px)] leading-tight font-bold'>Свой</span>}
      </span>
    </label>
  )
}

/** Образец цвета — квадрат; label — с названием (вид «Сцены»); выбранный — с галочкой */
function Swatch({ c, hex, label, current, named }: { c: Ctx; hex: string; label: string; current: string | null; named?: boolean }) {
  const on = current === hex
  return (
    <button
      type='button'
      aria-label={label}
      aria-pressed={on}
      title={label}
      data-led-color={hex}
      disabled={c.off || c.busy.has('color')}
      onClick={() => {
        buzz()
        c.send({ action: 'color', value: hex }, 'Цвет ленты')
      }}
      style={{ background: named ? `linear-gradient(145deg, ${hex}, color-mix(in oklab, ${hex} 55%, #000))` : hex, color: readableOn(hex), touchAction: 'manipulation' }}
      className={cn(SQ, 'border-2', on ? 'border-ring ring-2 ring-ring' : 'border-border/50')}
    >
      <span className='flex justify-end'>{on && <Check className='size-[clamp(14px,calc(var(--s)*0.22),24px)]' aria-hidden />}</span>
      {named && <span lang='ru' className='text-[length:clamp(10px,calc(var(--s)*0.115),15px)] leading-tight font-bold hyphens-auto'>{label}</span>}
    </button>
  )
}
const SLIDERS = [
  { k: 'brightness', label: 'Яркость', short: 'Яркость', unit: '%', accent: 'bg-amber-500', min: 0, max: 100, step: 5 },
  { k: 'saturation', label: 'Насыщенность', short: 'Насыщ.', unit: '%', accent: 'bg-cyan-500', min: 0, max: 100, step: 5 },
  { k: 'segments', label: 'Сегменты', short: 'Сегм.', unit: '', accent: 'bg-emerald-500', min: 1, max: 14, step: 1 },
] as const
type SliderKey = (typeof SLIDERS)[number]['k']
const sliderOf = (c: Ctx, k: SliderKey) => {
  const d = SLIDERS.find((s) => s.k === k)!
  const v = c.data?.[k]
  return { ...d, value: v?.value ?? null, min: v?.min ?? d.min, max: v?.max ?? d.max }
}

/** Яркость — главный регулятор: вертикальный фейдер на всю высоту блока, крупное значение; отправка по отпусканию */
function Fader({ c, label }: { c: Ctx; label?: string }) {
  const s = sliderOf(c, 'brightness')
  const [drag, setDrag] = useState<number | null>(null)
  const [hold, setHold] = useState<number | null>(null)
  const pid = useRef(-1)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (hold === null) return
    const t = setTimeout(() => setHold(null), 1500)
    return () => clearTimeout(t)
  }, [hold])
  const busy = c.off || c.busy.has('brightness')
  const shown = Math.min(s.max, Math.max(s.min, drag ?? hold ?? s.value ?? s.min))
  const frac = s.max > s.min ? (shown - s.min) / (s.max - s.min) : 0
  const at = (y: number) => {
    const r = ref.current!.getBoundingClientRect()
    return verticalValue(y, r.top, r.height, s.min, s.max)
  }
  const commit = (v: number) => {
    setHold(v)
    c.send({ action: 'brightness', value: v }, s.label)
  }
  return (
    <div
      ref={ref}
      role='slider'
      tabIndex={busy ? -1 : 0}
      aria-label={s.label}
      aria-orientation='vertical'
      aria-valuemin={s.min}
      aria-valuemax={s.max}
      aria-valuenow={shown}
      aria-disabled={busy}
      data-led-vslider='brightness'
      data-led-fader
      className={cn('relative size-full touch-none overflow-hidden rounded-3xl bg-muted select-none', busy ? 'opacity-50' : 'cursor-pointer')}
      onPointerDown={(e) => {
        if (busy) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        pid.current = e.pointerId
        setDrag(at(e.clientY))
      }}
      onPointerMove={(e) => pid.current === e.pointerId && setDrag(at(e.clientY))}
      onPointerUp={(e) => {
        if (pid.current !== e.pointerId) return
        pid.current = -1
        const v = at(e.clientY)
        setDrag(null)
        commit(v)
      }}
      onPointerCancel={() => {
        pid.current = -1
        setDrag(null)
      }}
      onKeyDown={(e) => {
        const by: Record<string, number> = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5 }
        if (busy || !(e.key in by)) return
        e.preventDefault()
        commit(Math.max(s.min, Math.min(s.max, shown + by[e.key])))
      }}
    >
      <div className='pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-amber-600 to-amber-400' style={{ height: `${frac * 100}%` }} />
      <span className='pointer-events-none absolute inset-x-0 top-2 text-center text-[length:clamp(16px,calc(var(--s)*0.3),28px)] leading-none font-extrabold tabular-nums'>
        {shown}
        <span className='text-[0.6em]'>%</span>
      </span>
      <span className='pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs font-bold text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]'>{label ?? 'Яркость'}</span>
    </div>
  )
}

/** Насыщенность / сегменты — редко: маленький квадрат. Касание левой половины — «−», правой — «+» (запрос один — через
 *  0,7 с после последнего касания), ведение пальцем вбок — плавно, запрос по отпусканию */
function MiniKnob({ c, k }: { c: Ctx; k: Exclude<SliderKey, 'brightness'> }) {
  const s = sliderOf(c, k)
  const [local, setLocal] = useState<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const send = useRef(c.send)
  useEffect(() => {
    send.current = c.send
  })
  useEffect(() => () => clearTimeout(timer.current), [])
  const g = useRef<{ id: number; x0: number; v0: number; scrub: boolean; left: number; w: number } | null>(null)
  const busy = c.off || c.busy.has(k)
  const cur = Math.min(s.max, Math.max(s.min, local ?? s.value ?? s.min))
  const frac = s.max > s.min ? (cur - s.min) / (s.max - s.min) : 0
  const commit = (v: number, delay: number) => {
    clearTimeout(timer.current)
    setLocal(v)
    timer.current = setTimeout(() => {
      send.current({ action: k, value: v } as LedCommand, s.label)
      timer.current = setTimeout(() => setLocal(null), 1500)
    }, delay)
  }
  return (
    <div
      role='slider'
      tabIndex={busy ? -1 : 0}
      aria-label={`${s.label}: касание слева — меньше, справа — больше, ведение вбок — плавно`}
      aria-valuemin={s.min}
      aria-valuemax={s.max}
      aria-valuenow={cur}
      aria-disabled={busy}
      data-led-mini={k}
      title={s.label}
      className={cn(SQ, 'touch-none bg-muted text-foreground', busy ? 'opacity-50' : 'cursor-pointer')}
      onPointerDown={(e) => {
        if (busy) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        const r = e.currentTarget.getBoundingClientRect()
        clearTimeout(timer.current)
        g.current = { id: e.pointerId, x0: e.clientX, v0: cur, scrub: false, left: r.left, w: r.width }
      }}
      onPointerMove={(e) => {
        const p = g.current
        if (!p || p.id !== e.pointerId) return
        if (Math.abs(e.clientX - p.x0) > 6) p.scrub = true
        if (p.scrub) setLocal(scrubValue(p.v0, e.clientX - p.x0, p.w, s.min, s.max))
      }}
      onPointerUp={(e) => {
        const p = g.current
        if (!p || p.id !== e.pointerId) return
        g.current = null
        buzz()
        if (p.scrub) commit(scrubValue(p.v0, e.clientX - p.x0, p.w, s.min, s.max), 0)
        else commit(stepValue(p.v0, e.clientX < p.left + p.w / 2 ? -1 : 1, s.step, s.min, s.max), 700)
      }}
      onPointerCancel={() => {
        g.current = null
        setLocal(null)
      }}
      onKeyDown={(e) => {
        const by: Record<string, -1 | 1> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }
        if (busy || !(e.key in by)) return
        e.preventDefault()
        commit(stepValue(cur, by[e.key], s.step, s.min, s.max), 700)
      }}
    >
      <span className='text-[length:clamp(10px,calc(var(--s)*0.13),14px)] leading-none font-semibold text-muted-foreground'>{s.short}</span>
      <span className='text-center text-[length:clamp(14px,calc(var(--s)*0.24),26px)] leading-none font-extrabold tabular-nums'>
        {cur}
        {s.unit}
      </span>
      <span className='flex items-center justify-between text-[length:clamp(14px,calc(var(--s)*0.2),22px)] leading-none font-bold text-muted-foreground'>
        <span aria-hidden>−</span>
        <span className='mx-1 h-1 flex-1 overflow-hidden rounded-full bg-foreground/10'>
          <span className={cn('block h-full', s.accent)} style={{ width: `${frac * 100}%` }} />
        </span>
        <span aria-hidden>+</span>
      </span>
    </div>
  )
}
/** Круг оттенков: ведёшь пальцем по кольцу — оттенок, отправка по отпусканию; в центре — текущий цвет */
function HueRing({ c, side }: { c: Ctx; side: number }) {
  const hex = c.data?.color.hex?.toLowerCase() ?? '#ffffff'
  const [hue, setHue] = useState<number | null>(null)
  const g = useRef<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const R = side / 2
  const INNER = 0.62
  const shownHue = hue ?? hueOf(hex)
  const centerColor = hue !== null ? hueHex(hue) : hex
  const mark = ringPoint(shownHue, (R * (1 + INNER)) / 2)
  const rel = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2) }
  }
  const disabled = c.off
  return (
    <div
      ref={ref}
      className={cn('relative shrink-0 touch-none rounded-full select-none', disabled && 'opacity-50')}
      style={{ width: side, height: side }}
      data-led-ring
      role='group'
      aria-label={`Цвет: оттенок ${shownHue}° (ведите пальцем по кольцу)`}
      onPointerDown={(e) => {
        if (disabled) return
        const { dx, dy } = rel(e)
        const hit = ringHit(dx, dy, R, INNER)
        if (hit.zone !== 'ring') return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        g.current = e.pointerId
        setHue(hit.hue)
      }}
      onPointerMove={(e) => {
        if (g.current !== e.pointerId) return
        const { dx, dy } = rel(e)
        setHue(ringHue(dx, dy))
      }}
      onPointerUp={(e) => {
        if (g.current !== e.pointerId) return
        g.current = null
        const { dx, dy } = rel(e)
        const h = ringHue(dx, dy)
        c.send({ action: 'color', value: hueHex(h) }, 'Цвет ленты')
        setTimeout(() => setHue(null), 1500)
      }}
      onPointerCancel={() => {
        g.current = null
        setHue(null)
      }}
    >
      {/* кольцо оттенков: conic-gradient с вырезом по центру */}
      <div
        aria-hidden
        className='absolute inset-0 rounded-full'
        style={{
          background: 'conic-gradient(from 0deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
          WebkitMask: `radial-gradient(circle, transparent ${INNER * 100 - 1}%, #000 ${INNER * 100}%)`,
          mask: `radial-gradient(circle, transparent ${INNER * 100 - 1}%, #000 ${INNER * 100}%)`,
        }}
      />
      <span
        aria-hidden
        className='pointer-events-none absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white shadow-md'
        style={{ left: R + mark.x, top: R + mark.y, backgroundColor: hueHex(shownHue) }}
        data-led-ring-mark={shownHue}
      />
      <div
        className='pointer-events-none absolute flex flex-col items-center justify-center rounded-full border-4 border-background shadow-inner'
        style={{ inset: (side * (1 - INNER)) / 2 + 6, backgroundColor: centerColor, color: readableOn(centerColor) }}
        data-led-ring-center
      >
        <span className='font-extrabold uppercase tabular-nums' style={{ fontSize: Math.max(14, side * 0.07) }}>
          {centerColor}
        </span>
        <span className='mt-1 text-xs font-semibold opacity-80'>ведите по кольцу</span>
      </div>
    </div>
  )
}


/** Кольцо как элемент движка: сторона — по меньшей стороне своей ячейки */
function RingItem({ c }: { c: Ctx }) {
  const { ref, w, h } = useSize<HTMLDivElement>()
  const side = Math.floor(Math.min(w, h))
  return (
    <div ref={ref} className='flex size-full items-center justify-center'>
      {side > 0 && <HueRing c={c} side={side} />}
    </div>
  )
}

/** Элемент блока LED по id (led-pad.tsx): квадрат стороной cell (подписи — от неё, переменная --s) */
export function LedItem({ c, id, look, cell, named }: { c: Ctx; id: string; look: Look; cell?: number; named: boolean }) {
  const node = (() => {
    if (id === 'led.light') return <Power c={c} which='light' look={look} />
    if (id === 'led.dark') return <Power c={c} which='dark' look={look} />
    if (id === 'led.dream') return <Dream c={c} look={look} />
    if (id === 'led.low') return <Sens c={c} level={0} look={look} />
    if (id === 'led.mid') return <Sens c={c} level={1} look={look} />
    if (id === 'led.high') return <Sens c={c} level={2} look={look} />
    if (id === 'led.sat') return <MiniKnob c={c} k='saturation' />
    if (id === 'led.seg') return <MiniKnob c={c} k='segments' />
    if (id === 'led.bright') return <Fader c={c} label={look.label} />
    if (id === 'led.ring') return <RingItem c={c} />
    if (id === 'led.pick') return <ColorPick c={c} label={named} />
    if (id.startsWith('led.c-')) {
      const hex = `#${id.slice(6)}`
      const p = LED_COLOR_PRESETS.find((x) => x.hex === hex)
      if (!p) return null
      return <Swatch c={c} hex={p.hex} label={look.label ?? p.label} current={c.data?.color.hex?.toLowerCase() ?? null} named={named} />
    }
    return null
  })()
  return (
    <div className='size-full' data-led-item={id} style={{ ['--s' as string]: `${cell ?? 72}px` }}>
      {node}
    </div>
  )
}

/** Заголовок блока LED (и в обычном виде, и в шапке режима правки): название, вид, переключатель вида */
/** Шапка блока в правке раскладки: только переключатель вида (название — поле ввода движка) */
export function LedTools() {
  const { skin, setSkin } = useLedSkin()
  return <LedSkinSwitch skin={skin} onSkin={setSkin} />
}

export function LedTitle({ title, c }: { title: string; c: Ctx }) {
  const { skin, setSkin } = useLedSkin()
  return (
    <span className='flex min-w-0 items-center gap-2' data-led-block={skin}>
      <span className='truncate'>{title}</span>
      {!c.data?.available && c.data && <span className='text-xs font-normal text-muted-foreground normal-case'>лента недоступна</span>}
      <span className='hidden truncate text-xs font-normal tracking-normal text-muted-foreground normal-case sm:inline'>{LED_SKIN_TITLE[skin]}</span>
      <LedSkinSwitch skin={skin} onSkin={setSkin} />
    </span>
  )
}
