// Вкладка «TOWER» группы «Пульт»: очиститель воздуха (раньше — блок на UNIVERSAL) блоками движка раскладки —
// «Воздух» (статус и шесть показателей крупно) и «Управление» (Smart / питание / Manual и скорость 1–9 крупными
// кружками). Данные и команды — те же, что у карточки TowerCard (/api/tower), здесь только раскладка.
import type { PadBlockDef, PadDef } from '@/lib/pad'
import { PadPage, type PadRender } from '@/components/pad/pad-page'
import { useTowerParts } from './tower-card'

export const TOWER_PAD_PAGE = 'tower'

const BLOCKS: PadBlockDef[] = [
  { id: 'air', title: 'Воздух', cols: 1, cell: 48, wide: { x: 0, y: 0, w: 8, h: 21 }, mid: { w: 8, h: 13 }, widget: true },
  { id: 'control', title: 'Управление', cols: 1, cell: 48, wide: { x: 8, y: 0, w: 4, h: 21 }, mid: { w: 8, h: 8 }, widget: true },
]
export const TOWER_DEF: PadDef = {
  page: TOWER_PAD_PAGE,
  blocks: BLOCKS,
  items: BLOCKS.map((b) => ({ id: b.id, title: b.title, home: b.id, size: { w: 1, h: 1 }, widget: true, canLabel: false, canColor: false })),
}

export function TowerTab() {
  const p = useTowerParts()
  const render: PadRender = (item, ctx) =>
    item.id === 'air' ? (
      <section aria-label='TOWER: воздух' className='@container flex h-full flex-col gap-2 rounded-2xl border bg-card p-2'>
        {p.header}
        <div className='min-h-0 flex-1'>{p.sensors(!ctx.narrow)}</div>
      </section>
    ) : (
      <section aria-label='TOWER: управление' className='flex h-full flex-col gap-3 rounded-2xl border bg-card p-3'>
        <h2 className='px-1 text-sm font-extrabold text-info'>Управление</h2>
        {p.controls(!ctx.narrow)}
      </section>
    )
  return <PadPage def={TOWER_DEF} render={render} bareBlocks={BLOCKS.map((b) => b.id)} />
}
