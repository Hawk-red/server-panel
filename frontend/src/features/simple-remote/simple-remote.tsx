import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { commandTitle, isCustom } from '@/lib/receiver-pad'
import { useFitHeight } from '@/lib/use-fit-height'
import { CommandPicker, ConfigureBar } from '@/features/receiver/remote-tab'
import { buzz, useHoldButton } from '@/features/receiver/use-hold'
import type { Devices } from './devices'
import { isPanelKey, type CmdKey, type Dpad, type RemoteDevice, type RemoteKey, type RemoteLayout, type Row } from './layouts'

// Простой пульт в стиле Smart Life — один компонент на два устройства (Samsung, UGOOS; у Marantz пульта нет — вкладка из блоков управления), раскладки — данные
// в layouts.ts. Заменил «реалистичные» экранные копии пультов (AA59-00602A, RC042SR, UR02 — остались в git): владелец
// привык к своим самодельным ИК-пультам в Smart Life, а не к картинкам оригиналов. Вид всегда тёмный (как в
// приложении), независимо от темы панели.

// Ширина «чертежа» пульта, px: всё внутри размечено под неё, а на экран пульт вписывается масштабом (FitBox)
const DESIGN_W = 360
// На десктопе пульт не раздуваем больше этого — «разумная ширина» (~450 px)
const MAX_SCALE = 1.25

const KEY_BASE =
  'relative flex select-none items-center justify-center text-zinc-100 transition-[transform,background-color] duration-75 ' +
  'active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400'
const SOLID = 'bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-600 shadow-[0_1px_0_rgba(255,255,255,.06)_inset,0_2px_6px_rgba(0,0,0,.45)]'
const TONE: Record<NonNullable<CmdKey['tone']>, string> = {
  power: '',
  red: 'bg-red-600 hover:bg-red-500 active:bg-red-700',
  green: 'bg-green-600 hover:bg-green-500 active:bg-green-700',
  yellow: 'bg-yellow-400 text-zinc-900 hover:bg-yellow-300 active:bg-yellow-500',
  blue: 'bg-blue-600 hover:bg-blue-500 active:bg-blue-700',
}

export type Ctx = { devices: Devices; configure: boolean; onPick: (device: RemoteDevice, id: string) => void; onOpen: (panel: string) => void }

/** Одна кнопка: команда — из привязок своего устройства (как у прежних пультов: «Настроить пульт» перевешивает её).
 *  Повторяемые команды (громкость, стрелки) — автоповтор при удержании; без команды — кнопка приглушена */
export function Key({ k, ctx, className, variant = 'solid', children }: { k: RemoteKey; ctx: Ctx; className?: string; variant?: 'solid' | 'ghost'; children?: React.ReactNode }) {
  const panel = isPanelKey(k)
  const api = panel ? undefined : ctx.devices[k.device]
  const cmd = panel || !api?.cfg ? null : (api.cfg.bindings[k.id] ?? null)
  const enabled = panel || cmd !== null
  const repeat = !panel && !ctx.configure && enabled && (api?.repeatable(cmd) ?? false)
  const fire = () => {
    if (!panel && cmd) api?.press(k.id, cmd)
  }
  const hold = useHoldButton(fire)
  const custom = !panel && api?.cfg ? isCustom(api.cfg, k.id) : false
  const title = panel ? k.label : ctx.configure ? `${k.label}: ${api?.cfg ? commandTitle(api.cfg, cmd) : '…'}` : enabled ? k.label : `${k.label} — команда не назначена`
  const Icon = k.icon
  const tone = !panel ? k.tone : undefined
  return (
    <button
      type='button'
      data-key={panel ? undefined : k.id}
      data-hold={repeat || undefined}
      data-device={panel ? undefined : k.device}
      data-command={panel ? undefined : (cmd ?? '')}
      data-panel={panel ? k.open : undefined}
      aria-label={k.label}
      aria-disabled={!enabled && !ctx.configure}
      title={title}
      className={cn(
        KEY_BASE,
        variant === 'solid' && (tone && tone !== 'power' ? TONE[tone] : SOLID),
        variant === 'ghost' && 'bg-transparent hover:bg-white/5 active:bg-white/10',
        !enabled && !ctx.configure && 'cursor-not-allowed opacity-40',
        ctx.configure && !panel && 'outline-dashed outline-2 outline-offset-2 outline-sky-400/80',
        className,
      )}
      style={{ touchAction: 'manipulation' }}
      {...(repeat ? hold : {})}
      onClick={
        repeat
          ? undefined
          : () => {
              if (panel) return ctx.onOpen(k.open)
              if (ctx.configure) return ctx.onPick(k.device, k.id)
              if (!enabled) return
              buzz()
              fire()
            }
      }
    >
      {children ?? (Icon ? <Icon className={cn('size-6', tone === 'power' && 'text-red-500')} aria-hidden /> : <span className='font-semibold'>{k.text ?? k.label}</span>)}
      {ctx.configure && custom && <span aria-hidden className='absolute -top-1 -right-1 size-2.5 rounded-full bg-amber-400 ring-2 ring-zinc-950' />}
    </button>
  )
}

