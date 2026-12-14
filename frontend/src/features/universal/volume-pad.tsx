// Блок «Громкость» на UNIVERSAL. Вторая правка 2026-12-14: вместо цельной капсулы-виджета со своей свободной раскладкой
// (receiver.volumeLayout, кнопка ⊞ в углу) — элементы движка раскладки, как плитки TV/MARANTZ: в общем режиме
// «Изменить раскладку» их держат и перетаскивают тем же жестом, что и все остальные кнопки страницы, прячут, меняют
// размер, подпись и цвет. Элементы: заголовок «Marantz» со статусом связи, число громкости, капсула (крупный элемент,
// размер меняется), «Заглушить», Mute, питание ресивера.
// Перенос свободной раскладки (receiver.volumeLayout не трогается — по ней по-прежнему живёт вкладка «Volume»):
// порядок элементов по умолчанию — по её местам сверху вниз, слева направо; ручные цвета заголовка, числа и питания —
// цвета элементов по умолчанию (пока в правке не выбран свой); размер шрифта — верхняя граница надписи.
// Живое значение протяжки (число меняется вместе с капсулой) — в маленьком общем хранилище: перерисовывается только
// число, а не вся страница на каждый кадр.
import { useSyncExternalStore } from 'react'
import type { PadBlockDef, PadItemDef, ResolvedBlock } from '@/lib/pad'
import { isFillSkin, knobDisabled, levelOf, VOLUME_SKIN_TITLE, VOLUME_SKINS, volumeWhole, type VolumeSkin } from '@/lib/volume-drag'
import { SCENE_COLOR_HEX, type VolumeBlockId, type VolumeLayoutMap, layoutOf } from '@/lib/volume-layout'
import type { SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import type { PadItemCtx } from '@/components/pad/pad-page'
import { StatusText } from '@/components/status-text'
import { SCENE_BG } from '@/features/smarthome/scene-style'
import { useReceiver } from '@/features/receiver/use-receiver'
import { offReason, useVolumeLayout, useVolumeSend, useVolumeSkin } from '@/features/receiver/volume-control/use-volume'
import { DuckButton, MuteButton, VolumeKnob } from '@/features/receiver/volume-control/volume-knob'
import { volumeLevelColor } from '@/features/receiver/volume-control/skins'
import type { UniPadExt } from './universal-layout'

// ---------- живое значение протяжки ----------
let live: number | null = null
const subs = new Set<() => void>()
const setLive = (v: number | null) => {
  if (v === live) return
  live = v
  subs.forEach((f) => f())
}
const useLive = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => live,
    () => null,
  )

// ---------- описание ----------
export const VOLUME_BLOCK: PadBlockDef = { id: 'volume', title: 'Громкость', cols: 3, cell: 64, stretch: true, wide: { x: 8, y: 4, w: 4, h: 17 }, mid: { w: 4, h: 20 } }
const PART: Record<string, { from: VolumeBlockId; def: Omit<PadItemDef, 'home'> }> = {
  'vol.title': { from: 'title', def: { id: 'vol.title', title: 'Marantz и статус связи', size: { w: 0, h: 1 } } },
  'vol.number': { from: 'number', def: { id: 'vol.number', title: 'Число громкости', size: { w: 0, h: 1 }, canLabel: false } },
  'vol.capsule': { from: 'capsule', def: { id: 'vol.capsule', title: 'Капсула громкости', size: { w: 0, h: 6 }, canLabel: false, canColor: false } },
  'vol.duck': { from: 'duck', def: { id: 'vol.duck', title: '«Заглушить»', size: { w: 1, h: 1 }, canLabel: false, canColor: false } },
  'vol.mute': { from: 'mute', def: { id: 'vol.mute', title: 'Mute', size: { w: 1, h: 1 }, canLabel: false, canColor: false } },
  'vol.power': { from: 'power', def: { id: 'vol.power', title: 'Питание ресивера', size: { w: 1, h: 1 }, canLabel: false } },
}
const DEFAULT_ORDER = ['vol.title', 'vol.number', 'vol.capsule', 'vol.duck', 'vol.mute', 'vol.power']

/** Порядок элементов по свободной раскладке владельца: по рядам (сверху вниз, с допуском 8%), в ряду — слева направо.
 *  Заголовок и число — всегда раньше капсулы, кнопки — после (иначе пустые клетки вокруг капсулы во всю ширину) */
export function volumeOrder(map: VolumeLayoutMap): string[] {
  if (!Object.keys(map).length) return DEFAULT_ORDER
  const pos = (id: string) => layoutOf(map, PART[id].from)
  const band = (id: string) => (id === 'vol.capsule' ? 1 : pos(id).y < pos('vol.capsule').y ? 0 : 2)
  return [...DEFAULT_ORDER].sort((a, b) => band(a) - band(b) || Math.round(pos(a).y / 8) - Math.round(pos(b).y / 8) || pos(a).x - pos(b).x)
}
export const volumeItems = (map: VolumeLayoutMap): PadItemDef[] => volumeOrder(map).map((id) => ({ ...PART[id].def, home: 'volume' }))

// ---------- элементы ----------
const POWER_LABEL = { ON: 'ON', STANDBY: 'STANDBY' } as const
const hexOf = (c: SceneColor | null | undefined) => (c ? SCENE_COLOR_HEX[c] : undefined)

