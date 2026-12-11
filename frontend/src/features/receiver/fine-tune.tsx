import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import { Button } from '@/components/ui/button'
import { buzz } from './use-hold'
import { errInfo } from './use-receiver'

export type LevelKey = 'dialog' | 'sub' | 'bass' | 'treble' | 'delay'

// Диапазоны и шаги — те же, что в белом списке сервера (services/receiver.ts, LEVELS); шаг кнопок задержки крупнее (10 мс)
type Level = { key: LevelKey; title: string; hint: string; min: number; max: number; step: number; unit: 'дБ' | 'мс' }
export const LEVELS: Level[] = [
  { key: 'dialog', title: 'Громкость диалогов', hint: 'Dialog Level: уровень центрального канала, где голоса', min: -12, max: 12, step: 0.5, unit: 'дБ' },
  { key: 'sub', title: 'Уровень сабвуфера', hint: 'Subwoofer Level', min: -12, max: 12, step: 0.5, unit: 'дБ' },
  { key: 'bass', title: 'Басы', hint: 'низкие частоты', min: -6, max: 6, step: 1, unit: 'дБ' },
  { key: 'treble', title: 'Высокие', hint: 'высокие частоты', min: -6, max: 6, step: 1, unit: 'дБ' },
  { key: 'delay', title: 'Задержка звука', hint: 'Audio Delay: сдвиг звука под картинку', min: 0, max: 200, step: 10, unit: 'мс' },
]
const MDAX = [
  { value: 'OFF', label: 'Выкл' },
  { value: 'LOW', label: 'Слабо' },
  { value: 'MED', label: 'Средне' },
  { value: 'HI', label: 'Сильно' },
]

/** При включённой Auto Lip Sync ресивер ограничивает Audio Delay этим значением (мануал NR1604) */
export const LIP_SYNC_MAX = 100
/** Режимы, в которых тембр и M-DAX не действуют: DIRECT и PURE DIRECT */
export const isDirect = (mode: string | null | undefined) => !!mode && /^(PURE )?DIRECT$/i.test(mode.trim())

/** Пауза после последнего нажатия −/+, после которой значение уходит на ресивер (одна команда на серию нажатий) */
export const COMMIT_MS = 700

/** «4,5 дБ», «−3 дБ», «+2 дБ», «40 мс» */
export function formatLevel(v: number | null, unit: 'дБ' | 'мс'): string {
  if (v === null) return '—'
  if (unit === 'мс') return `${v} мс`
  const s = Math.abs(v).toFixed(Number.isInteger(v) ? 0 : 1).replace('.', ',')
  return `${v < 0 ? '−' : v > 0 ? '+' : ''}${s} дБ`
}
/** Шаг −/+ с ограничением диапазона; у задержки 10 мс, но значение с ресивера может быть любым целым */
export const stepLevel = (v: number, dir: 1 | -1, l: { min: number; max: number; step: number }) => {
  const next = dir > 0 ? Math.floor(v / l.step + 1e-9) * l.step + l.step : Math.ceil(v / l.step - 1e-9) * l.step - l.step
  return Math.min(l.max, Math.max(l.min, Math.round(next * 10) / 10))
}

const touch = { touchAction: 'manipulation' } as const

/** Блок «Тонкая настройка звука»: Dialog Level, сабвуфер, тембр, M-DAX, Audio Delay. Нажатия −/+ меняют число на экране,
 *  на ресивер уходит одно итоговое значение через COMMIT_MS после последнего нажатия (как commit-on-release у слайдеров) */