const Caption = ({ children }: { children: React.ReactNode }) => <div className='mb-1.5 text-center text-[10px] font-semibold tracking-[0.14em] text-zinc-500 uppercase'>{children}</div>

/** Круглый D-pad: стрелки — «лепестки» внутри круга, OK — круг в центре */
export function DpadCircle({ pad, ctx, size }: { pad: Dpad; ctx: Ctx; size: number | string }) {
  return (
    <div className={cn('relative shrink-0 rounded-full', SOLID)} style={{ width: size, height: size }}>
      <Key k={pad.up} ctx={ctx} variant='ghost' className='absolute top-1 left-1/2 h-[28%] w-[38%] -translate-x-1/2 rounded-t-full' />
      <Key k={pad.down} ctx={ctx} variant='ghost' className='absolute bottom-1 left-1/2 h-[28%] w-[38%] -translate-x-1/2 rounded-b-full' />
      <Key k={pad.left} ctx={ctx} variant='ghost' className='absolute top-1/2 left-1 h-[38%] w-[28%] -translate-y-1/2 rounded-l-full' />
      <Key k={pad.right} ctx={ctx} variant='ghost' className='absolute top-1/2 right-1 h-[38%] w-[28%] -translate-y-1/2 rounded-r-full' />
      <Key k={pad.ok} ctx={ctx} className='absolute top-1/2 left-1/2 size-[40%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-700 text-lg hover:bg-zinc-600' />
    </div>
  )
}

function RowView({ row, ctx }: { row: Row; ctx: Ctx }) {
  if (row.kind === 'dpad') {
    const size = row.size === 'lg' ? 244 : 196
    if (row.corners) {
      // кнопки по углам квадрата вокруг круга (сейчас ни одна раскладка их не использует)
      const box = size + 76
      const corner = 'absolute size-12 rounded-full text-[10px] tracking-tight'
      return (
        <div className='relative mx-auto' style={{ width: box, height: box }}>
          <div className='absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'>
            <DpadCircle pad={row.pad} ctx={ctx} size={size} />
          </div>
          <Key k={row.corners[0]} ctx={ctx} className={cn(corner, 'top-0 left-0')} />
          <Key k={row.corners[1]} ctx={ctx} className={cn(corner, 'top-0 right-0')} />
          <Key k={row.corners[2]} ctx={ctx} className={cn(corner, 'bottom-0 left-0')} />
          <Key k={row.corners[3]} ctx={ctx} className={cn(corner, 'right-0 bottom-0')} />
        </div>
      )
    }
    return (
      <div className='flex items-center justify-between'>
        {row.left ? (
          // качель громкости: + сверху, − снизу, в одной вертикальной «таблетке»
          <div className={cn('flex h-[150px] w-14 flex-col items-center justify-between rounded-full py-1', SOLID)}>
            <Key k={row.left.rocker[0]} ctx={ctx} variant='ghost' className='size-12 rounded-full' />
            <span className='text-[10px] font-semibold tracking-widest text-zinc-500'>VOL</span>
            <Key k={row.left.rocker[1]} ctx={ctx} variant='ghost' className='size-12 rounded-full' />
          </div>
        ) : (
          <span />
        )}
        <DpadCircle pad={row.pad} ctx={ctx} size={size} />
        {row.right ? (
          <div className='flex flex-col gap-6'>
            {row.right.map((k) => (
              <Key key={k.id} k={k} ctx={ctx} className='size-14 rounded-full' />
            ))}
          </div>
        ) : (
          <span />
        )}
      </div>
    )
  }
  const pills = row.kind === 'pills'
  return (
    <div>
      {row.caption && <Caption>{row.caption}</Caption>}
      <div className={cn('flex items-center', pills ? 'gap-2.5' : 'justify-around')}>
        {row.keys.map((k, i) => (
          <Key key={isPanelKey(k) ? `panel-${k.open}` : `${k.device}-${k.id}-${i}`} k={k} ctx={ctx} className={pills ? 'h-11 min-w-0 flex-1 rounded-full px-2 text-sm' : 'size-14 rounded-full text-lg'} />
        ))}
      </div>
    </div>
  )
}

