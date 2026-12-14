// MARANTZ на движке раскладки «Пульта» (pad.marantz): блоки и элементы владельца. Редакция 2026-12-14 (по скриншоту iPad):
//   «Входы» — цветные квадратные плитки как на UNIVERSAL (значок и цвет — у соответствующей плитки UNIVERSAL,
//     lib/marantz-inputs.ts), активный вход подсвечен;
//   «Режим звука: <что играет>» — ОДИН блок: все режимы одинаковыми квадратами (частые первыми, lib/receiver-modes.ts MODE_TILES);
//   «Меню» — питание и статус, крестовина, справа квадратные кнопки-значки Назад / Меню (Setup) / Инфо / Опции (подписи — в подсказке);
//   «Быстрый выбор» — ★1 ★2 ★3: крупная звезда, подпись владельца, ниже мелкими строками режим, диалоги, сабвуфер (снимок
//     сервера после прошлого нажатия — что включится); после нажатия — всплывающее «что изменилось»;
//   «Звук» — Dynamic EQ, Тембр (при включённом Dynamic EQ недоступен — мануал NR1604, с. 139), «Дополнительно» и задержка звука
//     (в стиле выбранного вида тонкой настройки);
//   «Тонкая настройка» — регуляторы диалогов и сабвуфера (метка обычного значения).
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Info, Loader2, Menu, Power, Settings, SlidersHorizontal, Star, Undo2, AudioLines, Waves, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { PadBlockDef, PadDef, PadItemDef } from '@/lib/pad'
import { activeInput, type ReceiverFullState } from '@/lib/receiver-remote'
import { isModeActive, MODE_TILES, modeTitle, prettyMode } from '@/lib/receiver-modes'
import { inputLook } from '@/lib/marantz-inputs'
import type { UniData } from '@/lib/universal-pad'
import { cn } from '@/lib/utils'
import type { SceneColor } from '@/lib/smarthome'
import { SCENE_BG, SCENE_ICON } from '@/features/smarthome/scene-style'
import { PadPage, type PadRender } from '@/components/pad/pad-page'
import { PadTile } from '@/components/pad/pad-tile'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ReceiverSettingsLinks } from '@/features/media/receiver-settings-links'
import { formatLevel, isDirect, LIP_SYNC_MAX } from './fine-tune'
import { DelayControl, LevelKnob } from './level-knob'
import { FaderLevel, FineSkinSwitch, RackLevel, useFineSkin, type FineLevelProps } from './fine-skins'
import { DEFAULT_FINE_SKIN, type FineSkin } from '@/lib/fine-skin'
import { buzz, useHoldButton } from './use-hold'
import { errInfo, useReceiver } from './use-receiver'

export const MARANTZ_PAD_PAGE = 'marantz'
/** Обычные значения владельца: к ним ведёт кнопка «вернуть» у ручек */
export const USUAL = { dialog: 4, sub: -5.5 } as const
const DB_RANGE = { min: -12, max: 12, step: 0.5 }

export type QuickSnap = { mode: string | null; dialog: number | null; sub: number | null; tone: string | null; bass: number | null; treble: number | null; dynEq: string | null; at: number }
type State = ReceiverFullState & { quick?: Record<string, QuickSnap> }

const S = { w: 1, h: 1 }
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
export const inputItemId = (code: string) => `in.${slug(code)}`
export const modeItemId = (cmd: string) => `ms.${slug(cmd.slice(2))}`

