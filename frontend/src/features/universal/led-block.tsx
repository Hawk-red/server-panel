// Единый блок «LED» вкладки UNIVERSAL (2026-12-14): вместо двух блоков «LED лента» и «LED цвет» — один блок-виджет
// с тремя видами (скинами), переключатель — значками в заголовке (не цифрами: «1 2 3» — чувствительность).
//   «Пульт»  — кнопки питания и режимов слева крупно, справа палитра крупными образцами и бегунки;
//   «Кольцо» — круг оттенков (ведёшь пальцем по кольцу — оттенок), в центре яркость (ведёшь вверх-вниз), сбоку
//              вертикальные регуляторы насыщенности и сегментов, справа кнопки и пресеты (по мотивам Philips Hue);
//   «Сцены»  — крупные цветные плитки-пресеты и толстые полосы-регуляторы с крупными значениями (как сцены Govee).
// Почему блок-виджет, а не элементы движка: у трёх видов разная геометрия (кольцо, сетка сцен), один набор ячеек её не
// описывает. Блок по-прежнему двигается и тянется за уголок в режиме правки; вид — настройка led.skin, общая для устройств.
// Отправка на ленту — по отпусканию (commit-on-release): во время ведения меняется только картинка, запрос — один.
// Свой цвет из системного пикера — по событию change (выбор закрыт), а не на каждое движение внутри пикера.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AudioWaveform, CircleDot, LayoutGrid, Lightbulb, Pipette, SlidersHorizontal, Sparkles, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { dragValue, hueHex, hueOf, LED_SKIN_TITLE, LED_SKINS, parseLedSkin, ringHit, ringHue, ringPoint, verticalValue, type LedSkin } from '@/lib/led-skin'
import type { LedCommand, LedView } from '@/lib/led'
import type { SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import { StatusText } from '@/components/status-text'
import { SCENE_BG, SCENE_ICON } from '@/features/smarthome/scene-style'
import { buzz } from '@/features/receiver/use-hold'
import { LED_COLOR_PRESETS, RAINBOW_GRADIENT, RangeSlider, readableOn, useLed, useLedColorOrder, useLedView } from './led-card'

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
    <span className='ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-full border p-0.5' role='group' aria-label='Вид блока LED' data-led-switch>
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
            className={cn('flex h-9 w-11 items-center justify-center rounded-full transition-colors', s === skin ? 'bg-info text-white' : 'text-muted-foreground hover:bg-muted')}
          >
            <Icon className='size-4' aria-hidden />
          </button>
        )
      })}
    </span>
  )
}

// ---------- общее: данные блока ----------
type Led = ReturnType<typeof useLed>
type Ctx = {
  data: LedView | undefined
  off: boolean
  busy: Led['busy']
  send: (cmd: LedCommand, label: string) => void
  views: ReturnType<typeof useLedView>['viewOf']
  order: string[]
  fill: boolean
}

/** Размер элемента (ResizeObserver) — для кольца: сторона круга по месту */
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

/** Выключатель (AbyLight, Dark Screen Light): включён — залит цветом плитки, выключен — приглушён; бейдж ON/OFF как у плиток */
function Power({ c, which, compact, className }: { c: Ctx; which: 'light' | 'dark'; compact?: boolean; className?: string }) {
  const v = c.views(which === 'light' ? 'led-light' : 'led-dark-scene')
  const on = (which === 'light' ? c.data?.light.state : c.data?.darkScene.state) === 'on'
  const action = which === 'light' ? 'light' : 'dark_scene'
  const Icon = SCENE_ICON[v.icon] ?? Lightbulb
  const busy = c.busy.has(action)
  return (
    <button
      type='button'
      data-led-power={which}
      aria-pressed={c.off ? undefined : on}
      aria-label={v.label}
      title={`${v.label} — ${on ? 'включено' : 'выключено'}`}
      disabled={c.off || busy}
      onClick={() => {
        buzz()
        c.send({ action, value: on ? 'off' : 'on' } as LedCommand, v.label)
      }}
      className={cn(
        'relative flex min-h-[44px] min-w-0 items-center gap-2 rounded-2xl px-3 text-left font-semibold shadow-sm transition-transform select-none active:scale-95 disabled:opacity-50',
        on && !c.off ? cn(SCENE_BG[v.color as SceneColor], 'text-white') : 'bg-muted text-foreground',
        className,
      )}
      style={{ touchAction: 'manipulation' }}
    >
      {/* значок — только если блок не уже 24rem (узкий блок: важнее подпись и ON/OFF) */}
      <span className={cn('hidden shrink-0 items-center justify-center rounded-full @[24rem]:flex', compact ? 'size-7' : 'size-9', on ? 'bg-white/20' : 'bg-foreground/10')}>
        <Icon className={compact ? 'size-4' : 'size-5'} aria-hidden />
      </span>
      <span className={cn('min-w-0 flex-1 leading-tight break-words', compact ? 'line-clamp-1 text-sm' : 'line-clamp-2 text-base')}>{v.label}</span>
      {!c.off && <StatusText on={on} className={cn('shrink-0', compact && 'text-xs')} />}
    </button>
  )
}

