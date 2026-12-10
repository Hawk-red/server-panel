import { cn } from '@/lib/utils'
import { ugoosStatusLabel } from '@/lib/ugoos-pad'
import { useReceiverDevice, useTvDevice, useUgoosDevice } from '@/features/simple-remote/devices'
import { UGOOS } from '@/features/simple-remote/layouts'
import { SimpleRemote } from '@/features/simple-remote/simple-remote'
import { useTvStatus } from '@/features/tv-remote/use-tv'
import { useUgoosStatus } from './use-ugoos'

/** Вкладка «UGOOS»: статус бокса по ADB и простой пульт в стиле Apple TV (раскладка UGOOS в layouts.ts).
 *  Громкость и Mute — ресивер Marantz, «Питание телевизора» — путь питания Samsung (поэтому здесь же статус ТВ:
 *  выключенный ТВ включается сценой scene.tv_on) */
export function UgoosTab() {
  const q = useUgoosStatus()
  const st = q.data
  const tvStatus = useTvStatus()
  const devices = { ugoos: useUgoosDevice(), tv: useTvDevice(tvStatus.data), receiver: useReceiverDevice() }
  const conn = ugoosStatusLabel(st, q.isError)
  const status = (
    <div className='space-y-1'>
      <div className='flex flex-wrap items-center gap-2 text-sm' role='status'>
        <span>UGOOS SK1</span>
        <span className='text-muted-foreground' aria-hidden>
          ·
        </span>
        <span className='inline-flex items-center gap-1.5'>
          <span className={cn('inline-block size-2 rounded-full', conn.cls)} aria-hidden /> {conn.label}
        </span>
      </div>
      {st && !st.online && <p className='text-xs text-muted-foreground'>Бокс не отвечает по ADB: нажатия всё равно отправляются, но могут не дойти.</p>}
    </div>
  )
  return <SimpleRemote layout={UGOOS} devices={devices} status={status} />
}
