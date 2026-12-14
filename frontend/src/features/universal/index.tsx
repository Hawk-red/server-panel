import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { bumpVolume } from '@/lib/receiver-remote'
import { controlStateOf, performToggle, runScene, type ControlState, type SmartHomeData, type ToggleResult } from '@/lib/smarthome'
import { stripView, uniRepeatable, uniStatus, uniSwitchState, UNI_COLUMNS, UNI_COLUMN_TITLE, upsertButton, type DeviceState, type UniButton, type UniButtonView, type UniColumn, type UniData } from '@/lib/universal-pad'
import { PadPage, type PadRender } from '@/components/pad/pad-page'
import { PadTile } from '@/components/pad/pad-tile'
import { SCENE_ICON } from '@/features/smarthome/scene-style'
import { useReceiver } from '@/features/receiver/use-receiver'
import { useTvPress, useTvStatus } from '@/features/tv-remote/use-tv'
import { AddDialog, TileDialog } from './dialogs'
import { useLedPad } from './led-pad'
import { useVolumePad } from './volume-pad'
import { findUniButton, UNI_EXTRA, universalDef } from './universal-layout'

const errText = (e: unknown, fallback: string) => ((e instanceof AxiosError ? (e.response?.data as { message?: string } | undefined)?.message : null) ?? fallback)

/** Состав плиток с сервера (universal.remote.tv и universal.remote.receiver): каждый столбец сохраняется целиком */
function useUniversal() {
  const qc = useQueryClient()
  const key = ['universal-remote']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<UniData>('/universal/remote')).data, staleTime: 60_000 })
  const put = useMutation({
    mutationFn: async (v: { column: UniColumn; buttons: UniButton[] }) => (await api.put<UniData>(`/universal/remote/${v.column}`, { buttons: v.buttons })).data,
    onSuccess: (d) => qc.setQueryData(key, d),
    onError: (e) => toast.error(errText(e, 'Не удалось сохранить пульт')),
  })
  const reset = useMutation({
    mutationFn: async (column: UniColumn) => (await api.post<UniData>(`/universal/remote/${column}/reset`)).data,
    onSuccess: (d, column) => {
      qc.setQueryData(key, d)
      toast.success(`Набор кнопок «${UNI_COLUMN_TITLE[column]}» возвращён к начальному`)
    },
    onError: (e) => toast.error(errText(e, 'Не удалось сбросить')),
  })
  return { data: q.data, isError: q.isError, save: put.mutate, pending: put.isPending, reset: reset.mutate }
}

/** Живые состояния выключателей: тот же запрос и тот же опрос (3 с), что и на странице «Умный дом» */
function useSwitches(entityIds: string[]) {
  const qc = useQueryClient()
  const key = ['smarthome']
  const q = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<SmartHomeData>('/smarthome/devices')).data,
    refetchInterval: 3000,
    enabled: entityIds.length > 0,
  })
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())

  const states: Record<string, ControlState> = {}
  for (const id of entityIds) {
    const st = controlStateOf(q.data, id)
    if (st) states[id] = st
  }

  // Оптимистичное переключение общей функцией «Умного дома»: ответ сервера подставляется сразу, при ошибке — откат
  const toggle = async (entityId: string, label: string) => {
    if (busy.has(entityId)) return
    setBusy((b) => new Set([...b, entityId]))
    try {
      await performToggle(
        {
          get: () => qc.getQueryData<SmartHomeData>(key),
          set: (d) => qc.setQueryData(key, d),
          post: async (id, action) => (await api.post<ToggleResult>('/smarthome/ha/toggle', { entity_id: id, action })).data,
        },
        entityId,
        controlStateOf(qc.getQueryData<SmartHomeData>(key), entityId) !== 'on',
      )
    } catch (e) {
      toast.error(errText(e, `Не удалось переключить «${label}»`))
    } finally {
      setBusy((b) => new Set([...b].filter((x) => x !== entityId)))
    }
  }
  return { states, busy, toggle }
}

const COLUMN_OF_BLOCK: Record<string, UniColumn> = { tv: 'tv', rx: 'receiver', sw: 'switches' }

/** Вкладка «Универсальный»: блоки TV, MARANTZ, Выключатели, LED, капсула громкости (Deye и TOWER — свои вкладки) — на движке раскладки «Пульта»
 *  (components/pad): владелец сам переставляет блоки и плитки, меняет подписи, цвета, размеры, прячет лишнее */
