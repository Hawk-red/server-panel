import { cn } from '@/lib/utils'
import { tvPairLabel, tvStatusLabel } from '@/lib/tv-pad'
import { useTvDevice } from '@/features/simple-remote/devices'
import { RemotePad, SAMSUNG_PAD } from '@/features/simple-remote/remote-pad'
import { useTvStatus } from './use-tv'

/** Вкладка «Samsung»: статус телевизора и кнопки пульта в стиле Smart Life блоками движка раскладки (SAMSUNG_PAD в remote-pad.tsx).
 *  Кнопки уходят через Home Assistant; питание выключенного ТВ — сцена scene.tv_on (useTvPress) */
export function SamsungTab() {
  const q = useTvStatus()
  const st = q.data
  const tv = useTvDevice(st)
  const conn = tvStatusLabel(st, q.isError)
  const pairing = tvPairLabel(st)
  const status = (
    <div className='flex flex-wrap items-center gap-2 text-sm' role='status'>
      <span>Samsung 55″</span>
      <span className='text-muted-foreground' aria-hidden>
        ·
      </span>
      <span className='inline-flex items-center gap-1.5'>
        <span className={cn('inline-block size-2 rounded-full', conn.cls)} aria-hidden /> {conn.label}
      </span>
      {pairing && (
        <>
          <span className='text-muted-foreground' aria-hidden>
            ·
          </span>
          <span className={pairing.cls}>{pairing.label}</span>
        </>
      )}
    </div>
  )
  return <RemotePad spec={SAMSUNG_PAD} devices={{ tv }} status={status} />
}
