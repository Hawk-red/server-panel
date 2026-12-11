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
export const LEVELS: { key: LevelKey; title: string; hint: string; min: number; max: number; step: number; unit: 'дБ' | 'мс' }[] = [
  { key: 'dialog', title: 'Громкость диалогов', hint: 'Dialog Level: уровень центрального канала, где голоса', min: -12, max: 12, step: 0.5, unit: 'дБ' },
  { key: 'sub', title: 'Уровень сабвуфера', hint: 'Subwoofer Level', min: -12, max: 12, step: 0.5, unit: 'дБ' },
  { key: 'bass', title: 'Басы', hint: 'Tone: низкие частоты', min: -6, max: 6, step: 1, unit: 'дБ' },
  { key: 'treble', title: 'Высокие', hint: 'Tone: высокие частоты', min: -6, max: 6, step: 1, unit: 'дБ' },
  { key: 'delay', title: 'Задержка звука', hint: 'Audio Delay: сдвиг звука относительно картинки', min: 0, max: 200, step: 10, unit: 'мс' },
]
const MDAX = [
  { value: 'OFF', label: 'Выкл' },
  { value: 'LOW', label: 'Слабо' },
  { value: 'MED', label: 'Средне' },
  { value: 'HI', label: 'Сильно' },
]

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

  const bump = (l: (typeof LEVELS)[number], dir: 1 | -1) => {
    const cur = draft[l.key] ?? st?.[l.key]
    if (cur == null) return
    const next = stepLevel(cur, dir, l)
    if (next === cur) return
    buzz()
    setDraft((d) => ({ ...d, [l.key]: next }))
    clearTimeout(timers.current[l.key])
    timers.current[l.key] = setTimeout(() => {
      if (next !== st?.[l.key]) set.mutate({ key: l.key, value: String(next) })
      else setDraft((d) => ({ ...d, [l.key]: undefined }))
    }, COMMIT_MS)
  }

  const toneOff = st?.tone != null && st.tone !== 'ON'
  return (
    <div className='flex flex-col gap-3'>
      {LEVELS.map((l) => {
        const shown = draft[l.key] ?? st?.[l.key] ?? null
        const sending = set.isPending && set.variables?.key === l.key && draft[l.key] === Number(set.variables.value)
        const off = disabled || shown === null
        return (
          <div key={l.key} className='flex items-center gap-2'>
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
            <Button variant='outline' size='icon' className='size-11 shrink-0 rounded-xl' aria-label={`${l.title}: больше`} disabled={off || shown >= l.max} onClick={() => bump(l, 1)} style={touch}>
              <Plus />
            </Button>
          </div>
        )
      })}
      {toneOff && <p className='text-xs text-muted-foreground'>Басы и высокие слышны, только когда тембр включён (Tone Defeat: «Вкл» в блоке «Звук и настройки»).</p>}
      <div className='space-y-2'>
        <div>
          <div className='text-sm'>M-DAX</div>
          <div className='text-xs text-muted-foreground'>улучшение сжатого звука (MP3, стриминг)</div>
        </div>
        <div className='grid grid-cols-4 gap-1'>
          {MDAX.map((o) => {
            const active = st?.mdax === o.value
            return (
              <Button
                key={o.value}
                size='sm'
                variant={active ? 'default' : 'outline'}
                className={cn('h-10 min-w-0 px-1 text-xs')}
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
    </div>
  )
}
