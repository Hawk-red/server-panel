// Простые пульты (Samsung, UGOOS) на движке раскладки «Пульта»: кнопки раскладки (layouts.ts) — элементы, ряды —
// блоки. Панели «123» и «Подробнее» на планшете не нужны как всплывашки — места хватает, они стали обычными блоками.
// Кнопка — тот же Key простого пульта: команда из привязок устройства, автоповтор, «Настроить пульт» (внизу).
// id элемента — «устройство.id кнопки» (у UGOOS есть и tv.power, и ugoos.power).
import { useState } from 'react'
import type { PadBlockDef, PadDef, PadItemDef } from '@/lib/pad'
import { cn } from '@/lib/utils'
import { PadPage, type PadRender } from '@/components/pad/pad-page'
import { CommandPicker, ConfigureBar } from '@/features/receiver/remote-tab'
import type { Devices } from './devices'
import { isPanelKey, SAMSUNG, UGOOS, type CmdKey, type Dpad, type RemoteDevice, type RemoteLayout, type Row } from './layouts'
import { DpadCircle, Key, type Ctx } from './simple-remote'

export const DPAD_ITEM = 'dpad'
export const keyItemId = (k: CmdKey) => `${k.device}.${k.id}`

/** Блок пульта: обычное описание блока + какие кнопки в нём по умолчанию (id элементов) */
export type RemoteBlockDef = PadBlockDef & { keys: string[] }
export type RemotePadSpec = { page: string; layout: RemoteLayout; blocks: RemoteBlockDef[]; narrow: string[] }

const rowKeys = (r: Row): CmdKey[] =>
  r.kind === 'dpad' ? [r.pad.up, r.pad.down, r.pad.left, r.pad.right, r.pad.ok, ...(r.left?.rocker ?? []), ...(r.right ?? []), ...(r.corners ?? [])] : r.keys.filter((k): k is CmdKey => !isPanelKey(k))

/** Все кнопки раскладки (ряды и панели) по id элемента; стрелки и OK крестовины — внутри элемента «Крестовина» */
export function remoteKeys(layout: RemoteLayout): { keys: Map<string, CmdKey>; dpad: Dpad | null } {
  const keys = new Map<string, CmdKey>()
  let dpad: Dpad | null = null
  for (const row of [...layout.rows, ...layout.panels.flatMap((p) => p.rows)]) {
    if (row.kind === 'dpad') dpad = row.pad
    const inPad = row.kind === 'dpad' ? new Set([row.pad.up, row.pad.down, row.pad.left, row.pad.right, row.pad.ok]) : new Set<CmdKey>()
    for (const k of rowKeys(row)) if (!inPad.has(k)) keys.set(keyItemId(k), k)
  }
  return { keys, dpad }
}

export function remotePadDef(spec: RemotePadSpec): PadDef {
  const { keys } = remoteKeys(spec.layout)
  const items: PadItemDef[] = spec.blocks.flatMap((b) =>
    b.keys.map((id): PadItemDef => {
      if (id === DPAD_ITEM) return { id, title: 'Крестовина', home: b.id, size: { w: 3, h: 3 }, canLabel: false, canColor: false }
      const k = keys.get(id)
      if (!k) throw new Error(`${spec.page}: нет кнопки ${id} в раскладке ${spec.layout.id}`)
      return { id, title: k.label, home: b.id, size: { w: 1, h: 1 }, canColor: false }
    }),
  )
  return { page: spec.page, blocks: spec.blocks.map(({ keys: _k, ...b }) => b), items, narrow: spec.narrow }
}

