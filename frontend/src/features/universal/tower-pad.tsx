// TOWER на раскладке UNIVERSAL: карточка целиком — блок-виджет (своя прокрутка внутри, если блок меньше карточки)
import type { PadItemDef } from '@/lib/pad'
import { TowerCard } from './tower-card'
import type { UniPadExt } from './universal-layout'

export const TOWER_PAD: UniPadExt = {
  blocks: [{ id: 'tower', title: 'TOWER', cols: 1, cell: 52, wide: { x: 5, y: 15, w: 4, h: 6 }, mid: { w: 8, h: 12 }, widget: true }],
  items: [{ id: 'tower', title: 'TOWER', home: 'tower', size: { w: 1, h: 1 }, widget: true, canLabel: false, canColor: false }],
}

export function useTowerPad() {
  const render = (item: PadItemDef, _ctx?: unknown): React.ReactNode | undefined =>
    item.id === 'tower' ? (
      <div className='h-full overflow-auto'>
        <TowerCard />
      </div>
    ) : undefined
  return { ext: TOWER_PAD, render, bare: ['tower'] }
}
