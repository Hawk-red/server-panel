// Данные регулятора громкости: скин с сервера (receiver.volumeSkin) и отправка абсолютной громкости
// (POST /receiver/volume, один запрос в полёте, только последнее значение). Все защиты — на сервере.
import { useCallback, useRef } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import { createLatestSender, parseVolumeSkin, type LatestSender, type VolumeSkin } from '@/lib/volume-drag'
import { layoutOf, type VolumeBlockId, type VolumeBlockLayout, type VolumeLayoutMap } from '@/lib/volume-layout'
import { errInfo } from '../use-receiver'

export type VolumeReply = { from: number; volume: number; target: number; clamped: boolean; maxVolume: number }
type SkinReply = { skin: string; skins: string[] }

const SKIN_KEY = ['receiver-volume-skin']
const CHECK_AFTER_MS = 1200 // после протяжки сверяем состояние с реальным
const TOAST_GAP_MS = 3000 // об ошибках связи — не чаще раза в 3 с (при протяжке запросов много)

/** Выбранный скин регулятора (общий для всех устройств) */
export function useVolumeSkin() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: SKIN_KEY, queryFn: async () => (await api.get<SkinReply>('/receiver/volume/skin')).data, staleTime: 300_000 })
  const put = useMutation({
    mutationFn: async (skin: VolumeSkin) => (await api.put<SkinReply>('/receiver/volume/skin', { skin })).data,
    onMutate: (skin) => void qc.setQueryData<SkinReply>(SKIN_KEY, (old) => (old ? { ...old, skin } : old)),
    onSuccess: (d) => void qc.setQueryData(SKIN_KEY, d),
    onError: () => {
      toast.error('Не удалось сохранить вид регулятора')
      void qc.invalidateQueries({ queryKey: SKIN_KEY })
    },
  })
  return { skin: parseVolumeSkin(q.data?.skin), setSkin: put.mutate }
}

/** Отправщик громкости: пока ответ не пришёл, новое значение заменяет отложенное; финальное — со сверкой состояния */
function makeVolumeSender(qc: QueryClient): LatestSender {
  let check: ReturnType<typeof setTimeout> | null = null
  let toastAt = 0
  return createLatestSender(async (value, final) => {
    try {
      const r = (await api.post<VolumeReply>('/receiver/volume', { value })).data
      // Во время протяжки капсула уже показывает своё оптимистичное значение (drag в volume-knob.tsx), эхо с сервера
      // ей не нужно. Если писать его в общий кэш ['receiver'] на КАЖДЫЙ промежуточный ответ (а не только в конце),
      // это на каждый кадр протяжки перерисовывает весь остальной запрос — включая тяжёлые блоки TV/Marantz на
      // вкладке UNIVERSAL, которые читают тот же ['receiver'] — и этот лишний рендер давал дёрганье/рывки при
      // протяжке. Пишем в общий кэш только по финальному значению (отпускание пальца).
      if (final) {
        qc.setQueryData<ReceiverFullState>(['receiver'], (s) => (s ? { ...s, volume: r.volume, volumeDb: r.volume - 80 } : s))
        if (check) clearTimeout(check)
        check = setTimeout(() => void qc.invalidateQueries({ queryKey: ['receiver'] }), CHECK_AFTER_MS)
      }
    } catch (e) {
      const i = errInfo(e)
      if (i.status !== 429 && Date.now() - toastAt > TOAST_GAP_MS) {
        toastAt = Date.now()
        toast.error(i.message)
      }
      void qc.invalidateQueries({ queryKey: ['receiver'] })
    }
  })
}

export function useVolumeSend() {
  const qc = useQueryClient()
  const box = useRef<LatestSender | null>(null)
  if (box.current == null) box.current = makeVolumeSender(qc)
  return useCallback((value: number, final: boolean) => box.current?.push(value, final), [])
}

const LAYOUT_KEY = ['receiver-volume-layout']

/** Свободная раскладка карточки «Громкость» (receiver.volumeLayout, см. volume-canvas.tsx) — та же схема
 *  GET/PUT одного блока, что у led.view: сервер мёрджит присланный блок в общую карту и отдаёт её целиком,
 *  поэтому кэш просто подменяется ответом, без ручного мерджа на фронте (см. onSuccess ниже) */
export function useVolumeLayout() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: LAYOUT_KEY, queryFn: async () => (await api.get<VolumeLayoutMap>('/receiver/volume/layout')).data, staleTime: 60_000 })
  const put = useMutation({
    mutationFn: async (v: { id: VolumeBlockId; block: VolumeBlockLayout }) => (await api.put<VolumeLayoutMap>(`/receiver/volume/layout/${v.id}`, v.block)).data,
    onSuccess: (d) => qc.setQueryData(LAYOUT_KEY, d),
    // Диагностика бага «тост при перетаскивании блока, но после F5 позиция не сохранилась» — временный
    // подробный лог (убрать, когда причина подтвердится и починится): нужно увидеть РЕАЛЬНЫЙ код/тело ответа
    // сервера, а не гадать. error?.response — это AxiosError; variables — что именно ушло в этом конкретном PUT
    onError: (error: unknown, variables) => {
      const ax = error as { response?: { status?: number; data?: unknown }; message?: string }
      console.error('[receiver.volumeLayout] PUT не удался', { variables, status: ax?.response?.status, data: ax?.response?.data, error })
      toast.error('Не удалось сохранить расположение')
    },
  })
  const reset = useMutation({
    mutationFn: async () => (await api.delete<VolumeLayoutMap>('/receiver/volume/layout')).data,
    onSuccess: (d) => qc.setQueryData(LAYOUT_KEY, d),
    onError: () => toast.error('Не удалось сбросить расположение'),
  })
  const map = q.data ?? {}
  return {
    /** вся сохранённая карта (для переноса порядка и цветов в элементы блока «Громкость» на UNIVERSAL) */
    map,
    loaded: q.isSuccess || q.isError,
    layoutOf: (id: VolumeBlockId) => layoutOf(map, id),
    // mutateAsync — вызывающая сторона (volume-canvas.tsx) ждёт подтверждения с сервера, прежде чем снять
    // свой локальный оверлей позиции во время протяжки (иначе между снятием оверлея и приходом ответа
    // карточка на кадр прыгнет к ещё старой позиции из кэша)
    save: (id: VolumeBlockId, block: VolumeBlockLayout) => put.mutateAsync({ id, block }),
    pending: put.isPending,
    reset: reset.mutate,
  }
}

/** Почему регулятор серый */
export function offReason(st: ReceiverFullState | undefined, error: boolean): string | null {
  if (error || !st) return 'Нет связи с ресивером'
  if (st.power !== 'ON') return 'Ресивер выключен — громкость недоступна'
  if (st.volume === null) return 'Ресивер пока не сообщил громкость'
  return null
}