export function FineTune({ st, disabled }: { st: ReceiverFullState | undefined; disabled: boolean }) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Partial<Record<LevelKey, number>>>({})
  const timers = useRef<Partial<Record<LevelKey, ReturnType<typeof setTimeout>>>>({})
  useEffect(() => () => Object.values(timers.current).forEach((t) => clearTimeout(t)), [])

  const set = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) => (await api.post<ReceiverFullState>(`/receiver/${key}`, { value })).data,
    onSuccess: (state) => qc.setQueryData(['receiver'], state),
    onError: (e) => {
      toast.error(errInfo(e).message)
      void qc.invalidateQueries({ queryKey: ['receiver'] })
    },
    // черновик снимаем, только если за время запроса не нажали ещё раз
    onSettled: (_d, _e, v) => setDraft((d) => (d[v.key as LevelKey] === Number(v.value) ? { ...d, [v.key]: undefined } : d)),
  })

  const delayMax = st?.lipSync ? LIP_SYNC_MAX : 200
  const limits = (l: Level) => (l.key === 'delay' ? { ...l, max: delayMax } : l)

  const bump = (l: Level, dir: 1 | -1) => {
    const cur = draft[l.key] ?? st?.[l.key]
    if (cur == null) return
    const next = stepLevel(cur, dir, limits(l))
    if (next === cur) return
    buzz()
    setDraft((d) => ({ ...d, [l.key]: next }))
    clearTimeout(timers.current[l.key])
    timers.current[l.key] = setTimeout(() => {
      if (next !== st?.[l.key]) set.mutate({ key: l.key, value: String(next) })
      else setDraft((d) => ({ ...d, [l.key]: undefined }))
    }, COMMIT_MS)
  }

  const row = (key: LevelKey, dim = false) => {
    const l = LEVELS.find((x) => x.key === key)!
    const { max } = limits(l)
    const shown = draft[key] ?? st?.[key] ?? null
    const sending = set.isPending && set.variables?.key === key && draft[key] === Number(set.variables.value)
    const off = disabled || shown === null
    return (
      <div key={key} className={cn('flex items-center gap-2 transition-opacity', dim && 'opacity-50')} data-level={key}>
        <div className='min-w-0 flex-1'>
          <div className='text-sm'>{l.title}</div>
          <div className='truncate text-xs text-muted-foreground'>{l.hint}</div>
        </div>
        <Button variant='outline' size='icon' className='size-11 shrink-0 rounded-xl' aria-label={`${l.title}: меньше`} disabled={off || shown <= l.min} onClick={() => bump(l, -1)} style={touch}>
          <Minus />
        </Button>
        <div className='w-[4.5rem] shrink-0 text-center text-sm font-semibold tabular-nums' aria-live='polite'>
          {sending ? <Loader2 className='mx-auto size-4 animate-spin' /> : formatLevel(shown, l.unit)}
        </div>
        <Button variant='outline' size='icon' className='size-11 shrink-0 rounded-xl' aria-label={`${l.title}: больше`} disabled={off || shown >= max} onClick={() => bump(l, 1)} style={touch}>
          <Plus />
        </Button>
      </div>
    )
  }
  const note = (text: string, warn = false) => <p className={cn('text-xs', warn ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground')}>{text}</p>

  const direct = isDirect(st?.mode)
  const toneOff = st?.tone != null && st.tone !== 'ON'
  const inputName = st?.input?.name ?? st?.input?.code ?? null
  return (
    <div className='@container'>
      <div className='grid grid-cols-1 gap-x-8 gap-y-3 @2xl:grid-cols-2'>
        <div className='flex min-w-0 flex-col gap-3' data-group='levels'>
          {row('dialog')}
          {row('sub')}
          <div className='flex flex-col gap-2' data-group='tone'>
            {row('bass', direct)}
            {row('treble', direct)}
            {direct && note('В режиме Direct не действует.', true)}
            {toneOff && note('Басы и высокие действуют, только когда «Тембр» включён (блок «Звук и настройки»).')}
          </div>
        </div>
        <div className='flex min-w-0 flex-col gap-2 border-t pt-3 @2xl:border-t-0 @2xl:border-s @2xl:ps-8 @2xl:pt-0' data-group='per-input'>
          {note(`Для входа «${inputName ?? '—'}»: M-DAX и задержка запоминаются отдельно для каждого входа.`)}
          <div className={cn('space-y-2 transition-opacity', direct && 'opacity-50')} data-group='mdax'>
            <div>
              <div className='text-sm'>M-DAX</div>
              <div className='text-xs text-muted-foreground'>улучшение сжатого звука: аналоговый вход и PCM 44,1/48 кГц (MP3, стриминг); для Dolby/DTS не действует</div>
            </div>
            <div className='grid grid-cols-4 gap-1'>
              {MDAX.map((o) => {
                const active = st?.mdax === o.value
                return (
                  <Button
                    key={o.value}
                    size='sm'
                    variant={active ? 'default' : 'outline'}
                    className='h-10 min-w-0 px-1 text-xs'
                    aria-pressed={active}
                    disabled={disabled || set.isPending || st?.mdax == null}
                    onClick={() => {
                      if (active) return
                      buzz()
                      set.mutate({ key: 'mdax', value: o.value })
                    }}
                    style={touch}
                  >
                    {o.label}
                  </Button>
                )
              })}
            </div>
          </div>
          {direct && note('В режиме Direct M-DAX не действует.', true)}
          {row('delay')}
          {note(st?.lipSync ? 'Автосинхронизация (Auto Lip Sync) включена — задержка не больше 100 мс.' : 'При включённой автосинхронизации (Auto Lip Sync) ресивер ограничивает задержку 100 мс.')}
        </div>
      </div>
    </div>
  )
}
