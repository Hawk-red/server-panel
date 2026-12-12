// Лента LED (uac_ble_light) на раскладке UNIVERSAL — компактно, отдельными элементами блока «LED лента»:
// AbyLight и Dark Screen Light — квадратные плитки-выключатели; Sensitivity — значок волны и три маленьких круга «1 2 3» (вместо
// большой плитки); Light and Shadow Dream — маленькая плитка с короткой подписью; палитра — ряд кружков в порядке
// владельца (layout.led-color-order); Насыщенность / Сегменты / Яркость — тонкие бегунки. Данные и команды — те же,
// что у карточки LedCard (/api/led/remote, вид плиток — led.view), здесь только другой вид.
import { AudioWaveform, Lightbulb, Pipette, Sparkles } from 'lucide-react'
import type { LedTileId } from '@/lib/led'
import type { PadItemDef } from '@/lib/pad'
import { cn } from '@/lib/utils'
import type { PadItemCtx } from '@/components/pad/pad-page'
import { PadTile } from '@/components/pad/pad-tile'
import { SCENE_ICON } from '@/features/smarthome/scene-style'
import { buzz } from '@/features/receiver/use-hold'
import { LED_COLOR_PRESETS, RAINBOW_GRADIENT, RangeSlider, readableOn, useLed, useLedColorOrder, useLedView } from './led-card'
import type { UniPadExt } from './universal-layout'

const S = { w: 1, h: 1 }
const ROW = { w: 0, h: 1 }

// Два блока: квадратные плитки-выключатели (как у остальных плиток UNIVERSAL) и «LED цвет» — тонкие ряды
// (чувствительность, палитра, бегунки Яркость → Насыщенность → Сегменты), которые растягиваются по высоте блока
export const LED_PAD: UniPadExt = {
  blocks: [
    { id: 'led', title: 'LED лента', cols: 3, cell: 96, square: true, wide: { x: 0, y: 17, w: 4, h: 4 }, mid: { w: 4, h: 4 } },
    { id: 'ledc', title: 'LED цвет', cols: 4, cell: 40, stretch: true, wide: { x: 4, y: 10, w: 4, h: 11 }, mid: { w: 4, h: 8 } },
  ],
  items: [
    { id: 'led.light', title: 'AbyLight (лента вкл/выкл)', home: 'led', size: S },
    { id: 'led.dark', title: 'Dark Screen Light', home: 'led', size: S },
    { id: 'led.dream', title: 'Light and Shadow Dream', home: 'led', size: S },
    { id: 'led.sens', title: 'Sensitivity 1 2 3', home: 'ledc', size: ROW, canColor: false },
    { id: 'led.colors', title: 'Цвет ленты', home: 'ledc', size: ROW, canLabel: false, canColor: false },
    { id: 'led.bri', title: 'Яркость', home: 'ledc', size: ROW, canColor: false },
    { id: 'led.sat', title: 'Насыщенность', home: 'ledc', size: ROW, canColor: false },
    { id: 'led.seg', title: 'Число сегментов', home: 'ledc', size: ROW, canColor: false },
  ],
}

const LEVEL = ['1', '2', '3']

