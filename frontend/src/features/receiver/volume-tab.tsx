import { useRef } from 'react'
import type { PadBlockDef, PadDef } from '@/lib/pad'
import { useFitHeight } from '@/lib/use-fit-height'
import { useViewMode } from '@/lib/view-mode'
import { PadPage, type PadRender } from '@/components/pad/pad-page'
import { VolumeControl } from './volume-control'

export const VOLUME_PAD_PAGE = 'volume'
// Капсула — один блок-виджет движка раскладки: на iPad по центру на всю высоту (12 колонок × 21 ряд); блок можно
// сдвинуть и сузить/укоротить за уголок, как капсулу на UNIVERSAL
const BLOCKS: PadBlockDef[] = [{ id: 'volume', title: 'Громкость', cols: 1, cell: 48, wide: { x: 4, y: 0, w: 4, h: 21 }, mid: { w: 4, h: 16 }, widget: true }]
export const VOLUME_DEF: PadDef = {
  page: VOLUME_PAD_PAGE,
  blocks: BLOCKS,
  items: [{ id: 'volume', title: 'Громкость', home: 'volume', size: { w: 1, h: 1 }, widget: true, canLabel: false, canColor: false }],
}

/** Телефон — прежний полноэкранный вид (строка «Marantz» + капсула на всю высоту) без движка: один блок на узком
 *  экране двигать некуда */
function PhoneVolume() {
  const ref = useRef<HTMLDivElement>(null)
  const h = useFitHeight(ref)
  return (
    <div ref={ref} className='flex min-h-0 flex-col [container-type:size]' style={{ height: h ?? undefined }}>
      {h != null && <VolumeControl fullScreen />}
    </div>
  )
}

/** Вкладка «Volume»: отдельный экран «только громкость», без прокрутки. Планшет/десктоп — капсула (fit) в блоке
 *  движка раскладки; [container-type:size] — чтобы карточка посчитала ширину от высоты блока (cqh) */
export function VolumeTab() {
  const { view } = useViewMode()
  const render: PadRender = (_item, ctx) =>
    ctx.narrow ? (
      <VolumeControl />
    ) : (
      <div className='flex h-full flex-col [container-type:size]'>
        <VolumeControl fit />
      </div>
    )
  if (view === 'phone') return <PhoneVolume />
  return <PadPage def={VOLUME_DEF} render={render} bareBlocks={['volume']} />
}