/** Режим «Light and Shadow Dream» — разовая активация (не выключатель, без ON/OFF) */
function Dream({ c, compact, className }: { c: Ctx; compact?: boolean; className?: string }) {
  const v = c.views('led-activate')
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
      className={cn('flex min-h-[44px] min-w-0 items-center gap-2 rounded-2xl px-3 text-left font-semibold text-white shadow-sm transition-transform select-none active:scale-95 disabled:opacity-50', SCENE_BG[v.color as SceneColor], className)}
      style={{ touchAction: 'manipulation' }}
    >
      <span className={cn('hidden shrink-0 items-center justify-center rounded-full bg-white/20 @[24rem]:flex', compact ? 'size-7' : 'size-9')}>
        <Icon className={compact ? 'size-4' : 'size-5'} aria-hidden />
      </span>
      <span className={cn('min-w-0 flex-1 leading-tight', compact ? 'line-clamp-1 text-sm' : 'line-clamp-2 text-base')}>Dream</span>
    </button>
  )
}

/** Чувствительность к музыке: значок волны и три круглые кнопки 1-2-3 (44 px) */
function Sens({ c, className }: { c: Ctx; className?: string }) {
  const options = c.data?.sensitivity.options ?? []
  const current = c.data?.sensitivity.current ?? null
  return (
    <div className={cn('flex min-h-[44px] min-w-0 items-center gap-1.5 rounded-2xl bg-muted/60 px-2', className)} data-led-sens title='Чувствительность ленты к музыке'>
      <AudioWaveform className='size-5 shrink-0 text-info' aria-hidden />
      <div className='ms-auto flex gap-1.5' role='radiogroup' aria-label='Чувствительность'>
        {['1', '2', '3'].map((n, i) => {
          const opt = options[i]
          const on = opt !== undefined && opt === current
          return (
            <button
              key={n}
              type='button'
              role='radio'
              aria-checked={on}
              aria-label={`Чувствительность ${n}${opt ? ` (${opt})` : ''}`}
              disabled={c.off || !opt || c.busy.has('sensitivity')}
              onClick={() => {
                if (!opt) return
                buzz()
                c.send({ action: 'sensitivity', value: opt }, 'Чувствительность')
              }}
              className={cn('flex size-[44px] items-center justify-center rounded-full text-base font-bold transition-transform active:scale-90 disabled:opacity-40', on ? 'bg-emerald-500 text-white' : 'bg-background text-foreground ring-1 ring-border')}
            >
              {n}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Свой цвет: системный пикер, отправка по событию change (пикер закрыт/цвет выбран), а не на каждое движение */
function ColorPick({ c, className, children }: { c: Ctx; className?: string; children: React.ReactNode }) {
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
  return (
    <label className={cn('relative block cursor-pointer', c.off && 'pointer-events-none opacity-50', className)} title='Свой цвет' data-led-pick>
      <input ref={ref} type='color' defaultValue={c.data?.color.hex ?? '#ffffff'} key={c.data?.color.hex ?? ''} disabled={c.off} aria-label='Свой цвет ленты' className='absolute inset-0 size-full cursor-pointer opacity-0' />
      {children}
    </label>
  )
}

/** Палитра в порядке владельца (layout.led-color-order; «pipette» — свой цвет) */
function usePalette(c: Ctx) {
  const current = c.data?.color.hex?.toLowerCase() ?? null
  const byId = new Map(LED_COLOR_PRESETS.map((p) => [p.hex.slice(1), p]))
  type Item = { id: string; pick: true } | { id: string; pick: false; hex: string; label: string }
  const list: Item[] = c.order.flatMap((id): Item[] => {
    if (id === 'pipette') return [{ id, pick: true }]
    const p = byId.get(id)
    return p ? [{ id, pick: false, hex: p.hex, label: p.label }] : []
  })
  const custom = current !== null && !LED_COLOR_PRESETS.some((p) => p.hex === current)
  return { list, current, custom }
}

function Swatch({ c, hex, label, current, className, children }: { c: Ctx; hex: string; label: string; current: string | null; className?: string; children?: React.ReactNode }) {
  return (
    <button
      type='button'
      aria-label={label}
      aria-pressed={current === hex}
      title={label}
      data-led-color={hex}
      disabled={c.off || c.busy.has('color')}
      onClick={() => {
        buzz()
        c.send({ action: 'color', value: hex }, 'Цвет ленты')
      }}
      style={{ backgroundColor: hex, color: readableOn(hex), touchAction: 'manipulation' }}
      className={cn('relative min-h-[44px] min-w-[44px] rounded-xl border-2 transition-transform active:scale-95 disabled:opacity-50', current === hex ? 'border-ring ring-2 ring-ring' : 'border-border/60', className)}
    >
      {children}
    </button>
  )
}

const SLIDERS = [
  { k: 'brightness', label: 'Яркость', unit: '%', accent: 'bg-amber-500', min: 0, max: 100 },
  { k: 'saturation', label: 'Насыщенность', unit: '%', accent: 'bg-cyan-500', min: 0, max: 100 },
  { k: 'segments', label: 'Сегменты', unit: '', accent: 'bg-emerald-500', min: 1, max: 14 },
] as const
type SliderKey = (typeof SLIDERS)[number]['k']
const sliderOf = (c: Ctx, k: SliderKey) => {
  const d = SLIDERS.find((s) => s.k === k)!
  const v = c.data?.[k]
  return { ...d, value: v?.value ?? null, min: v?.min ?? d.min, max: v?.max ?? d.max }
}

/** Вертикальный регулятор (насыщенность, сегменты у «Кольца»): ведение пальцем, отправка по отпусканию */
function VSlider({ c, k, className }: { c: Ctx; k: SliderKey; className?: string }) {
  const s = sliderOf(c, k)
  const [drag, setDrag] = useState<number | null>(null)
  const [hold, setHold] = useState<number | null>(null)
  const pid = useRef(-1)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (hold === null) return
    const t = setTimeout(() => setHold(null), 1500)
    return () => clearTimeout(t)
  }, [hold])
  const busy = c.off || c.busy.has(k)
  const shown = Math.min(s.max, Math.max(s.min, drag ?? hold ?? s.value ?? s.min))
  const frac = s.max > s.min ? (shown - s.min) / (s.max - s.min) : 0
  const at = (y: number) => {
    const r = ref.current!.getBoundingClientRect()
    return verticalValue(y, r.top, r.height, s.min, s.max)
  }
  return (
    <div className={cn('flex min-h-0 flex-col items-center gap-1', className)}>
      <span className='text-lg leading-none font-bold tabular-nums'>
        {shown}
        {s.unit}
      </span>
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
        data-led-vslider={k}
        className={cn('relative w-12 min-h-24 flex-1 touch-none overflow-hidden rounded-2xl bg-muted select-none', busy ? 'opacity-50' : 'cursor-pointer')}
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
          setHold(v)
          c.send({ action: k, value: v } as LedCommand, s.label)
        }}
        onPointerCancel={() => {
          pid.current = -1
          setDrag(null)
        }}
        onKeyDown={(e) => {
          const by: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }
          if (busy || !(e.key in by)) return
          e.preventDefault()
          const v = Math.max(s.min, Math.min(s.max, shown + by[e.key]))
          setHold(v)
          c.send({ action: k, value: v } as LedCommand, s.label)
        }}
      >
        <div className={cn('pointer-events-none absolute inset-x-0 bottom-0', s.accent)} style={{ height: `${frac * 100}%` }} />
      </div>
      <span className='text-[11px] leading-tight text-muted-foreground'>{s.label}</span>
    </div>
  )
}

/** Горизонтальный бегунок (общий RangeSlider ленты): отправка по отпусканию */
function HSlider({ c, k, big, className }: { c: Ctx; k: SliderKey; big?: boolean; className?: string }) {
  const s = sliderOf(c, k)
  return (
    <div className={cn('flex min-w-0 items-center', className)} data-led-slider={k}>
      <RangeSlider big={big} label={s.label} value={s.value} min={s.min} max={s.max} unit={s.unit || undefined} busy={c.busy.has(k) || c.off} accent={s.accent} onCommit={(v) => c.send({ action: k, value: v } as LedCommand, s.label)} />
    </div>
  )
}

// ---------- Вид А «Пульт» ----------
function SkinPanel({ c }: { c: Ctx }) {
  const pal = usePalette(c)
  return (
    <div className={cn('grid min-h-0 gap-2 @[34rem]:grid-cols-[minmax(10rem,34%)_1fr]', c.fill && 'h-full grid-rows-[auto_1fr] @[34rem]:grid-rows-1')} data-led-body='a'>
      <div className={cn('grid min-h-0 grid-cols-2 gap-2 @[34rem]:grid-cols-1', c.fill ? '@[34rem]:grid-rows-[1fr_1fr_1fr_auto]' : '')}>
        <Power c={c} which='light' className='min-h-16' />
        <Power c={c} which='dark' className='min-h-16' />
        <Dream c={c} className='min-h-16' />
        {/* узкий блок: два выключателя рядом (подписи целиком), ниже Dream и чувствительность */}
        <Sens c={c} className='col-span-2 @[24rem]:col-span-1' />
      </div>
      <div className='flex min-h-0 flex-col gap-2'>
        <div className={cn('grid grid-cols-5 gap-2', c.fill ? 'flex-1 auto-rows-[minmax(44px,1fr)]' : 'auto-rows-[3.25rem]')} role='group' aria-label='Цвет ленты'>
          {pal.list.map((p) =>
            p.pick ? (
              <ColorPick key='pick' c={c} className='size-full'>
                <span aria-hidden style={pal.custom ? { backgroundColor: pal.current! } : { background: RAINBOW_GRADIENT }} className={cn('flex size-full min-h-[44px] items-center justify-center rounded-xl border-2', pal.custom ? 'border-ring ring-2 ring-ring' : 'border-border/60')}>
                  <Pipette className='size-5' style={{ color: pal.custom ? readableOn(pal.current!) : '#fff' }} />
                </span>
              </ColorPick>
            ) : (
              <Swatch key={p.id} c={c} hex={p.hex} label={p.label} current={pal.current} className='size-full' />
            ),
          )}
        </div>
        {SLIDERS.map((s) => (
          <HSlider key={s.k} c={c} k={s.k} big />
        ))}
      </div>
    </div>
  )
}

// ---------- Вид Б «Кольцо» ----------
/** Круг оттенков: ведёшь по кольцу — оттенок (отправка по отпусканию), в центре — яркость (ведёшь вверх-вниз) */
function HueRing({ c, side }: { c: Ctx; side: number }) {
  const hex = c.data?.color.hex?.toLowerCase() ?? '#ffffff'
  const bri = c.data?.brightness
  const [hue, setHue] = useState<number | null>(null)
  const [b, setB] = useState<number | null>(null)
  const g = useRef<{ mode: 'ring' | 'center'; id: number; y0: number; b0: number; moved: boolean } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const R = side / 2
  const INNER = 0.62
  const shownHue = hue ?? hueOf(hex)
  const shownBri = b ?? bri?.value ?? 0
  const centerColor = hue !== null ? hueHex(hue) : hex
  const mark = ringPoint(shownHue, R * (1 + INNER) / 2)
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
      aria-label={`Цвет и яркость: оттенок ${shownHue}°, яркость ${shownBri}%`}
      onPointerDown={(e) => {
        if (disabled) return
        const { dx, dy } = rel(e)
        const hit = ringHit(dx, dy, R, INNER)
        if (hit.zone === 'none') return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        if (hit.zone === 'ring') {
          g.current = { mode: 'ring', id: e.pointerId, y0: 0, b0: 0, moved: true }
          setHue(hit.hue)
        } else g.current = { mode: 'center', id: e.pointerId, y0: e.clientY, b0: bri?.value ?? 0, moved: false }
      }}
      onPointerMove={(e) => {
        const s = g.current
        if (!s || s.id !== e.pointerId) return
        if (s.mode === 'ring') {
          const { dx, dy } = rel(e)
          setHue(ringHue(dx, dy))
        } else {
          if (Math.abs(e.clientY - s.y0) > 4) s.moved = true
          if (s.moved) setB(dragValue(s.b0, s.y0 - e.clientY, R * INNER * 2, bri?.min ?? 0, bri?.max ?? 100))
        }
      }}
      onPointerUp={(e) => {
        const s = g.current
        if (!s || s.id !== e.pointerId) return
        g.current = null
        if (s.mode === 'ring') {
          const { dx, dy } = rel(e)
          const h = ringHue(dx, dy)
          c.send({ action: 'color', value: hueHex(h) }, 'Цвет ленты')
          setTimeout(() => setHue(null), 1500)
        } else if (s.moved) {
          const v = dragValue(s.b0, s.y0 - e.clientY, R * INNER * 2, bri?.min ?? 0, bri?.max ?? 100)
          c.send({ action: 'brightness', value: v }, 'Яркость')
          setTimeout(() => setB(null), 1500)
        }
      }}
      onPointerCancel={() => {
        g.current = null
        setHue(null)
        setB(null)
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
      {/* метка оттенка */}
      <span
        aria-hidden
        className='pointer-events-none absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white shadow-md'
        style={{ left: R + mark.x, top: R + mark.y, backgroundColor: hueHex(shownHue) }}
        data-led-ring-mark={shownHue}
      />
      {/* центр: текущий цвет и яркость; ведение вверх-вниз — яркость */}
      <div
        className='absolute flex flex-col items-center justify-center rounded-full border-4 border-background shadow-inner'
        style={{ inset: side * (1 - INNER) / 2 + 6, backgroundColor: centerColor, color: readableOn(centerColor) }}
        data-led-ring-center
        role='slider'
        aria-label='Яркость (ведите вверх-вниз)'
        aria-orientation='vertical'
        aria-valuemin={bri?.min ?? 0}
        aria-valuemax={bri?.max ?? 100}
        aria-valuenow={shownBri}
      >
        <span className='text-[clamp(1.25rem,10cqmin,2.5rem)] leading-none font-extrabold tabular-nums' style={{ fontSize: Math.max(18, side * 0.12) }}>
          {shownBri}%
        </span>
        <span className='mt-1 text-xs font-semibold opacity-80'>яркость ↕</span>
      </div>
    </div>
  )
}

function SkinRing({ c }: { c: Ctx }) {
  const pal = usePalette(c)
  const { ref: boxRef, w: boxW, h: boxH } = useSize<HTMLDivElement>()
  // сторона круга: по месту в своей колонке (её ширина — 46% блока на широком, вся ширина на узком)
  const side = Math.floor(c.fill ? Math.min(boxH, boxW) : Math.min(boxW - 8, 320))
  return (
    <div className={cn('flex min-h-0 flex-col gap-3 @[34rem]:flex-row', c.fill && 'h-full')} data-led-body='b'>
      <div ref={boxRef} className={cn('flex min-h-0 min-w-0 items-center justify-center', c.fill ? 'flex-1 @[34rem]:flex-[0_0_46%]' : '')}>
        {boxW > 0 && <HueRing c={c} side={Math.max(120, side)} />}
      </div>
      <div className={cn('flex min-h-0 gap-2', c.fill ? '@[34rem]:h-full' : 'h-56')}>
        <VSlider c={c} k='saturation' />
        <VSlider c={c} k='segments' />
      </div>
      <div className='flex min-h-0 min-w-0 flex-1 flex-col gap-2'>
        <Power c={c} which='light' compact />
        <Power c={c} which='dark' compact />
        <Dream c={c} compact />
        <Sens c={c} />
        <div className={cn('grid grid-cols-5 gap-1.5', c.fill ? 'flex-1 auto-rows-[minmax(44px,1fr)]' : 'auto-rows-[44px]')} role='group' aria-label='Цвет ленты'>
          {pal.list.map((p) =>
            p.pick ? (
              <ColorPick key='pick' c={c} className='size-full min-w-[44px]'>
                <span aria-hidden style={pal.custom ? { backgroundColor: pal.current! } : { background: RAINBOW_GRADIENT }} className='flex size-full min-h-[44px] items-center justify-center rounded-full border-2 border-border/60'>
                  <Pipette className='size-4' style={{ color: pal.custom ? readableOn(pal.current!) : '#fff' }} />
                </span>
              </ColorPick>
            ) : (
              <Swatch key={p.id} c={c} hex={p.hex} label={p.label} current={pal.current} className='size-full rounded-full' />
            ),
          )}
        </div>
      </div>
    </div>
  )
}

// ---------- Вид В «Сцены» ----------
function SkinScenes({ c }: { c: Ctx }) {
  const pal = usePalette(c)
  return (
    <div className={cn('flex min-h-0 flex-col gap-2', c.fill && 'h-full')} data-led-body='c'>
      <div className='grid shrink-0 grid-cols-2 gap-2 @[34rem]:grid-cols-[1fr_1fr_1fr_auto]'>
        <Power c={c} which='light' compact className='min-h-14' />
        <Power c={c} which='dark' compact className='min-h-14' />
        <Dream c={c} compact className='min-h-14' />
        <Sens c={c} className='min-h-14 col-span-2 @[34rem]:col-span-1' />
      </div>
      <div className={cn('grid min-h-0 grid-cols-3 gap-2 @[34rem]:grid-cols-5', c.fill ? 'flex-1 auto-rows-[minmax(44px,1fr)]' : 'auto-rows-[4.5rem]')} role='group' aria-label='Цвет ленты (сцены)'>
        {pal.list.map((p) =>
          p.pick ? (
            <ColorPick key='pick' c={c} className='size-full'>
              <span aria-hidden style={pal.custom ? { backgroundColor: pal.current! } : { background: RAINBOW_GRADIENT }} className={cn('flex size-full min-h-[44px] flex-col justify-between rounded-2xl border-2 p-2 text-left', pal.custom ? 'border-ring ring-2 ring-ring' : 'border-transparent')}>
                <Pipette className='size-5' style={{ color: pal.custom ? readableOn(pal.current!) : '#fff' }} />
                <span className='text-sm font-bold' style={{ color: pal.custom ? readableOn(pal.current!) : '#fff' }}>
                  Свой
                </span>
              </span>
            </ColorPick>
          ) : (
            <Swatch key={p.id} c={c} hex={p.hex} label={p.label} current={pal.current} className='flex size-full flex-col justify-end rounded-2xl p-2 text-left'>
              <span className='text-sm font-bold'>{p.label}</span>
            </Swatch>
          ),
        )}
      </div>
      <div className='grid shrink-0 gap-2 @[34rem]:grid-cols-3'>
        {SLIDERS.map((s) => (
          <HSlider key={s.k} c={c} k={s.k} big />
        ))}
      </div>
    </div>
  )
}

/** Блок «LED» целиком: заголовок с переключателем вида и тело выбранного вида. fill — блок на сетке страницы (по высоте блока) */
export function LedBlock({ fill }: { fill: boolean }) {
  const { data, busy, send } = useLed()
  const { viewOf } = useLedView()
  const { order } = useLedColorOrder()
  const { skin, setSkin } = useLedSkin()
  const c: Ctx = { data, off: !data?.available, busy, send: (cmd, label) => void send(cmd, label), views: viewOf, order, fill }
  return (
    <section aria-label='LED' data-led-block={skin} className={cn('flex min-h-0 min-w-0 flex-col rounded-2xl border bg-card p-2', fill && 'h-full')}>
      <div className='mb-1.5 flex shrink-0 items-center gap-2 px-1'>
        <h2 className='truncate text-xs font-extrabold tracking-wide text-info uppercase'>LED</h2>
        {!data?.available && data && <span className='text-xs text-muted-foreground'>лента недоступна</span>}
        <LedSkinSwitch skin={skin} onSkin={setSkin} />
      </div>
      {/* блок сжали за уголок сильнее, чем помещается вид, — прокрутка внутри блока, а не обрезка */}
      <div className={cn('@container min-h-0', fill && 'flex-1 overflow-y-auto overscroll-contain')}>{skin === 'b' ? <SkinRing c={c} /> : skin === 'c' ? <SkinScenes c={c} /> : <SkinPanel c={c} />}</div>
    </section>
  )
}