export function UniversalTab() {
  const { data, save, pending } = useUniversal()
  const { q: receiver, send, patch } = useReceiver()
  const tv = useTvStatus()
  const tvPress = useTvPress(tv.data)
  const switchIds = UNI_COLUMNS.flatMap((c) => data?.columns?.[c]?.buttons ?? [])
    .filter((b) => b.source === 'switch' && b.resolved)
    .map((b) => b.resolved as string)
  const sw = useSwitches(switchIds)
  const st: DeviceState = { receiver: receiver.data, tv: tv.data, switches: sw.states }
  const led = useLedPad()
  const vol = useVolumePad()
  const [adding, setAdding] = useState<{ column: UniColumn } | null>(null)
  const [editTile, setEditTile] = useState<{ column: UniColumn; b: UniButton } | null>(null)

  const press = (b: UniButtonView) => {
    if (!b.resolved) return
    if (b.source === 'receiver') {
      if (b.resolved === 'MVUP' || b.resolved === 'MVDOWN') patch((s) => bumpVolume(s, b.resolved as 'MVUP' | 'MVDOWN'))
      void send(b.resolved, { quiet: uniRepeatable(b) })
      return
    }
    if (b.source === 'tv') return void tvPress(b.id, b.resolved)
    if (b.source === 'switch') return void sw.toggle(b.resolved, b.label)
    void runScene((id) => api.post('/smarthome/ha/scene', { entity_id: id }), b.resolved, (e) => errText(e, 'Не удалось запустить сцену')).then((r) =>
      r.ok ? toast.success(`Сцена «${b.label}» запущена`) : toast.error(r.message),
    )
  }

  // порядок расширений = порядок укладки блоков на средней ширине: громкость рядом с выключателями, LED под ними
  const ledKey = led.ext.items.map((i) => i.id).join(',')
  const volKey = vol.ext.items.map((i) => i.id).join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- состав элементов меняется только с видом LED, порядком цветов и раскладкой капсулы
  const def = useMemo(() => universalDef(data, [vol.ext, led.ext]), [data, ledKey, volKey])
  const rx = receiver.data
  const render: PadRender = (item, ctx) => {
    const own = led.render(item, ctx)
    if (own !== undefined) return own
    const mine = vol.render(item, ctx)
    if (mine !== undefined) return mine
    const extra = UNI_EXTRA.find((x) => x.id === item.id)
    if (extra)
      return (
        <PadTile
          dataId={item.id}
          label={ctx.label ?? extra.title}
          icon={Sparkles}
          color={ctx.color ?? 'cyan'}
          span={ctx.span}
          cell={ctx.cell}
          active={rx?.mode === extra.command.slice(2)}
          title={`${extra.title} — режим звука ресивера (${extra.command})`}
          onPress={() => void send(extra.command)}
        />
      )
    const found = findUniButton(data, item.id)
    if (!found) return null
    const { b } = found
    const status = uniStatus(b, st)
    const swState = b.source === 'switch' ? uniSwitchState(b, st) : null
    const active = b.source === 'receiver' && Boolean(b.resolved) && rx?.power === 'ON' && (b.resolved === `SI${rx?.input?.code}` || b.resolved === `MS${rx?.mode}`)
    return (
      <PadTile
        dataId={item.id}
        label={ctx.label ?? b.label}
        icon={SCENE_ICON[b.icon]}
        color={ctx.color ?? b.color}
        span={ctx.span}
        cell={ctx.cell}
        on={swState ? swState === 'on' : undefined}
        active={active}
        busy={Boolean(b.resolved && sw.busy.has(b.resolved))}
        disabled={!status.enabled}
        repeat={uniRepeatable(b)}
        title={status.enabled ? `${b.label} — ${b.title}` : `${b.label} — ${status.reason}`}
        onPress={() => press(b)}
      />
    )
  }

  const column = (blockId: string) => COLUMN_OF_BLOCK[blockId]
  return (
    <>
      <PadPage
        def={def}
        render={render}
        bareBlocks={vol.bare}
        renderTitle={(b) => led.renderTitle(b) ?? b.title}
        renderTools={(b) => led.renderTools(b) ?? vol.renderTools(b)}
        blockActions={(blk) => {
          const c = column(blk.id)
          if (!c || !data) return []
          return [
            { label: `Добавить кнопку «${UNI_COLUMN_TITLE[c]}»`, onSelect: () => setAdding({ column: c }) },
          ]
        }}
      />
      {adding && data && (
        <AddDialog
          catalog={data.catalog}
          defaultSource={adding.column === 'switches' ? 'switch' : adding.column}
          taken={data.columns[adding.column].buttons}
          onClose={() => setAdding(null)}
          onPick={(b) => {
            setEditTile({ column: adding.column, b })
            setAdding(null)
          }}
        />
      )}
      {editTile && data && (
        <TileDialog
          b={editTile.b}
          title='Новая кнопка'
          pending={pending}
          onSave={(v) => {
            save({ column: editTile.column, buttons: upsertButton(data.columns[editTile.column].buttons.map(stripView), v) })
            setEditTile(null)
            toast.success(`Кнопка «${v.label}» добавлена в блок «${UNI_COLUMN_TITLE[editTile.column]}»`)
          }}
          onClose={() => setEditTile(null)}
        />
      )}
    </>
  )
}
