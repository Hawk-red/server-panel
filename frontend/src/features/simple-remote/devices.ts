// Адаптеры устройств для простого пульта: у каждого — привязки кнопок с сервера (useBindings, они же «Настроить
// пульт»), сохранение привязки, нажатие и правило автоповтора при удержании. Транспорт не меняется: ТВ — /api/tv/key
// (через Home Assistant, а питание выключенного ТВ — сцена scene.tv_on, см. useTvPress), ресивер — telnet через
// /api/receiver/command, UGOOS — ADB через /api/ugoos/key.
import { useCallback } from 'react'
import { bumpVolume } from '@/lib/receiver-remote'
import { isRepeatable, type RemoteConfig } from '@/lib/receiver-pad'
import { isTvRepeatable, type TvStatus } from '@/lib/tv-pad'
import { isUgoosRepeatable } from '@/lib/ugoos-pad'
import { useBindings } from '@/features/receiver/use-bindings'
import { useReceiver } from '@/features/receiver/use-receiver'
import { useTvPress } from '@/features/tv-remote/use-tv'
import { useUgoosPress } from '@/features/ugoos/use-ugoos'
import type { RemoteDevice } from './layouts'

export type DeviceApi = {
  cfg: RemoteConfig | undefined
  isError: boolean
  save: (v: { button: string; command: string | null }) => void
  press: (id: string, cmd: string) => void
  repeatable: (cmd: string | null) => boolean
}
export type Devices = Partial<Record<RemoteDevice, DeviceApi>>

export function useTvDevice(st: TvStatus | undefined): DeviceApi {
  const { cfg, isError, save } = useBindings('/tv')
  const press = useTvPress(st)
  return { cfg, isError, save, press: (id, cmd) => void press(id, cmd), repeatable: isTvRepeatable }
}

/** Громкость — сразу в кэш (bumpVolume), чтобы цифра на «Громкости» не ждала ответа ресивера; повторяемые команды
 *  и навигация по меню (MN…) — тихо, без тоста на каждое нажатие (как было у пульта RC042SR) */
export function useReceiverDevice(): DeviceApi {
  const { cfg, isError, save } = useBindings('/receiver')
  const { send, patch } = useReceiver()
  const press = useCallback(
    (_id: string, cmd: string) => {
      if (cmd === 'MVUP' || cmd === 'MVDOWN') patch((s) => bumpVolume(s, cmd))
      void send(cmd, { quiet: isRepeatable(cmd) || /^(MN|TPAN)/.test(cmd) })
    },
    [send, patch],
  )
  return { cfg, isError, save, press, repeatable: isRepeatable }
}

export function useUgoosDevice(): DeviceApi {
  const { cfg, isError, save } = useBindings('/ugoos')
  const press = useUgoosPress()
  return { cfg, isError, save, press: (id, cmd) => void press(id, cmd), repeatable: isUgoosRepeatable }
}
