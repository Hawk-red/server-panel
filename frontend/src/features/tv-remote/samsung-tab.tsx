import { cn } from '@/lib/utils'
import { tvPairLabel, tvStatusLabel } from '@/lib/tv-pad'
import { useTvDevice } from '@/features/simple-remote/devices'
import { SAMSUNG } from '@/features/simple-remote/layouts'
import { SimpleRemote } from '@/features/simple-remote/simple-remote'
import { useTvStatus } from './use-tv'

/** Вкладка «Samsung»: статус телевизора и простой пульт в стиле Smart Life (раскладка SAMSUNG в layouts.ts).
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
  return <SimpleRemote layout={SAMSUNG} devices={{ tv }} status={status} />
}