// Раскладка по умолчанию под iPad 11″ (1194×834, 12 колонок × 21 ряд без прокрутки): сверху «Входы» | «Режим звука»
// (квадраты, движок подбирает число столбцов и выравнивает сторону между блоками), ниже — «Меню» на всю высоту |
// «Тонкая настройка» над «Звуком» | «Быстрый выбор» столбиком (широкие плитки — подробностям есть место).
// Средняя ширина (8 колонок) — те же блоки по порядку.
// Сохранённую раньше раскладку (с блоком «Другие режимы») сервер переводит на эту сам (routes/layout.ts), старую — в резерв.
export const MARANTZ_BLOCKS: PadBlockDef[] = [
  { id: 'inputs', title: 'Входы', cols: 4, cell: 96, square: true, wide: { x: 0, y: 0, w: 4, h: 8 }, mid: { w: 3, h: 9 } },
  { id: 'modes', title: 'Режим звука', cols: 8, cell: 96, square: true, wide: { x: 4, y: 0, w: 8, h: 8 }, mid: { w: 5, h: 9 } },
  { id: 'nav', title: 'Меню', cols: 4, cell: 80, stretch: true, wide: { x: 0, y: 8, w: 4, h: 13 }, mid: { w: 4, h: 12 } },
  { id: 'fine', title: 'Тонкая настройка', cols: 2, cell: 48, stretch: true, wide: { x: 4, y: 8, w: 4, h: 8 }, mid: { w: 4, h: 7 } },
  { id: 'quick', title: 'Быстрый выбор', cols: 1, cell: 120, stretch: true, wide: { x: 8, y: 8, w: 4, h: 13 }, mid: { w: 4, h: 10 } },
  { id: 'sound', title: 'Звук', cols: 3, cell: 80, stretch: true, wide: { x: 4, y: 16, w: 4, h: 5 }, mid: { w: 4, h: 5 } },
]

/** Описание страницы: входы — из живого списка ресивера, остальное — постоянное */
/** Размеры регуляторов «Тонкой настройки» по скину: «1» — крутилки 1×4, «2» — фейдеры 1×3, «3» — строки-рэки во всю ширину.
 *  Задержка звука — в блоке «Звук» строкой во всю ширину (во всех видах). Размер, заданный владельцем в правке, главнее. */
const FINE_SIZE: Record<FineSkin, PadItemDef['size']> = { '1': { w: 1, h: 4 }, '2': { w: 1, h: 3 }, '3': { w: 0, h: 2 } }

export function marantzDef(inputs: { code: string; name: string }[], fine: FineSkin = DEFAULT_FINE_SKIN): PadDef {
  const items: PadItemDef[] = [
    ...inputs.map((i) => ({ id: inputItemId(i.code), title: `Вход ${i.name}`, home: 'inputs', size: S })),
    ...MODE_TILES.map((m) => ({ id: modeItemId(m.cmd), title: `Режим ${m.note ? `${m.note} ` : ''}${m.label}`, home: 'modes', size: S })),
    { id: 'nav.status', title: 'Питание и статус', home: 'nav', size: { w: 0, h: 1 }, canLabel: false, canColor: false },
    { id: 'nav.pad', title: 'Крестовина', home: 'nav', size: { w: 0, h: 3 }, canLabel: false, canColor: false },
    { id: 'nav.back', title: 'Назад', home: 'nav', size: S, canLabel: false },
    { id: 'nav.menu', title: 'Меню (Setup)', home: 'nav', size: S, canLabel: false },
    { id: 'nav.info', title: 'Инфо', home: 'nav', size: S, canLabel: false },
    { id: 'nav.opt', title: 'Опции', home: 'nav', size: S, canLabel: false },
    ...[1, 2, 3].map((n) => ({ id: `q.${n}`, title: `Быстрый выбор ★${n}`, home: 'quick', size: S })),
    { id: 'snd.dyneq', title: 'Dynamic EQ', home: 'sound', size: S },
    { id: 'snd.tone', title: 'Тембр', home: 'sound', size: S },
    { id: 'snd.adv', title: 'Дополнительно', home: 'sound', size: S },
    { id: 'ft.delay', title: 'Задержка звука', home: 'sound', size: { w: 0, h: 1 }, canColor: false },
    { id: 'ft.dialog', title: 'Громкость диалогов', home: 'fine', size: FINE_SIZE[fine], canColor: false },
    { id: 'ft.sub', title: 'Уровень сабвуфера', home: 'fine', size: FINE_SIZE[fine], canColor: false },
  ]
  return { page: MARANTZ_PAD_PAGE, blocks: MARANTZ_BLOCKS, items }
}

/** Запись параметра звука (белый список сервера): POST /receiver/<key> */
function useSet() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) => (await api.post<ReceiverFullState>(`/receiver/${key}`, { value })).data,
    onSuccess: (state) => qc.setQueryData(['receiver'], (old: State | undefined) => ({ ...old, ...state })),
    onError: (e) => {
      toast.error(errInfo(e).message)
      void qc.invalidateQueries({ queryKey: ['receiver'] })
    },
  })
}

