import { useState } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ReceiverSettingsLinks } from '@/features/media/receiver-settings-links'
import { useReceiverDevice } from '@/features/simple-remote/devices'
import { MARANTZ } from '@/features/simple-remote/layouts'
import { SimpleRemote } from '@/features/simple-remote/simple-remote'
import { ReceiverSection } from './index'
import { errInfo, useReceiver } from './use-receiver'

/** Вкладка «Marantz»: статус ресивера, простой пульт в стиле Smart Life (раскладка MARANTZ в layouts.ts) на первом
 *  экране; ниже (прокруткой) — блоки управления ресивером из ReceiverSection и свёрнутые ссылки на веб-интерфейс (к ним прокручивают страницу).
 *  Регулятор громкости — отдельная вкладка «Volume». Строка статуса — та же, что была у ReceiverSection: «занят»,
 *  «недоступен», «выключен» и текст ошибки под ней */
export function MarantzTab() {
  const [open, setOpen] = useState(false)
  const receiver = useReceiverDevice()
  const { q } = useReceiver()
  const st = q.data
  const err = q.isError ? errInfo(q.error) : null
  const conn = err ? (err.code === 'busy' ? { label: 'занят', cls: 'bg-amber-500' } : { label: 'недоступен', cls: 'bg-red-600' }) : st ? { label: 'на связи', cls: 'bg-emerald-600' } : { label: 'подключаюсь…', cls: 'bg-muted-foreground' }
  const status = (
    <div className='flex flex-wrap items-center gap-2 text-sm' role='status'>
      <span>Marantz NR1604</span>
      <span className='text-muted-foreground' aria-hidden>
        ·
      </span>
      <span className='inline-flex items-center gap-1.5'>
        <span className={cn('inline-block size-2 rounded-full', conn.cls)} aria-hidden /> {conn.label}
        {st?.power === 'STANDBY' && ' · выключен'}
      </span>
      {err && <p className='basis-full text-xs text-destructive'>{err.message}</p>}
    </div>
  )
  const footer = (
    <div className='space-y-4'>
      <ReceiverSection header={false} links={false} />
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button type='button' className='flex min-h-12 w-full items-center gap-2 rounded-lg border px-3 text-left hover:bg-muted' style={{ touchAction: 'manipulation' }}>
            <SlidersHorizontal className='size-5 shrink-0 text-pink-700 dark:text-pink-300' aria-hidden />
            <span className='font-medium'>Настройки ресивера</span>
            <span className='text-xs text-muted-foreground'>веб-интерфейс NR1604</span>
            <ChevronDown className={cn('ms-auto size-4 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className='pt-3'>
          <ReceiverSettingsLinks />
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
  return <SimpleRemote layout={MARANTZ} devices={{ receiver }} status={status} footer={footer} />
}