/** Вкладка-пульт: блоки кнопок, статус устройства — в заголовке блока «Крестовина», «Настроить пульт» — внизу */
export function RemotePad({ spec, devices, status }: { spec: RemotePadSpec; devices: Devices; status?: React.ReactNode }) {
  const [configure, setConfigure] = useState(false)
  const [picking, setPicking] = useState<{ device: RemoteDevice; id: string } | null>(null)
  const { keys, dpad } = remoteKeys(spec.layout)
  const def = remotePadDef(spec)
  const ctx: Ctx = { devices, configure, onPick: (device, id) => setPicking({ device, id }), onOpen: () => {} }
  const used = spec.layout.devices.map((d) => devices[d])
  const pickApi = picking ? devices[picking.device] : undefined

  const render: PadRender = (item, c) => {
    if (item.id === DPAD_ITEM)
      return dpad ? (
        <div className='flex size-full items-center justify-center [container-type:size]'>
          <DpadCircle pad={dpad} ctx={ctx} size={c.narrow ? 220 : 'min(100cqw, 100cqh)'} />
        </div>
      ) : null
    const k = keys.get(item.id)
    if (!k) return null
    const text = !k.icon && (k.text ?? k.label).length > 3
    return (
      <Key k={c.icon ? { ...k, icon: c.icon } : k} ctx={ctx} className={cn('size-full min-h-11 rounded-2xl', text ? 'text-sm' : 'text-lg')}>
        {c.label ? <span className='px-1 text-center text-sm leading-tight font-semibold'>{c.label}</span> : undefined}
      </Key>
    )
  }
  return (
    <div data-remote-pad={spec.layout.id}>
      <PadPage
        def={def}
        render={render}
        renderTitle={(b) => (b.id === 'nav' && status ? status : b.title)}
        footer={<ConfigureBar configure={configure} onChange={setConfigure} disabled={used.some((a) => !a?.cfg)} error={used.some((a) => a?.isError)} />}
      />
      {pickApi?.cfg && (
        <CommandPicker
          button={picking?.id ?? null}
          cfg={pickApi.cfg}
          onClose={() => setPicking(null)}
          onChoose={(v) => {
            const p = picking
            setPicking(null)
            if (p) devices[p.device]?.save({ button: p.id, command: v })
          }}
        />
      )}
    </div>
  )
}

// ——— Раскладки по умолчанию (широкий экран: 12 колонок × 21 ряд — iPad без прокрутки) ———

const sq = (id: string, title: string, cols: number, wide: RemoteBlockDef['wide'], mid: RemoteBlockDef['mid'], keys: string[]): RemoteBlockDef => ({ id, title, cols, cell: 64, square: true, wide, mid, keys })

export const SAMSUNG_PAD: RemotePadSpec = {
  page: 'samsung',
  layout: SAMSUNG,
  blocks: [
    sq('top', 'Основные', 3, { x: 0, y: 0, w: 4, h: 11 }, { w: 3, h: 11 }, ['tv.source', 'tv.power', 'tv.menu', 'tv.return', 'tv.home', 'tv.info', 'tv.apps']),
    sq('nav', 'Крестовина', 4, { x: 4, y: 0, w: 5, h: 11 }, { w: 5, h: 11 }, [DPAD_ITEM, 'tv.vol-up', 'tv.vol-down', 'tv.mute']),
    sq('digits', 'Цифры', 3, { x: 9, y: 0, w: 3, h: 11 }, { w: 3, h: 10 }, ['tv.num-1', 'tv.num-2', 'tv.num-3', 'tv.num-4', 'tv.num-5', 'tv.num-6', 'tv.num-7', 'tv.num-8', 'tv.num-9', 'tv.ttx', 'tv.num-0', 'tv.prech']),
    sq('play', 'Воспроизведение', 4, { x: 0, y: 11, w: 5, h: 10 }, { w: 5, h: 8 }, ['tv.rew', 'tv.play', 'tv.ff', 'tv.pause', 'tv.prev', 'tv.stop', 'tv.next']),
    {
      id: 'more',
      title: 'Подробнее',
      cols: 4,
      cell: 44,
      stretch: true,
      wide: { x: 5, y: 11, w: 7, h: 10 },
      mid: { w: 8, h: 8 },
      keys: ['tv.p-up', 'tv.p-down', 'tv.ch-list', 'tv.guide', 'tv.tools', 'tv.exit', 'tv.content', 'tv.psize', 'tv.ad', 'tv.color-a', 'tv.color-b', 'tv.color-c', 'tv.color-d'],
    },
  ],
  narrow: ['top', 'nav', 'play', 'digits', 'more'],
}

export const UGOOS_PAD: RemotePadSpec = {
  page: 'ugoos',
  layout: UGOOS,
  blocks: [
    sq('nav', 'Крестовина', 3, { x: 0, y: 0, w: 7, h: 21 }, { w: 5, h: 14 }, [DPAD_ITEM]),
    sq('btns', 'Кнопки', 3, { x: 7, y: 0, w: 5, h: 12 }, { w: 3, h: 10 }, ['tv.power', 'ugoos.power', 'ugoos.back', 'ugoos.home', 'ugoos.menu']),
    sq('vol', 'Громкость (Marantz)', 3, { x: 7, y: 12, w: 5, h: 9 }, { w: 8, h: 6 }, ['receiver.vol-up', 'receiver.vol-down', 'receiver.mute']),
  ],
  narrow: ['nav', 'btns', 'vol'],
}
