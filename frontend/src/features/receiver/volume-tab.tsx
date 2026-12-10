import { useRef } from 'react'
import { useFitHeight } from '@/lib/use-fit-height'
import { useViewMode } from '@/lib/view-mode'
import { VolumeControl } from './volume-control'

/** Вкладка «Volume»: отдельный экран «только громкость» — пульт целиком в видимой области окна, без прокрутки,
 *  на любом устройстве. Телефон — прежний полноэкранный вид (fullScreen: строка «Marantz» + капсула на всю
 *  высоту), планшет/десктоп — карточка со свободной раскладкой, вписанная в экран (fit, см. VolumeControl).
 *  [container-type:size] — чтобы карточка внутри могла посчитать свою ширину от этой высоты (cqh) */
export function VolumeTab() {
  const { view } = useViewMode()
  const ref = useRef<HTMLDivElement>(null)
  const h = useFitHeight(ref)
  return (
    <div ref={ref} className='flex min-h-0 flex-col [container-type:size]' style={{ height: h ?? undefined }}>
      {h != null && (view === 'phone' ? <VolumeControl fullScreen /> : <VolumeControl fit />)}
    </div>
  )
}
