// Вкладка «Deye» группы «Пульт» блоками движка раскладки: Батарея (крупно слева сверху), Квартира (справа сверху),
// Сеть (низкая полоса внизу слева), плитки с заголовком и периодом (справа внизу, растянуты на всю оставшуюся
// высоту). Группы растягиваются на высоту своего блока (DeyeFill), графики занимают остаток — на iPad всё в один
// экран без прокрутки. Курсор под пальцем общий для всех графиков вкладки (DeyeCursorProvider).
import type { PadBlockDef, PadDef } from '@/lib/pad'
import { cn } from '@/lib/utils'
import { PadPage, type PadRender } from '@/components/pad/pad-page'
import { DeyeFill, useDeyeParts } from './deye-card'
import { DeyeCursorProvider } from './deye-chart'

export const DEYE_PAD_PAGE = 'deye'
const W = { w: 1, h: 1 }

// 12 колонок × 21 ряд — iPad Pro 11″ (1194×834) без прокрутки
const BLOCKS: PadBlockDef[] = [
  { id: 'battery', title: 'Батарея', cols: 1, cell: 48, wide: { x: 0, y: 0, w: 7, h: 13 }, mid: { w: 8, h: 9 }, widget: true },
  { id: 'load', title: 'Квартира', cols: 1, cell: 48, wide: { x: 7, y: 0, w: 5, h: 13 }, mid: { w: 8, h: 7 }, widget: true },
  { id: 'net', title: 'Сеть', cols: 1, cell: 48, wide: { x: 0, y: 13, w: 7, h: 8 }, mid: { w: 8, h: 6 }, widget: true },
  { id: 'tiles', title: 'Deye Sun 6K', cols: 1, cell: 48, wide: { x: 7, y: 13, w: 5, h: 8 }, mid: { w: 8, h: 6 }, widget: true },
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
    if (item.id === 'tiles')
      return (
        <div className={cn('flex flex-col gap-2 overflow-hidden rounded-xl border bg-card p-2.5', !ctx.narrow && 'h-full')}>
          {p.header}
          <div className={cn('min-h-0 transition-opacity', !ctx.narrow && 'flex-1', p.stale && 'opacity-60')}>{p.tiles(!ctx.narrow)}</div>
        </div>
      )
    const node = item.id === 'battery' ? p.battery : item.id === 'load' ? p.load : item.id === 'net' ? p.net : null
    return (
      <DeyeFill.Provider value={!ctx.narrow}>
        <div className={cn('transition-opacity', !ctx.narrow && 'h-full', p.stale && 'opacity-60')} aria-busy={p.stale}>
          {node}
        </div>
      </DeyeFill.Provider>
    )
  }
  return (
    <DeyeCursorProvider>
      <PadPage def={DEYE_DEF} render={render} bareBlocks={BLOCKS.map((b) => b.id)} />
      {p.dialog}
    </DeyeCursorProvider>
  )
}
