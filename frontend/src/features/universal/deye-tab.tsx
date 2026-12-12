// Вкладка «Deye» группы «Пульт»: карточка Deye Sun 6K (раньше — блок на UNIVERSAL) блоками движка раскладки:
// Батарея, Квартира+батарея, Сеть, мелкие плитки (над ними — заголовок с периодом 6/12/24 ч). Группы растягиваются на
// высоту своего блока (DeyeFill), графики занимают остаток — на iPad всё в один экран без прокрутки.
import type { PadBlockDef, PadDef } from '@/lib/pad'
import { cn } from '@/lib/utils'
import { PadPage, type PadRender } from '@/components/pad/pad-page'
import { DeyeFill, useDeyeParts } from './deye-card'

export const DEYE_PAD_PAGE = 'deye'
const W = { w: 1, h: 1 }

const BLOCKS: PadBlockDef[] = [
  { id: 'tiles', title: 'Deye Sun 6K', cols: 1, cell: 48, wide: { x: 8, y: 11, w: 4, h: 10 }, mid: { w: 8, h: 6 }, widget: true },
  { id: 'battery', title: 'Батарея', cols: 1, cell: 48, wide: { x: 0, y: 0, w: 6, h: 11 }, mid: { w: 8, h: 9 }, widget: true },
  { id: 'load', title: 'Квартира и батарея', cols: 1, cell: 48, wide: { x: 6, y: 0, w: 6, h: 11 }, mid: { w: 8, h: 9 }, widget: true },
  { id: 'net', title: 'Сеть', cols: 1, cell: 48, wide: { x: 0, y: 11, w: 8, h: 10 }, mid: { w: 8, h: 8 }, widget: true },
]
export const DEYE_DEF: PadDef = {
  page: DEYE_PAD_PAGE,
  blocks: BLOCKS,
  items: BLOCKS.map((b) => ({ id: b.id, title: b.title, home: b.id, size: W, widget: true, canLabel: false, canColor: false })),
  // телефон: сначала заголовок с периодом и плитки (заряд), потом графики
  narrow: ['tiles', 'battery', 'load', 'net'],
}

export function DeyeTab() {
  const p = useDeyeParts()
  const render: PadRender = (item, ctx) => {
    const node = item.id === 'battery' ? p.battery : item.id === 'load' ? p.load : item.id === 'net' ? p.net : item.id === 'tiles' ? p.tiles : null
    if (item.id === 'tiles')
      return (
        <div className={cn('flex flex-col gap-2 overflow-hidden rounded-xl border bg-card p-2.5', !ctx.narrow && 'h-full')}>
          {p.header}
          <div className={cn('min-h-0 transition-opacity', p.stale && 'opacity-60')}>{node}</div>
        </div>
      )
    return (
      <DeyeFill.Provider value={!ctx.narrow}>
        <div className={cn('transition-opacity', !ctx.narrow && 'h-full', p.stale && 'opacity-60')} aria-busy={p.stale}>
          {node}
        </div>
      </DeyeFill.Provider>
    )
  }
  return (
    <>
      <PadPage def={DEYE_DEF} render={render} bareBlocks={BLOCKS.map((b) => b.id)} />
      {p.dialog}
    </>
  )
}