/** Корпус пульта: ряды раскладки, поверх — открытая панель («123», «Подробнее»). Экспортирован для тестов
 *  (renderToStaticMarkup): initialPanel — открыть панель сразу */
export function RemoteBody({ layout, devices, configure, onPick, initialPanel = null }: { layout: RemoteLayout; devices: Devices; configure: boolean; onPick: Ctx['onPick']; initialPanel?: string | null }) {
  const [open, setOpen] = useState<string | null>(initialPanel)
  const ctx: Ctx = { devices, configure, onPick, onOpen: setOpen }
  const panel = layout.panels.find((p) => p.id === open)
  return (
    <div data-remote={layout.id} className='relative space-y-5 rounded-[2rem] border border-zinc-800 bg-zinc-950 p-5 text-zinc-100 shadow-xl' style={{ width: DESIGN_W }}>
      {layout.rows.map((row, i) => (
        <RowView key={i} row={row} ctx={ctx} />
      ))}
      {panel && (
        <div data-open-panel={panel.id} className='absolute inset-0 z-10 m-0! flex flex-col gap-5 rounded-[2rem] bg-zinc-950 p-5'>
          <div className='flex items-center justify-between'>
            <span className='text-sm font-semibold tracking-wide text-zinc-300'>{panel.title}</span>
            <button type='button' aria-label={`Закрыть «${panel.title}»`} onClick={() => setOpen(null)} className={cn(KEY_BASE, SOLID, 'size-10 rounded-full')} style={{ touchAction: 'manipulation' }}>
              <X className='size-5' aria-hidden />
            </button>
          </div>
          {panel.rows.map((row, i) => (
            <RowView key={i} row={row} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Вписывает пульт в доступный прямоугольник целиком, сохраняя пропорции (как object-fit: contain): размеры
 *  «чертежа» меряются, масштаб = min(ширина/W, высота/H, MAX_SCALE). Так пульт без прокрутки помещается и в
 *  телефон 390×844, и на десктопе стоит по центру разумной ширины */
function FitBox({ children }: { children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ s: 1, w: 0, h: 0 })
  useLayoutEffect(() => {
    const o = outer.current
    const i = inner.current
    if (!o || !i) return
    const update = () => {
      const w = i.offsetWidth
      const h = i.offsetHeight
      if (!w || !h) return
      setFit({ s: Math.min(o.clientWidth / w, o.clientHeight / h, MAX_SCALE), w, h })
    }
    const ro = new ResizeObserver(update)
    ro.observe(o)
    ro.observe(i)
    update()
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={outer} className='flex min-h-0 flex-1 justify-center overflow-hidden'>
      <div style={{ width: fit.w * fit.s, height: fit.h * fit.s }}>
        <div ref={inner} className='w-max origin-top-left' style={{ transform: `scale(${fit.s})` }}>
          {children}
        </div>
      </div>
    </div>
  )
}

/** Экран вкладки пульта: строка статуса устройства, «Настроить пульт» и сам пульт — вписаны в первый экран без
 *  прокрутки (высота — вся видимая высота под шапкой, useFitHeight). footer (если передан) идёт
 *  НИЖЕ первого экрана, к нему прокручивают страницу: раскрытый, он не сжимает пульт */
export function SimpleRemote({ layout, devices, status, footer }: { layout: RemoteLayout; devices: Devices; status?: React.ReactNode; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const h = useFitHeight(ref)
  const [configure, setConfigure] = useState(false)
  const [picking, setPicking] = useState<{ device: RemoteDevice; id: string } | null>(null)
  const used = layout.devices.map((d) => devices[d])
  const pickApi = picking ? devices[picking.device] : undefined
  return (
    <div className='space-y-3'>
      <div ref={ref} className='flex min-h-0 flex-col gap-3' style={{ height: h ?? undefined }}>
        {h != null && (
          <>
            {status}
            <ConfigureBar configure={configure} onChange={setConfigure} disabled={used.some((a) => !a?.cfg)} error={used.some((a) => a?.isError)} />
            <FitBox>
              <RemoteBody layout={layout} devices={devices} configure={configure} onPick={(device, id) => setPicking({ device, id })} />
            </FitBox>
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
          </>
        )}
      </div>
      {h != null && footer}
    </div>
  )
}