export function useVolumePad() {
  const { q, send, patch } = useReceiver()
  const st = q.data
  const { skin, setSkin } = useVolumeSkin()
  const push = useVolumeSend()
  const { map } = useVolumeLayout()
  const disabled = knobDisabled(st) || q.isError
  const online = !q.isError && st != null
  const toggleMute = () => {
    const next = !(st?.mute === true)
    patch((s) => ({ ...s, mute: next }))
    void send(next ? 'MUON' : 'MUOFF')
  }
  const ext: UniPadExt = { blocks: [VOLUME_BLOCK], items: volumeItems(map) }
  const font = (id: VolumeBlockId, cell: number | undefined, k: number) => `min(${layoutOf(map, id).fontSize ?? 24}px, ${Math.round((cell ?? 64) * k)}px)`

  const render = (item: PadItemDef, ctx: PadItemCtx): React.ReactNode | undefined => {
    if (!item.id.startsWith('vol.')) return undefined
    const cell = ctx.cell
    const box = (node: React.ReactNode, cls?: string) => (
      <div className={cn('flex size-full min-w-0 items-center justify-center', cls)} data-vol-item={item.id} style={{ ['--b' as string]: `${Math.max(44, (cell ?? 64) - 4)}px` }}>
        {node}
      </div>
    )
    switch (item.id) {
      case 'vol.title': {
        const color = hexOf(ctx.color) ?? hexOf(layoutOf(map, 'title').color)
        return box(
          <>
            <span className={cn('truncate font-extrabold', !color && 'text-info')} style={{ fontSize: font('title', cell, 0.42), color }}>
              {ctx.label ?? 'Marantz'}
            </span>
            <StatusText on={online} onLabel='ONLINE' offLabel='OFFLINE' className='shrink-0' style={{ fontSize: font('online', cell, 0.3), color: hexOf(layoutOf(map, 'online').color) }} />
          </>,
          'justify-between gap-2 px-1',
        )
      }
      case 'vol.number':
        return box(<VolumeNumber value={st?.volume ?? null} max={st?.maxVolume ?? 60} disabled={disabled} color={hexOf(ctx.color) ?? hexOf(layoutOf(map, 'number').color)} size={font('number', cell, 0.6)} />)
      case 'vol.capsule':
        return box(
          <VolumeKnob
            value={st?.volume ?? null}
            max={st?.maxVolume ?? 60}
            mute={st?.mute === true}
            disabled={disabled}
            reason={offReason(st, q.isError)}
            skin={skin}
            onSend={push}
            onLiveVolume={setLive}
            onMute={toggleMute}
            online={online}
            fill={isFillSkin(skin)}
            showBigNumber={false}
            showMute={false}
            showDuck={false}
            showOnline={false}
          />,
          'flex-col items-stretch [&>[data-volume-knob]]:h-full [&>[data-volume-knob]]:w-full',
        )
      case 'vol.duck':
        return box(<DuckButton value={st?.volume ?? null} disabled={disabled} onSend={push} className='size-[var(--b)] [&>svg]:size-[45%]' />)
      case 'vol.mute':
        return box(<MuteButton mute={st?.mute === true} disabled={disabled} onMute={toggleMute} className='size-[var(--b)] [&>svg]:size-[45%]' />)
      case 'vol.power': {
        const on = st?.power === 'ON'
        const color = ctx.color ?? layoutOf(map, 'power').color ?? null
        return box(
          <span
            role='status'
            aria-label={`Питание ресивера: ${st?.power ? POWER_LABEL[st.power] : 'неизвестно'}`}
            title='Питание ресивера (по опросу PW?)'
            className={cn('flex size-[var(--b)] items-center justify-center rounded-2xl text-[length:calc(var(--b)*0.24)] font-extrabold tracking-wide uppercase', on ? cn(color ? SCENE_BG[color] : 'bg-emerald-600', 'text-white') : 'bg-muted text-muted-foreground')}
          >
            {st?.power ? POWER_LABEL[st.power] : '—'}
          </span>,
        )
      }
    }
    return null
  }
  // переключатель вида регулятора — в заголовке блока (виден в режиме правки; в обычном виде блок без заголовка)
  const renderTitle = (b: ResolvedBlock): React.ReactNode | undefined =>
    b.id === 'volume' ? (
      <span className='flex min-w-0 items-center gap-2'>
        <span className='truncate'>{b.title}</span>
        {/* компактный список вместо чипов: в шапке блока шириной в треть экрана пять чипов не помещаются */}
        <select
          aria-label='Вид регулятора громкости'
          data-volume-skin-select
          value={skin}
          onChange={(e) => setSkin(e.target.value as VolumeSkin)}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className='ml-auto h-10 shrink-0 rounded-lg border bg-background px-2 text-sm font-semibold tracking-normal normal-case'
        >
          {VOLUME_SKINS.map((v) => (
            <option key={v} value={v}>
              {VOLUME_SKIN_TITLE[v]}
            </option>
          ))}
        </select>
      </span>
    ) : undefined
  return { ext, render, renderTitle, bare: ['volume'] }
}

/** Число громкости: живое значение протяжки, пока оно есть; цвет — ручной или по уровню (как на капсуле) */
function VolumeNumber({ value, max, disabled, color, size }: { value: number | null; max: number; disabled: boolean; color?: string; size: string }) {
  const lv = useLive()
  const v = disabled ? null : (lv ?? value)
  return (
    <span aria-live='polite' data-vol-number className='rounded-lg bg-[#121820] px-3 py-0.5 font-black tabular-nums transition-colors duration-300' style={{ fontSize: size, color: color ?? volumeLevelColor(v === null ? 0 : levelOf(v, max)) }}>
      {volumeWhole(v)}
    </span>
  )
}