const sign = (v: number | null) => formatLevel(v, 'дБ')
/** Что изменилось после «★»: режим, диалоги, сабвуфер (басы/высокие — при включённом тембре) */
export function quickDiff(before: Partial<QuickSnap> | undefined, after: Partial<QuickSnap>): string[] {
  const out: string[] = []
  const ch = (a: unknown, b: unknown) => a !== undefined && a !== b
  if (after.mode && ch(before?.mode, after.mode)) out.push(`режим ${before?.mode ? prettyMode(before.mode) : '—'} → ${prettyMode(after.mode)}`)
  if (after.dialog != null && ch(before?.dialog, after.dialog)) out.push(`диалоги ${sign(before?.dialog ?? null)} → ${sign(after.dialog)}`)
  if (after.sub != null && ch(before?.sub, after.sub)) out.push(`сабвуфер ${sign(before?.sub ?? null)} → ${sign(after.sub)}`)
  if (after.tone === 'ON') {
    if (after.bass != null && ch(before?.bass, after.bass)) out.push(`басы ${sign(before?.bass ?? null)} → ${sign(after.bass)}`)
    if (after.treble != null && ch(before?.treble, after.treble)) out.push(`высокие ${sign(before?.treble ?? null)} → ${sign(after.treble)}`)
  }
  return out
}
/** Короткое превью под «★»: режим · диалоги · саб */
export const quickNote = (s: QuickSnap | undefined) =>
  s ? [s.mode ? prettyMode(s.mode) : null, s.dialog != null ? `D ${sign(s.dialog).replace(' дБ', '')}` : null, s.sub != null ? `S ${sign(s.sub).replace(' дБ', '')}` : null].filter(Boolean).join(' · ') : undefined

const touch = { touchAction: 'manipulation' } as const

/** Крестовина: вписывается в свою клетку (квадрат по меньшей стороне) */
function DPad({ send, disabled }: { send: (c: string) => void; disabled: boolean }) {
  const up = useHoldButton(() => send('MNCUP'))
  const down = useHoldButton(() => send('MNCDN'))
  const left = useHoldButton(() => send('MNCLT'))
  const right = useHoldButton(() => send('MNCRT'))
  const btn = 'flex size-full items-center justify-center rounded-full hover:bg-foreground/10 active:scale-90 disabled:opacity-40'
  return (
    <div className='flex h-full items-center justify-center'>
      <div className='grid aspect-square h-full max-h-full max-w-full grid-cols-3 grid-rows-3 place-items-center rounded-full border bg-muted/50 p-[6%]' style={touch}>
        <span />
        <button type='button' className={btn} aria-label='Вверх' disabled={disabled} {...up}>
          <ChevronUp className='size-7' />
        </button>
        <span />
        <button type='button' className={btn} aria-label='Влево' disabled={disabled} {...left}>
          <ChevronLeft className='size-7' />
        </button>
        <button
          type='button'
          className='flex size-[90%] items-center justify-center rounded-full bg-primary text-base font-bold text-primary-foreground active:scale-90 disabled:opacity-40'
          aria-label='OK'
          disabled={disabled}
          onClick={() => (buzz(), send('MNENT'))}
        >
          OK
        </button>
        <button type='button' className={btn} aria-label='Вправо' disabled={disabled} {...right}>
          <ChevronRight className='size-7' />
        </button>
        <span />
        <button type='button' className={btn} aria-label='Вниз' disabled={disabled} {...down}>
          <ChevronDown className='size-7' />
        </button>
        <span />
      </div>
    </div>
  )
}

/** Кнопка рядом с крестовиной: квадрат по меньшей стороне клетки, только значок; подпись — в подсказке и aria-label */
function NavSquare({ dataId, label, icon: Icon, disabled, onPress }: { dataId: string; label: string; icon: LucideIcon; disabled: boolean; onPress: () => void }) {
  return (
    <div className='flex h-full items-center justify-center'>
      <button
        type='button'
        data-pad-tile={dataId}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={() => (buzz(), onPress())}
        className='flex aspect-square h-full max-h-full max-w-full min-h-11 items-center justify-center rounded-2xl border-2 border-border bg-muted/60 text-foreground shadow-sm transition-transform select-none active:scale-90 disabled:opacity-40'
        style={touch}
      >
        <Icon className='size-[45%] max-h-10 max-w-10' aria-hidden />
      </button>
    </div>
  )
}