/** Хук вкладки: данные ленты один раз на страницу, render — для своих элементов (undefined — не мой элемент) */
export function useLedPad() {
  const { data, busy, send } = useLed()
  const { viewOf } = useLedView()
  const { order: colorOrder } = useLedColorOrder()
  const off = !data?.available

  const render = (item: PadItemDef, ctx: PadItemCtx): React.ReactNode | undefined => {
    if (!item.id.startsWith('led.')) return undefined
    const view = (id: LedTileId) => viewOf(id)
    switch (item.id) {
      case 'led.light':
      case 'led.dark': {
        const light = item.id === 'led.light'
        const v = view(light ? 'led-light' : 'led-dark-scene')
        const on = (light ? data?.light.state : data?.darkScene.state) === 'on'
        const action = light ? 'light' : 'dark_scene'
        return (
          <PadTile
            dataId={item.id}
            label={ctx.label ?? v.label}
            icon={SCENE_ICON[v.icon] ?? Lightbulb}
            color={ctx.color ?? v.color}
            span={ctx.span}
            cell={ctx.cell}
            on={off ? undefined : on}
            disabled={off}
            busy={busy.has(action)}
            onPress={() => send({ action, value: on ? 'off' : 'on' } as never, v.label)}
          />
        )
      }
      case 'led.dream': {
        const v = view('led-activate')
        return (
          <PadTile
            dataId={item.id}
            label={ctx.label ?? 'Dream'}
            icon={SCENE_ICON[v.icon] ?? Sparkles}
            color={ctx.color ?? v.color}
            span={ctx.span}
            cell={ctx.cell}
            disabled={off}
            busy={busy.has('activate')}
            title='Light and Shadow Dream'
            onPress={() => send({ action: 'activate' }, 'Light and Shadow Dream')}
          />
        )
      }
      case 'led.sens': {
        const options = data?.sensitivity.options ?? []
        const current = data?.sensitivity.current ?? null
        return (
          <div className='flex h-full items-center gap-1.5 rounded-2xl bg-muted/50 px-2' data-pad-tile={item.id} title='Чувствительность ленты к звуку'>
            <AudioWaveform className='size-5 shrink-0 text-info' aria-hidden />
            {ctx.label && <span className='truncate text-xs font-semibold'>{ctx.label}</span>}
            <div className='ms-auto flex gap-1.5' role='radiogroup' aria-label={ctx.label ?? 'Чувствительность'}>
              {LEVEL.map((n, i) => {
                const opt = options[i]
                const on = opt !== undefined && opt === current
                return (
                  <button
                    key={n}
                    type='button'
                    role='radio'
                    aria-checked={on}
                    aria-label={`Чувствительность ${n}${opt ? ` (${opt})` : ''}`}
                    disabled={off || !opt || busy.has('sensitivity')}
                    onClick={() => {
                      if (!opt) return
                      buzz()
                      void send({ action: 'sensitivity', value: opt }, 'Чувствительность')
                    }}
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full text-sm font-bold transition-transform active:scale-90 disabled:opacity-40',
                      on ? 'bg-emerald-500 text-white' : 'bg-background text-foreground ring-1 ring-border',
                    )}
                  >
                    {n}
                  </button>
                )
              })}
            </div>
          </div>
        )
      }
      case 'led.colors': {
        const current = data?.color.hex?.toLowerCase() ?? null
        const custom = current !== null && !LED_COLOR_PRESETS.some((p) => p.hex === current)
        const byId = new Map(LED_COLOR_PRESETS.map((p) => [p.hex.slice(1), p]))
        return (
          <div className='flex h-full flex-wrap content-center items-center gap-1' data-pad-tile={item.id} role='group' aria-label='Цвет ленты'>
            {colorOrder.map((id) => {
              if (id === 'pipette')
                return (
                  <label key={id} className={cn('relative size-6 shrink-0 cursor-pointer', off && 'pointer-events-none opacity-50')} title='Произвольный цвет'>
                    <input
                      type='color'
                      value={data?.color.hex ?? '#ffffff'}
                      disabled={off}
                      onChange={(e) => send({ action: 'color', value: e.target.value }, 'Цвет ленты')}
                      aria-label='Произвольный цвет ленты'
                      className='absolute inset-0 size-6 cursor-pointer rounded-full opacity-0'
                    />
                    <span
                      aria-hidden
                      style={custom ? { backgroundColor: current } : { background: RAINBOW_GRADIENT }}
                      className={cn('flex size-6 items-center justify-center rounded-full border-2', custom ? 'border-ring' : 'border-border/70')}
                    >
                      <Pipette className='size-3' style={{ color: custom ? readableOn(current) : '#fff' }} />
                    </span>
                  </label>
                )
              const p = byId.get(id)
              if (!p) return null
              return (
                <button
                  key={id}
                  type='button'
                  aria-label={p.label}
                  title={p.label}
                  disabled={off || busy.has('color')}
                  onClick={() => send({ action: 'color', value: p.hex }, 'Цвет ленты')}
                  style={{ backgroundColor: p.hex }}
                  className={cn('size-6 shrink-0 rounded-full border-2 transition-transform active:scale-90 disabled:opacity-50', current === p.hex ? 'scale-110 border-ring' : 'border-border/70')}
                />
              )
            })}
          </div>
        )
      }
      case 'led.sat':
      case 'led.seg':
      case 'led.bri': {
        const k = item.id === 'led.sat' ? 'saturation' : item.id === 'led.seg' ? 'segments' : 'brightness'
        const v = data?.[k]
        return (
          <div className='flex h-full items-center' data-pad-tile={item.id}>
            <RangeSlider
              compact
              label={ctx.label ?? (k === 'saturation' ? 'Насыщенность' : k === 'segments' ? 'Сегменты' : 'Яркость')}
              value={v?.value ?? null}
              min={v?.min ?? (k === 'segments' ? 1 : 0)}
              max={v?.max ?? (k === 'segments' ? 14 : 100)}
              unit={k === 'segments' ? undefined : '%'}
              busy={busy.has(k) || off}
              accent={k === 'saturation' ? 'bg-cyan-500' : k === 'segments' ? 'bg-emerald-500' : 'bg-amber-500'}
              onCommit={(val) => send({ action: k, value: val }, item.title)}
            />
          </div>
        )
      }
    }
    return null
  }
  return { ext: LED_PAD, render, bare: [] as string[] }
}