/** Подробности снимка «★»: режим, диалоги, сабвуфер — по строке (перенос, ничего не обрезается) */
export const quickLines = (s: QuickSnap | undefined): string[] =>
  s ? [s.mode ? prettyMode(s.mode) : null, s.dialog != null ? `Диалоги ${sign(s.dialog)}` : null, s.sub != null ? `Сабвуфер ${sign(s.sub)}` : null].filter((x): x is string => !!x) : []

/** «Быстрый выбор»: крупная звезда с номером, подпись владельца, ниже мелко — что включится (снимок после прошлого нажатия) */
function QuickTile({ n, label, color, snap, last, disabled, busy, onPress }: { n: number; label?: string; color: SceneColor; snap?: QuickSnap; last: boolean; disabled: boolean; busy: boolean; onPress: () => void }) {
  const lines = quickLines(snap)
  return (
    <button
      type='button'
      data-pad-tile={`q.${n}`}
      data-quick={n}
      aria-label={`Быстрый выбор ★${n}${label ? ` ${label}` : ''}`}
      aria-pressed={last || undefined}
      title={`Быстрый выбор ${n}${lines.length ? ` — включит: ${lines.join(', ')}` : ''}. Ресивер не сообщает, какой выбран — подсвечен последний нажатый`}
      disabled={disabled || busy}
      onClick={() => (buzz(), onPress())}
      className={cn(
        'flex h-full w-full min-w-0 items-center gap-3 overflow-hidden rounded-2xl border-2 px-3 py-2 text-left shadow-sm transition-transform select-none active:scale-95 disabled:opacity-50',
        last ? cn(SCENE_BG[color], 'border-white/80 text-white') : 'border-border bg-muted/50 text-foreground',
      )}
      style={touch}
    >
      <span className='relative flex size-14 shrink-0 items-center justify-center'>
        {busy ? <Loader2 className='size-10 animate-spin' aria-hidden /> : <Star className={cn('size-14', last ? 'fill-white text-white' : 'fill-amber-400 text-amber-400')} aria-hidden />}
        {!busy && <span className={cn('absolute pt-1 text-lg font-extrabold tabular-nums', last ? 'text-black/70' : 'text-black/75')}>{n}</span>}
      </span>
      <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <span className='text-base leading-tight font-bold break-words'>{label ?? `Быстрый выбор ${n}`}</span>
        <span className={cn('flex flex-col text-xs leading-tight', last ? 'text-white/85' : 'text-muted-foreground')}>
          {lines.length ? lines.map((l) => <span key={l} className='break-words'>{l}</span>) : <span>ещё не нажимали — включит то, что запомнено в ресивере</span>}
        </span>
      </span>
    </button>
  )
}

const DYNVOL = [
  { value: 'OFF', label: 'Выкл' },
  { value: 'LIT', label: 'Лёгкий' },
  { value: 'MED', label: 'Средний' },
  { value: 'HEV', label: 'Сильный' },
]
const MDAX = [
  { value: 'OFF', label: 'Выкл' },
  { value: 'LOW', label: 'Слабо' },
  { value: 'MED', label: 'Средне' },
  { value: 'HI', label: 'Сильно' },
]

/** «Дополнительно» (свёрнуто в отдельное окно): то, чем владелец не пользуется каждый день */
function Advanced({ st, open, onOpenChange }: { st: State | undefined; open: boolean; onOpenChange: (v: boolean) => void }) {
  const set = useSet()
  const on = st?.power === 'ON'
  const direct = isDirect(st?.mode)
  const choice = (key: string, cur: string | null | undefined, opts: { value: string; label: string }[], dim = false) => (
    <div className={cn('grid grid-cols-4 gap-1', dim && 'opacity-50')}>
      {opts.map((o) => (
        <Button
          key={o.value}
          size='sm'
          variant={cur === o.value ? 'default' : 'outline'}
          className='h-10 min-w-0 px-1 text-xs'
          aria-pressed={cur === o.value}
          disabled={!on || set.isPending || cur == null}
          onClick={() => cur !== o.value && (buzz(), set.mutate({ key, value: o.value }))}
        >
          {o.label}
        </Button>
      ))}
    </div>
  )
  const step = (key: 'bass' | 'treble', title: string) => {
    const v = st?.[key] ?? null
    const toneOn = st?.tone === 'ON'
    return (
      <div className={cn('flex items-center gap-2', (!toneOn || direct) && 'opacity-50')}>
        <span className='flex-1 text-sm'>{title}</span>
        <Button variant='outline' size='icon' className='size-10' disabled={!on || v === null || v <= -6 || set.isPending} onClick={() => (buzz(), set.mutate({ key, value: String((v ?? 0) - 1) }))} aria-label={`${title}: меньше`}>
          −
        </Button>
        <span className='w-16 text-center text-sm font-semibold tabular-nums'>{formatLevel(v, 'дБ')}</span>
        <Button variant='outline' size='icon' className='size-10' disabled={!on || v === null || v >= 6 || set.isPending} onClick={() => (buzz(), set.mutate({ key, value: String((v ?? 0) + 1) }))} aria-label={`${title}: больше`}>
          +
        </Button>
      </div>
    )
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className='w-full overflow-y-auto sm:max-w-md'>
        <SheetHeader>
          <SheetTitle>Дополнительно</SheetTitle>
          <SheetDescription>Редко нужные настройки звука Marantz NR1604.</SheetDescription>
        </SheetHeader>
        <div className='space-y-5 px-4 pb-6'>
          <section className='space-y-1.5'>
            <h3 className='text-sm font-semibold'>Dynamic Volume</h3>
            <p className='text-xs text-muted-foreground'>Выравнивает громкость: тихие сцены громче, громкие — тише. Работает при включённом Dynamic EQ.</p>
            {choice('dynVol', st?.dynVol, DYNVOL)}
          </section>
          <section className='space-y-1.5'>
            <h3 className='text-sm font-semibold'>Reference Level</h3>
            <p className='text-xs text-muted-foreground'>
              Поправка Dynamic EQ под контент: 0 дБ — фильмы (эталон кино), 10 дБ — ТВ и джаз, 15 дБ — поп и рок. Работает только при включённом Dynamic EQ
              {st?.dynEq === 'OFF' ? ' — сейчас он выключен' : ''}.
            </p>
            {choice('refLev', st?.refLev, ['0', '5', '10', '15'].map((v) => ({ value: v, label: `${v} дБ` })), st?.dynEq === 'OFF')}
          </section>
          <section className='space-y-2'>
            <h3 className='text-sm font-semibold'>Басы и высокие</h3>
            <p className='text-xs text-muted-foreground'>
              Действуют, только когда «Тембр» включён{direct ? '; в режиме Direct не действуют' : ''}.
            </p>
            {step('bass', 'Басы')}
            {step('treble', 'Высокие')}
          </section>
          <section className='space-y-1.5'>
            <h3 className='text-sm font-semibold'>M-DAX</h3>
            <p className='text-xs text-muted-foreground'>
              Улучшение сжатого звука (аналоговый вход, PCM 44,1/48 кГц: MP3, стриминг); для Dolby/DTS не действует. Запоминается для входа «{st?.input?.name ?? '—'}».
            </p>
            {choice('mdax', st?.mdax, MDAX, direct)}
          </section>
          <section className='space-y-1.5'>
            <h3 className='text-sm font-semibold'>Настройки ресивера</h3>
            <ReceiverSettingsLinks />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** Вкладка MARANTZ */
export function MarantzPad() {
  const qc = useQueryClient()
  const { q, pending, send } = useReceiver()
  const st = q.data as State | undefined
  const err = q.isError ? errInfo(q.error) : null
  const set = useSet()
  const on = st?.power === 'ON'
  const standby = st?.power === 'STANDBY'
  const [adv, setAdv] = useState(false)
  const [askTone, setAskTone] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [lastQuick, setLastQuick] = useState<number | null>(null)
  const inputs = useMemo(() => st?.inputs ?? [], [st?.inputs])
  const inputKey = inputs.map((i) => i.code).join(',')
  const fine = useFineSkin()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- описание меняется только при смене списка входов и вида тонкой настройки
  const def = useMemo(() => marantzDef(inputs, fine.skin), [inputKey, fine.skin])
  const curInput = activeInput(st, inputs)
  // плитки UNIVERSAL — образец значков и цветов для входов (тот же запрос, что на вкладке UNIVERSAL)
  const uni = useQuery({ queryKey: ['universal-remote'], queryFn: async () => (await api.get<UniData>('/universal/remote')).data, staleTime: 60_000 })
  const uniButtons = useMemo(() => (uni.data ? [...uni.data.columns.receiver.buttons, ...uni.data.columns.tv.buttons] : []), [uni.data])
  const quiet = (c: string) => void send(c, { quiet: true })

  const pressQuick = async (n: number) => {
    const before: Partial<QuickSnap> = { mode: st?.mode, dialog: st?.dialog, sub: st?.sub, tone: st?.tone, bass: st?.bass, treble: st?.treble }
    const r = await send(`MSQUICK${n}`)
    if (!r?.accepted) return
    setLastQuick(n)
    // сервер через ~1,5 с сам перечитывает ресивер и запоминает снимок; забираем его и показываем, что изменилось
    setTimeout(async () => {
      await qc.invalidateQueries({ queryKey: ['receiver'] })
      const after = (qc.getQueryData(['receiver']) as State | undefined)?.quick?.[n] ?? (qc.getQueryData(['receiver']) as State | undefined)
      if (!after) return
      const d = quickDiff(before, after as Partial<QuickSnap>)
      toast.info(`★${n}: ${d.length ? d.join(', ') : 'ничего не изменилось'}`)
    }, 2200)
  }

  const toneTap = () => {
    if (!on || st?.tone == null) return
    if (st.tone === 'ON') return void set.mutate({ key: 'tone', value: 'OFF' })
    if (st.dynEq === 'ON') return setAskTone(true)
    set.mutate({ key: 'tone', value: 'ON' })
  }

  const render: PadRender = (item, ctx) => {
    const id = item.id
    const disabled = !on
    if (id.startsWith('in.')) {
      const i = inputs.find((x) => inputItemId(x.code) === id)
      if (!i) return null
      const active = curInput === i.code
      const look = inputLook(i, uniButtons)
      return (
        <PadTile
          dataId={id}
          label={ctx.label ?? i.name}
          icon={SCENE_ICON[look.icon]}
          color={ctx.color ?? look.color}
          span={ctx.span}
          cell={ctx.cell}
          active={active}
          title={`Вход ${i.name}${active ? ' — выбран' : ''}`}
          disabled={disabled}
          busy={pending === `SI${i.code}`}
          onPress={() => void send(`SI${i.code}`)}
        />
      )
    }
    if (id.startsWith('ms.')) {
      const m = MODE_TILES.find((x) => modeItemId(x.cmd) === id)
      if (!m) return null
      return (
        <PadTile
          dataId={id}
          label={ctx.label ?? m.label}
          color={ctx.color ?? m.color}
          span={ctx.span}
          cell={ctx.cell}
          outline
          active={isModeActive(st?.mode, m.cmd)}
          disabled={disabled}
          busy={pending === m.cmd}
          title={`${m.note ? `${m.note} ` : ''}${m.label} (${m.cmd})${m.hint ? ` — ${m.hint}` : ''}`}
          onPress={() => void send(m.cmd)}
        />
      )
    }
    if (id === 'nav.status') {
      const connection = err ? (err.code === 'busy' ? { label: 'занят', cls: 'bg-amber-500' } : { label: 'недоступен', cls: 'bg-red-600' }) : st ? { label: 'на связи', cls: 'bg-emerald-600' } : { label: 'подключаюсь…', cls: 'bg-muted-foreground' }
      const powerLabel = on ? 'Выключить ресивер' : standby ? 'Включить ресивер' : 'Питание ресивера'
      return (
        <div className='flex h-full items-center gap-2 px-1' role='status'>
          <div className='min-w-0 flex-1'>
            <div className='truncate text-sm font-semibold'>Marantz NR1604</div>
            <div className='flex items-center gap-1.5 truncate text-xs text-muted-foreground' title={err?.message}>
              <span className={cn('inline-block size-2 shrink-0 rounded-full', connection.cls)} aria-hidden />
              {connection.label}
              {standby && ' · выключен'}
            </div>
          </div>
          <Button
            size='icon'
            aria-label={powerLabel}
            title={powerLabel}
            aria-pressed={on}
            disabled={(!on && !standby) || pending !== null}
            className={cn(
              'size-11 shrink-0 rounded-full',
              on && 'bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600',
              standby && 'bg-red-600 text-white hover:bg-red-700',
              !on && !standby && 'bg-muted text-muted-foreground',
            )}
            onClick={() => (buzz(), void send(on ? 'PWSTANDBY' : 'PWON'))}
          >
            {pending === 'PWON' || pending === 'PWSTANDBY' ? <Loader2 className='size-5 animate-spin' /> : <Power className='size-5' />}
          </Button>
        </div>
      )
    }
    if (id === 'nav.pad') return <DPad send={quiet} disabled={disabled} />
    const navBtn: Record<string, { label: string; icon: LucideIcon; run: () => void }> = {
      'nav.back': { label: 'Назад', icon: Undo2, run: () => quiet('MNRTN') },
      'nav.menu': {
        label: menuOpen ? 'Закрыть меню' : 'Меню (Setup)',
        icon: Menu,
        run: async () => {
          const r = await send(menuOpen ? 'MNMEN OFF' : 'MNMEN ON', { quiet: true })
          if (r) setMenuOpen(!menuOpen)
        },
      },
      'nav.info': { label: 'Инфо', icon: Info, run: () => quiet('MNINF') },
      'nav.opt': { label: 'Опции', icon: Settings, run: () => quiet('MNOPT') },
    }
    if (navBtn[id]) {
      const b = navBtn[id]
      return <NavSquare dataId={id} label={b.label} icon={b.icon} disabled={disabled} onPress={b.run} />
    }
    if (id.startsWith('q.')) {
      const n = Number(id.slice(2))
      return (
        <QuickTile
          n={n}
          label={ctx.label}
          color={ctx.color ?? 'violet'}
          snap={st?.quick?.[n]}
          last={lastQuick === n}
          disabled={disabled}
          busy={pending === `MSQUICK${n}`}
          onPress={() => void pressQuick(n)}
        />
      )
    }
    if (id === 'snd.dyneq') {
      const v = st?.dynEq
      return (
        <PadTile
          dataId={id}
          label={ctx.label ?? 'Dynamic EQ'}
          icon={AudioLines}
          color={ctx.color ?? 'cyan'}
          span={ctx.span}
          on={v == null ? undefined : v === 'ON'}
          disabled={!on || v == null}
          busy={set.isPending && set.variables?.key === 'dynEq'}
          onPress={() => set.mutate({ key: 'dynEq', value: v === 'ON' ? 'OFF' : 'ON' })}
        />
      )
    }
    if (id === 'snd.tone') {
      const v = st?.tone
      const blocked = v !== 'ON' && st?.dynEq === 'ON'
      return (
        <PadTile
          dataId={id}
          label={ctx.label ?? 'Тембр'}
          icon={Waves}
          color={ctx.color ?? 'orange'}
          span={ctx.span}
          on={v == null ? undefined : v === 'ON'}
          disabled={!on || v == null}
          busy={set.isPending && (set.variables?.key === 'tone' || set.variables?.key === 'dynEq')}
          note={blocked ? 'нет при Dyn EQ' : undefined}
          title='Тембр (Tone Control): басы и высокие. По мануалу NR1604 при включённом Dynamic EQ регулировка тембра недоступна'
          onPress={toneTap}
        />
      )
    }
    if (id === 'snd.adv') return <PadTile dataId={id} label={ctx.label ?? 'Дополнительно'} icon={SlidersHorizontal} color={ctx.color ?? 'slate'} span={ctx.span} outline onPress={() => setAdv(true)} />
    if ((id === 'ft.dialog' || id === 'ft.sub' || id === 'ft.delay') && fine.skin !== '1') {
      const key = id === 'ft.dialog' ? 'dialog' : id === 'ft.sub' ? 'sub' : 'delay'
      const lvl: FineLevelProps =
        key === 'delay'
          ? {
              title: 'Задержка',
              value: st?.delay ?? null,
              range: { min: 0, max: st?.lipSync ? LIP_SYNC_MAX : 200, step: 10 },
              unit: 'мс',
              note: st?.lipSync ? 'Auto Lip Sync: не больше 100 мс' : `вход «${st?.input?.name ?? '—'}»`,
              disabled: !on,
              sending: set.isPending && set.variables?.key === key,
              onCommit: (v) => set.mutate({ key, value: String(v) }),
            }
          : {
              title: key === 'dialog' ? 'Диалоги' : 'Сабвуфер',
              value: st?.[key] ?? null,
              range: DB_RANGE,
              unit: 'дБ',
              usual: USUAL[key],
              disabled: !on,
              sending: set.isPending && set.variables?.key === key,
              onCommit: (v) => set.mutate({ key, value: String(v) }),
            }
      if (ctx.label) lvl.label = ctx.label
      if (fine.skin === '3') return <RackLevel {...lvl} />
      return <FaderLevel {...lvl} orientation={key === 'delay' || ctx.span.h < 2 ? 'h' : 'v'} />
    }
    if (id === 'ft.dialog' || id === 'ft.sub') {
      const key = id === 'ft.dialog' ? 'dialog' : 'sub'
      return (
        <LevelKnob
          title={key === 'dialog' ? 'Громкость диалогов' : 'Уровень сабвуфера'}
          hint={key === 'dialog' ? 'Dialog Level: уровень центрального канала, где голоса' : 'Subwoofer Level'}
          label={ctx.label}
          value={st?.[key] ?? null}
          range={DB_RANGE}
          usual={USUAL[key]}
          disabled={!on}
          sending={set.isPending && set.variables?.key === key}
          onCommit={(v) => set.mutate({ key, value: String(v) })}
        />
      )
    }
    if (id === 'ft.delay')
      return (
        <DelayControl
          label={ctx.label}
          value={st?.delay ?? null}
          max={st?.lipSync ? LIP_SYNC_MAX : 200}
          disabled={!on}
          sending={set.isPending && set.variables?.key === 'delay'}
          note={st?.lipSync ? 'Auto Lip Sync включена — не больше 100 мс' : `для входа «${st?.input?.name ?? '—'}»`}
          onCommit={(v) => set.mutate({ key: 'delay', value: String(v) })}
        />
      )
    return null
  }

  return (
    <div className='pb-[env(safe-area-inset-bottom)]' style={touch}>
      <PadPage
        def={def}
        render={render}
        renderTitle={(b) =>
          b.id === 'modes' ? (
            <span className='normal-case'>{modeTitle(st?.mode, st?.power)}</span>
          ) : b.id === 'fine' ? (
            <span className='flex items-center gap-2'>
              <span className='truncate'>{b.title}</span>
              <FineSkinSwitch skin={fine.skin} onSkin={fine.setSkin} />
            </span>
          ) : b.id === 'quick' ? (
            <span className='inline-flex items-center gap-1'>
              <Star className='size-3' aria-hidden /> {b.title}
            </span>
          ) : (
            b.title
          )
        }
        bareBlocks={['nav']}
      />
      <Advanced st={st} open={adv} onOpenChange={setAdv} />
      <AlertDialog open={askTone} onOpenChange={setAskTone}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Выключить Dynamic EQ и включить тембр?</AlertDialogTitle>
            <AlertDialogDescription>
              По мануалу NR1604 (с. 139) при включённом Dynamic EQ регулировка тембра недоступна — ресивер не включает тембр. Dynamic EQ выключится, тембр включится; вернуть можно этими же кнопками.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                try {
                  await set.mutateAsync({ key: 'dynEq', value: 'OFF' })
                  await set.mutateAsync({ key: 'tone', value: 'ON' })
                } catch {
                  /* ошибку показал useSet */
                }
              }}
            >
              Выключить и включить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
