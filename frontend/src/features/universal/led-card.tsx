import { Fragment, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AxiosError } from 'axios'
import { Check, Ellipsis, LayoutGrid, Pipette } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { applyOrder, moveItem } from '@/lib/layout-order'
import type { LedCommand, LedTileId, LedTileView, LedView, LedViewMap } from '@/lib/led'
import type { SceneColor, SceneIcon } from '@/lib/smarthome'
import type { DeviceState, UniButton, UniButtonView } from '@/lib/universal-pad'
import { cn } from '@/lib/utils'
import { SCENE_BG, SCENE_ICON } from '@/features/smarthome/scene-style'
import { NoData } from '@/components/no-data'
import { Button } from '@/components/ui/button'
import { TileDialog } from './dialogs'
import { UniTile } from './universal-pad'

const errText = (e: unknown, fallback: string) => ((e instanceof AxiosError ? (e.response?.data as { message?: string } | undefined)?.message : null) ?? fallback)

/** Чёрная или белая иконка/текст сверху произвольного цвета — по яркости фона (простая luma-формула) */
export const readableOn = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#000000' : '#ffffff'
}

// Готовые цвета ленты — отдельная палитра чистых HEX (не SCENE_COLORS/SCENE_BG: там только имена
// Tailwind-классов для плиток, без конкретного HEX, который можно отправить напрямую устройству).
// Тап по кнопке сразу уходит тем же action: 'color', что и input type="color" — просто быстрее,
// чем крутить колесо для частых оттенков; сам пикер остаётся рядом для произвольного цвета.
export const LED_COLOR_PRESETS: { hex: string; label: string }[] = [
  { hex: '#ff0000', label: 'Красный' },
  { hex: '#ff8000', label: 'Оранжевый' },
  { hex: '#ffff00', label: 'Жёлтый' },
  { hex: '#00ff00', label: 'Зелёный' },
  { hex: '#00ffff', label: 'Голубой' },
  { hex: '#0000ff', label: 'Синий' },
  { hex: '#9900ff', label: 'Фиолетовый' },
  { hex: '#ff33cc', label: 'Розовый' },
  { hex: '#ffffff', label: 'Белый' },
]

// Плитка для UniTile без реального entity_id из каталога пульта — она не из «Умного дома»
// и не из универсального каталога команд, но визуально должна быть той же плиткой, что TV/MARANTZ.
// source по умолчанию 'switch' (Лента/Dark Scene — выключатели, показывают бейдж ON/OFF через
// uniSwitchState); у «Light and Shadow Dream» (разовая активация, не переключатель) source переопределяется
// на 'scene' — тот же приём, что у сцен «Умного дома»: UniTile не считает для него ON/OFF и не рисует бейдж
const tile = (over: Partial<UniButtonView> & { id: string; label: string }): UniButtonView => ({
  source: 'switch',
  command: '',
  icon: 'lightbulb',
  color: 'emerald',
  resolved: over.id,
  title: over.label,
  available: true,
  ...over,
})

export function useLed() {
  const qc = useQueryClient()
  const key = ['led-remote']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<LedView>('/led/remote')).data, refetchInterval: 3000 })
  const mut = useMutation({
    mutationFn: async (cmd: LedCommand) => (await api.post<LedView>('/led/remote/command', cmd)).data,
    onSuccess: (d) => qc.setQueryData(key, d),
  })
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(new Set())
  /** true — лента приняла команду; false — ошибка (тост уже показан) или такая же команда ещё в полёте */
  const send = async (cmd: LedCommand, label: string): Promise<boolean> => {
    if (inFlight.has(cmd.action)) return false
    setInFlight((s) => new Set([...s, cmd.action]))
    try {
      await mut.mutateAsync(cmd)
      return true
    } catch (e) {
      toast.error(errText(e, `Не удалось выполнить «${label}»`))
      return false
    } finally {
      setInFlight((s) => new Set([...s].filter((x) => x !== cmd.action)))
    }
  }
  return { data: q.data, isError: q.isError, busy: inFlight, send }
}

// Вид (подпись/значок/цвет) трёх плиток — отдельно от команд (ENTITY/действия в backend/led.ts не трогаем).
// По умолчанию — как было до этой правки; хранится на сервере через settings.ts (ключ led.view), как и у
// остальных мелких настроек панели, см. GET/PUT /led/remote/view в backend.
const DEFAULT_VIEW: Record<LedTileId, LedTileView> = {
  'led-light': { label: 'Лента', icon: 'lightbulb', color: 'emerald' },
  'led-dark-scene': { label: 'Dark Scene Enhancement', icon: 'lightbulb', color: 'magenta' },
  'led-sensitivity': { label: 'Sensitivity', icon: 'sparkles', color: 'slate' },
  'led-activate': { label: 'Light and Shadow Dream', icon: 'sparkles', color: 'blue' },
}

export function useLedView() {
  const qc = useQueryClient()
  const key = ['led-view']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<LedViewMap>('/led/remote/view')).data, staleTime: 60_000 })
  const mut = useMutation({
    mutationFn: async (v: { id: LedTileId; view: LedTileView }) => (await api.put<LedViewMap>(`/led/remote/view/${v.id}`, v.view)).data,
    onSuccess: (d) => qc.setQueryData(key, d),
    onError: (e) => toast.error(errText(e, 'Не удалось сохранить вид плитки')),
  })
  const viewOf = (id: LedTileId): LedTileView => q.data?.[id] ?? DEFAULT_VIEW[id]
  return { viewOf, save: (id: LedTileId, v: LedTileView) => mut.mutate({ id, view: v }), pending: mut.isPending }
}

// Порядок трёх плиток — отдельная настройка от вида (видом выше): переставляются перетаскиванием в режиме
// editing, как кнопки TV/MARANTZ/Выключателей в index.tsx (Column: тот же DndContext/SortableContext/dnd-kit,
// drag-хэндл на весь блок, PointerSensor с distance:6 чтобы тап по «…» не воспринимался как перетаскивание).
// Хранится не отдельным протоколом, а тем же общим /api/layout/:page (settings.ts, ключ layout.<page>), что и
// порядок карточек страницы (SortableBlocks) — просто свой page-ключ для трёх id внутри этой карточки.
const LED_TILE_IDS: LedTileId[] = ['led-light', 'led-dark-scene', 'led-sensitivity', 'led-activate']
const LED_ORDER_PAGE = 'led-tiles'

function useLedOrder() {
  const qc = useQueryClient()
  const key = ['layout', LED_ORDER_PAGE]
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ order: string[] }>(`/layout/${LED_ORDER_PAGE}`)).data, staleTime: 5 * 60_000 })
  const save = useMutation({
    mutationFn: async (order: string[]) => (await api.put<{ order: string[] }>(`/layout/${LED_ORDER_PAGE}`, { order })).data,
    onMutate: async (order) => qc.setQueryData(key, { order }),
    onError: () => {
      toast.error('Порядок плиток не сохранился')
      qc.invalidateQueries({ queryKey: key })
    },
  })
  const order = applyOrder(
    LED_TILE_IDS.map((id) => ({ id })),
    q.data?.order ?? [],
  ).map((b) => b.id)
  return { order, move: (from: number, to: number) => save.mutate(moveItem(order, from, to)) }
}

// Минимальная сортируемая обёртка — тот же приём, что SortableTile в index.tsx (вся плитка — хэндл, видимость
// во время переноса управляет dnd-kit через isDragging), но локально: у этой карточки нет общего реестра кнопок
function LedSortableTile({ id, children }: { id: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={isDragging ? 'z-30 opacity-80' : undefined} {...attributes} {...listeners}>
      {children}
    </div>
  )
}

// Отдельный порядок для кружков палитры «Цвет ленты» (цвета + пипетка) — тот же общий механизм, что у
// LED_TILE_IDS/useLedOrder выше (generic /api/layout/:page, settings.ts) — просто свой page-ключ и свой
// список id, без нового backend-кода. id цвета — hex БЕЗ «#» (страница требует [a-z0-9-]{1,40}, см.
// PAGE_RE/схему тела в backend/layout.ts), пипетка — фиксированный id 'pipette', участвует в реордере
// наравне с цветами как обычный элемент сетки (owner: «выбери проще» — без искусственно закреплённой позиции)
const LED_COLOR_IDS: string[] = [...LED_COLOR_PRESETS.map((p) => p.hex.slice(1)), 'pipette']
const LED_COLOR_ORDER_PAGE = 'led-color-order'

export function useLedColorOrder() {
  const qc = useQueryClient()
  const key = ['layout', LED_COLOR_ORDER_PAGE]
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ order: string[] }>(`/layout/${LED_COLOR_ORDER_PAGE}`)).data, staleTime: 5 * 60_000 })
  const save = useMutation({
    mutationFn: async (order: string[]) => (await api.put<{ order: string[] }>(`/layout/${LED_COLOR_ORDER_PAGE}`, { order })).data,
    onMutate: async (order) => qc.setQueryData(key, { order }),
    onError: () => {
      toast.error('Порядок цветов не сохранился')
      qc.invalidateQueries({ queryKey: key })
    },
  })
  const order = applyOrder(
    LED_COLOR_IDS.map((id) => ({ id })),
    q.data?.order ?? [],
  ).map((b) => b.id)
  return { order, move: (from: number, to: number) => save.mutate(moveItem(order, from, to)) }
}

// Перетаскивание кружка палитры во время colorEditing — тот же dnd-kit, что у LedSortableTile выше, но с
// отдельной прозрачной «ручкой» (SortableBlocks.Item в components/sortable-blocks.tsx — тот же приём):
// контент под ней — inert (pointer-events-none), поэтому тап по кружку во время перетаскивания не шлёт
// случайную команду цвета/не открывает системный пикер — хватать можно в любом месте кружка, не только
// за узкий хэндл. Рамка outline-dashed — тот же визуальный язык режима «изменить», что у SensitivityTile/
// SortableBlocks.Item выше по коду
function LedColorSortableItem({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn('relative size-10 shrink-0', isDragging && 'z-30 opacity-80')}>
      <div className='pointer-events-none size-10 select-none' inert>
        {children}
      </div>
      <div
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        role='button'
        aria-label={`Перетащить цвет «${label}»`}
        className='absolute inset-0 z-10 cursor-grab touch-none rounded-full outline-dashed outline-2 outline-offset-2 outline-info/70 active:cursor-grabbing'
      />
    </div>
  )
}

// Диагональная радужная заливка пипетки в нейтральном состоянии (жалоба владельца: сплошной градиент одного
// оттенка всё равно читался как «ещё один цвет из пресетов», а не как отдельная функция выбора цвета) —
// белый кружок с тёмной иконкой внутри держит контраст независимо от того, какая полоса радуги под ним
export const RAINBOW_GRADIENT = 'linear-gradient(135deg, #ef4444, #f97316, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)'

// Следующее значение по кругу: Low → Medium → High → Low… (неизвестное текущее — считаем как «перед первым»)
export const nextSensitivity = (options: string[], current: string | null): string | null => {
  if (options.length === 0) return null
  const i = options.indexOf(current ?? '')
  return options[(i + 1) % options.length]
}

// Чувствительность — одна плитка того же вида, что остальные (а не ряд отдельных плиток или список):
// «1 2 3» = Low/Medium/High, активная цифра зелёная, остальные красные — та же цветовая логика, что у
// ON/OFF выключателей на этой странице (см. StatusText). Тап — по кругу на следующее; в режиме editing
// (та же дашед-рамка, что у TV/MARANTZ/Выключателей) тап по плитке вместо этого открывает редактирование
// вида. Значок «…» в углу — для единообразия с UniTile (та же позиция/размер/стиль, см. universal-pad.tsx),
// но без выпадающего меню: у Sensitivity нет готового UniTile и нечего удалять (не из каталога команд,
// набор фиксирован), поэтому сама кнопка «…» сразу открывает TileDialog, без промежуточного Ellipsis-меню
function SensitivityTile({
  options,
  current,
  busy,
  onPick,
  label,
  icon,
  color,
  editing,
  onEdit,
}: {
  options: string[]
  current: string | null
  busy: boolean
  onPick: (v: string) => void
  label: string
  icon: SceneIcon
  color: SceneColor
  editing: boolean
  onEdit: () => void
}) {
  const idx = options.indexOf(current ?? '')
  const next = nextSensitivity(options, current)
  const Icon = SCENE_ICON[icon] ?? SCENE_ICON.sparkles
  return (
    <div className='relative h-full'>
      <button
        type='button'
        aria-label={editing ? `${label}: подпись, цвет, значок…` : `${label}: ${current ?? '—'} (тап — переключить)`}
        disabled={editing ? false : busy || !next}
        onClick={() => (editing ? onEdit() : next && onPick(next))}
        style={{ touchAction: 'manipulation' }}
        className={cn(
          'flex h-full min-h-20 w-full flex-col justify-between gap-1.5 rounded-2xl p-2 text-left text-white shadow-sm transition-transform duration-100 select-none',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none',
          SCENE_BG[color],
          !editing && (busy || !next) ? 'cursor-not-allowed' : 'active:scale-95',
          editing && 'outline-dashed outline-2 outline-offset-2 outline-info/70',
        )}
      >
        <span className='flex size-7 items-center justify-center rounded-full bg-white/20'>
          <Icon className='size-4' aria-hidden />
        </span>
        <span className='flex min-w-0 flex-col gap-0.5'>
          <span className='flex items-baseline gap-2 text-xl font-extrabold tabular-nums'>
            {[0, 1, 2].map((i) => (
              <span key={i} className={cn('drop-shadow-sm', i === idx ? 'text-emerald-500' : 'text-red-500')}>
                {i + 1}
              </span>
            ))}
          </span>
          <span className='line-clamp-2 text-base leading-tight font-semibold break-words'>{label}</span>
        </span>
      </button>
      {editing && (
        <Button type='button' size='icon' variant='ghost' className='absolute end-1 top-1 size-7 text-white hover:bg-white/20 hover:text-white' aria-label={`Действия с плиткой «${label}»`} onClick={onEdit}>
          <Ellipsis />
        </Button>
      )}
    </div>
  )
}

const HOLD_AFTER_RELEASE_MS = 1500 // как у VolumeKnob: после отпускания недолго показываем своё значение, потом снова живые данные

// Бегунок вместо поля+кнопки «Сохранить»: протяжка пальцем/мышью по треку (тот же приём, что у громкости
// в volume-knob.tsx — pointer capture, значение считаем по доле ширины), отправка — по отпусканию (а не на
// каждое движение). Готового компонента-слайдера в проекте нет, поэтому трек рисуется сам.
// Правка вида (жалоба владельца: «каждый слайдер занимает 2 строки, нужна одна») — подпись и число лежат
// прямо НА треке (abs-overlay), сам трек вдвое толще (h-10, раньше h-3 + отдельная строка текста над ним) и
// без круглого бегунка — только залитая полоса (overflow-hidden на треке сам подрезает прямоугольный край
// заливки под rounded-full, отдельный бордер-радиус заливке не нужен). Перетаскивание не меняется — тот же
// pointer capture на самом треке, просто визуально теперь нет кружка-ручки.
// onChange — необязательный: только для мгновенного ЛОКАЛЬНОГО отклика вызывающей стороны (например, чтобы
// родитель применил размер блока на каждый кадр протяжки, не дожидаясь сети) — сама отправка на сервер всё
// равно только через onCommit по отпусканию (см. LedCard: панель размера блока палитры)
export function RangeSlider({
  label,
  value,
  min,
  max,
  unit,
  busy,
  accent,
  onChange,
  onCommit,
  compact,
  big,
}: {
  /** компактный трек (h-8 вместо h-10) — для блока LED на раскладке UNIVERSAL */
  compact?: boolean
  /** толстый трек под палец (h-12) с крупным значением — единый блок LED (led-block.tsx) */
  big?: boolean
  label: string
  value: number | null
  min: number
  max: number
  unit?: string
  busy: boolean
  accent: string
  onChange?: (v: number) => void
  onCommit: (v: number) => void
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pid = useRef(-1)
  const trackRef = useRef<HTMLDivElement>(null)
  useEffect(() => () => void (hold.current && clearTimeout(hold.current)), [])

  // Math.min/max — на случай, если value/drag когда-нибудь окажется вне [min, max] (устаревший кеш,
  // неожиданный ответ сервера): показывать, например, «255%» при max=100 нельзя ни при каких исходных данных
  const shown = Math.min(max, Math.max(min, drag ?? value ?? min))
  const frac = max > min ? (shown - min) / (max - min) : 0

  const holdValue = (v: number) => {
    if (hold.current) clearTimeout(hold.current)
    setDrag(v)
    hold.current = setTimeout(() => setDrag(null), HOLD_AFTER_RELEASE_MS)
  }
  const valueAt = (clientX: number) => {
    const el = trackRef.current
    if (!el) return shown
    const r = el.getBoundingClientRect()
    const t = r.width > 0 ? (clientX - r.left) / r.width : 0
    return Math.round(min + Math.max(0, Math.min(1, t)) * (max - min))
  }
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (busy) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (hold.current) clearTimeout(hold.current)
    pid.current = e.pointerId
    const v = valueAt(e.clientX)
    setDrag(v)
    onChange?.(v)
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pid.current !== e.pointerId) return
    e.preventDefault()
    const v = valueAt(e.clientX)
    setDrag(v)
    onChange?.(v)
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pid.current !== e.pointerId) return
    pid.current = -1
    const v = valueAt(e.clientX)
    holdValue(v)
    onCommit(v)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (busy) return
    const by: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }
    const v = e.key === 'Home' ? min : e.key === 'End' ? max : e.key in by ? Math.max(min, Math.min(max, shown + by[e.key])) : null
    if (v === null) return
    e.preventDefault()
    holdValue(v)
    onCommit(v)
  }

  return (
    <div
      ref={trackRef}
      role='slider'
      tabIndex={busy ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={shown}
      aria-disabled={busy}
      className={cn(
        // Раньше max-w-56 (14rem) держал трек компактным независимо от ширины блока — владелец попросил
        // обратное: во всю ширину родителя на любом экране (телефон/планшет/десктоп), без отдельного предела.
        // h-10 — вдвое толще прежнего h-3: подпись и значение лежат прямо на треке (overlay ниже), не отдельной
        // строкой. overflow-hidden — обрезает прямоугольную заливку под rounded-full трека, отдельный радиус не нужен
        cn('relative w-full touch-none overflow-hidden rounded-full bg-muted outline-none select-none focus-visible:ring-2 focus-visible:ring-ring', big ? 'h-12' : compact ? 'h-8' : 'h-10'),
        busy ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      {/* Заливка — сплошной цвет без градиента/transition на ширину (отставала/забегала вперёд при протяжке
          на предыдущей версии с анимацией) — ширина всегда равна текущей доле. Без бегунка-кружка: только
          залитая полоса, конец заливки на нужном проценте и есть видимый «край» значения */}
      <div className={cn('pointer-events-none absolute inset-y-0 left-0', accent)} style={{ width: `${frac * 100}%` }} />
      {/* Подпись и число — overlay прямо на треке, не отдельная строка. text-white — трек либо залит
          акцентным цветом (amber/emerald/cyan — все достаточно тёмные для белого текста), либо приглушённым
          bg-muted; drop-shadow-sm держит читаемость текста на границе заливки независимо от того, под какой
          частью (залитой/пустой) оказался каждый кусок текста при любом value */}
      <div className={cn('pointer-events-none absolute inset-0 flex items-center justify-between font-semibold text-white drop-shadow-sm', big ? 'px-4 text-sm' : 'px-3 text-xs')}>
        <span>{label}</span>
        <span className={cn('tabular-nums', big && 'text-lg font-bold')}>
          {shown}
          {unit ?? ''}
        </span>
      </div>
    </div>
  )
}

/** Карточка «LED лента» (лента uac088, протокол uLamp, custom_component uac_ble_light) —
 *  того же вида, что TV/MARANTZ/Выключатели, но не через каталог универсального пульта и не
 *  через реестр «Умного дома»: сущностей select/number/button там нет, поэтому карточка сама
 *  читает и пишет ровно эти 7 сущностей через /api/led/remote (белый список — в haClient.ts). */
export function LedCard() {
  const { data, isError, busy, send } = useLed()
  const { viewOf, save: saveView, pending: viewPending } = useLedView()
  const { order, move } = useLedOrder()
  const { order: colorOrder, move: moveColor } = useLedColorOrder()
  const [editing, setEditing] = useState(false)
  const [colorEditing, setColorEditing] = useState(false)
  const [editTile, setEditTile] = useState<{ id: LedTileId; b: UniButton } | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    move(order.indexOf(String(e.active.id) as LedTileId), order.indexOf(String(e.over.id) as LedTileId))
  }
  const onColorDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    moveColor(colorOrder.indexOf(String(e.active.id)), colorOrder.indexOf(String(e.over.id)))
  }
  const st: DeviceState = {
    receiver: undefined,
    tv: undefined,
    switches: {
      'led-light': data?.light.state ?? 'unavailable',
      'led-dark-scene': data?.darkScene.state ?? 'unavailable',
    },
  }

  const lightOn = data?.light.state === 'on'
  const darkSceneOn = data?.darkScene.state === 'on'
  const lightView = viewOf('led-light')
  const darkSceneView = viewOf('led-dark-scene')
  const sensitivityView = viewOf('led-sensitivity')
  const activateView = viewOf('led-activate')

  const openEdit = (id: LedTileId, v: LedTileView) => setEditTile({ id, b: { id, source: 'switch', command: '', label: v.label, icon: v.icon, color: v.color } })
  const cantRemove = () => toast.info('Эта плитка нельзя удалить — набор карточки «LED лента» фиксирован')

  const tileNodes: Record<LedTileId, React.ReactNode> = {
    'led-light': (
      <UniTile
        b={tile({ id: 'led-light', label: lightView.label, icon: lightView.icon, color: lightView.color })}
        st={st}
        editing={editing}
        busy={busy.has('light')}
        onPress={() => send({ action: 'light', value: lightOn ? 'off' : 'on' }, 'Лента')}
        onEdit={() => openEdit('led-light', lightView)}
        onRemove={cantRemove}
      />
    ),
    'led-dark-scene': (
      <UniTile
        b={tile({ id: 'led-dark-scene', label: darkSceneView.label, icon: darkSceneView.icon, color: darkSceneView.color })}
        st={st}
        editing={editing}
        busy={busy.has('dark_scene')}
        onPress={() => send({ action: 'dark_scene', value: darkSceneOn ? 'off' : 'on' }, 'Dark Scene Enhancement')}
        onEdit={() => openEdit('led-dark-scene', darkSceneView)}
        onRemove={cantRemove}
      />
    ),
    'led-sensitivity': (
      <SensitivityTile
        options={data?.sensitivity.options ?? []}
        current={data?.sensitivity.current ?? null}
        busy={busy.has('sensitivity') || !data?.available}
        onPick={(v) => send({ action: 'sensitivity', value: v }, 'Чувствительность')}
        label={sensitivityView.label}
        icon={sensitivityView.icon}
        color={sensitivityView.color}
        editing={editing}
        onEdit={() => openEdit('led-sensitivity', sensitivityView)}
      />
    ),
    // «Light and Shadow Dream» (button.uac_mblight_activate) — отдельная самостоятельная сущность-кнопка,
    // НЕ effect лампы: light.uac_led_strip умеет только Rainbow как effect, саму сцену MBLight запускает
    // именно button.press этой кнопки (см. ENTITY.activate в backend/led.ts и комментарий там же). Тот же
    // стандарт, что у остальных трёх плиток — вид (подпись/значок/цвет) хранится в led.view/led-activate и
    // редактируется через тот же TileDialog, порядок — через тот же order/LED_TILE_IDS. source: 'scene' (а
    // не 'switch', как у остальных через tile()) — это разовое действие, а не переключатель, UniTile не
    // должен рисовать ему бейдж ON/OFF (см. источник в universal-pad.tsx: бейдж только у source 'switch')
    'led-activate': (
      <UniTile
        b={tile({ id: 'led-activate', label: activateView.label, icon: activateView.icon, color: activateView.color, source: 'scene' })}
        st={st}
        editing={editing}
        busy={busy.has('activate')}
        onPress={() => send({ action: 'activate' }, 'Light and Shadow Dream')}
        onEdit={() => openEdit('led-activate', activateView)}
        onRemove={cantRemove}
      />
    ),
  }
  // Узлы кружков палитры (цвета + пипетка) по id — строятся один раз и переиспользуются и в обычном
  // рендере, и внутри LedColorSortableItem при colorEditing (сам onClick/onChange не меняется в режиме
  // реордера: контент инертен благодаря pointer-events-none+inert в обёртке, отдельный guard не нужен)
  const presetByHexId = new Map(LED_COLOR_PRESETS.map((p) => [p.hex.slice(1), p]))
  const currentColor = data?.color.hex?.toLowerCase() ?? null
  const isCustomColor = currentColor !== null && !LED_COLOR_PRESETS.some((p) => p.hex === currentColor)
  const colorOff = busy.has('color') || !data?.available
  const colorNodes: Record<string, React.ReactNode> = {}
  for (const p of LED_COLOR_PRESETS) {
    const id = p.hex.slice(1)
    colorNodes[id] = (
      <button
        type='button'
        aria-label={p.label}
        title={p.label}
        disabled={colorOff}
        onClick={() => send({ action: 'color', value: p.hex }, 'Цвет ленты')}
        style={{ backgroundColor: p.hex }}
        className={cn(
          'size-10 shrink-0 rounded-full border-2 shadow-sm transition-transform duration-100',
          currentColor === p.hex ? 'border-ring scale-110' : 'border-border/70',
          colorOff && 'cursor-not-allowed opacity-50',
        )}
      />
    )
  }
  colorNodes.pipette = (
    <div className='relative size-10 shrink-0'>
      <input
        type='color'
        value={data?.color.hex ?? '#ffffff'}
        disabled={colorOff}
        onChange={(e) => send({ action: 'color', value: e.target.value }, 'Цвет ленты')}
        aria-label='Произвольный цвет ленты'
        className={cn('absolute inset-0 size-10 cursor-pointer rounded-full opacity-0', colorOff && 'cursor-not-allowed')}
      />
      <div
        aria-hidden
        style={isCustomColor ? { backgroundColor: currentColor } : { background: RAINBOW_GRADIENT }}
        className={cn(
          'pointer-events-none flex size-10 items-center justify-center rounded-full border-2 shadow-sm',
          isCustomColor ? 'border-ring' : 'border-border/70',
          colorOff && 'opacity-50',
        )}
      >
        {isCustomColor ? (
          <Pipette className='size-4' style={{ color: readableOn(currentColor) }} />
        ) : (
          <span className='flex size-6 items-center justify-center rounded-full bg-white shadow-inner'>
            <Pipette className='size-3.5 text-zinc-700' />
          </span>
        )}
      </div>
    </div>
  )

  const tileGrid = (
    <div className='grid grid-cols-2 gap-2 @[26rem]:grid-cols-3 @[42rem]:grid-cols-4'>
      {order.map((id) => (editing ? <LedSortableTile key={id} id={id}>{tileNodes[id]}</LedSortableTile> : <Fragment key={id}>{tileNodes[id]}</Fragment>))}
    </div>
  )

  return (
    <section className='space-y-2 rounded-xl border p-2' aria-label='UNIVERSAL: LED лента'>
      <div className='flex items-center justify-between gap-2 px-1'>
        <h2 className='text-sm font-extrabold text-info'>LED лента</h2>
        <div className='flex items-center gap-2'>
          {!data?.available && <NoData reason={isError ? 'ошибка запроса' : 'Home Assistant недоступен'} />}
          {/* Та же иконка-кнопка, что у TV/Выключателей/Marantz (Column в index.tsx) — переключает editing,
              который здесь раскрывает не добавление/удаление (набор сущностей фиксирован, нет каталога
              команд, см. ENTITY в backend/led.ts), а перетаскивание плиток местами (как у TV/MARANTZ/
              Выключателей) и редактирование ВИДА трёх плиток (подпись/значок/цвет) — через тот же TileDialog,
              что у остальных карточек. Бегунки «Сегменты»/«Насыщенность»/«Яркость» и цвет ленты ниже не входят
              в этот режим (у них нет подписи/значка/цвета и фиксированное место) */}
          <Button
            type='button'
            size='icon'
            variant='ghost'
            className='size-6 rounded-full border border-border/70 text-muted-foreground hover:bg-muted/50'
            disabled={!data}
            onClick={() => setEditing((v) => !v)}
            aria-pressed={editing}
            aria-label={editing ? 'Готово — LED лента' : 'Изменить вид плиток «LED лента»'}
          >
            {editing ? <Check className='size-3.5' /> : <LayoutGrid className='size-3.5' />}
          </Button>
        </div>
      </div>

      <div className='@container'>
        {editing ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={order} strategy={rectSortingStrategy}>
              {tileGrid}
            </SortableContext>
          </DndContext>
        ) : (
          tileGrid
        )}

        {/* Палитра + 3 бегунка. РАНЬШЕ блок был обёрнут в такой же grid-cols-2/3/4, что у tileGrid выше, с
            col-span-2 — «блок всегда ровно в ширину ДВУХ плиток-кнопок». Это ломало адаптивность: доля
            col-span-2 от общей ширины падает на каждом шаге брейкпоинта (2/2 → 2/3 → 2/4), поэтому ПРИ РОСТЕ
            контейнера блок на переходе через @[26rem]/@[42rem] резко СУЖАЛСЯ (скачком, не монотонно) —
            кружки «Цвет ленты» переносились на лишнюю строку, хотя место рядом в контейнере просто пустовало
            (жалоба владельца: на широком варианте видно свободное место, а ряд всё равно перенесён). Теперь
            блок — простой div на всю ширину @container, как и tileGrid выше (та же логика: сумма колонок
            tileGrid = 100% ширины контейнера, без col-span-дроби) — ширина растёт монотонно вместе с
            контейнером, кружки (flex-wrap ниже) сами используют всё доступное место без лишних переносов.
            Рамка (border + bg-muted/30) — тот же приём, что у других блоков на вкладке «Универсальный», см.
            ping-card.tsx/logs.tsx. Ручной resize блока (led.paletteSize) убран целиком (owner: источник двух
            предыдущих багов — пропадающая «Яркость» и пустота снизу) — блок всегда естественной высоты по
            контенту, ширина — 100% контейнера, без inline-style */}
        <div
          className={cn(
            'relative mt-1 space-y-3 rounded-xl border bg-muted/30 p-3',
            // Рамка на весь блок в colorEditing — тот же визуальный язык, что у editing-режима остальных
            // 4 плиток карточки (outline-dashed outline-2 outline-offset-2 outline-info/70, см. UniTile/
            // SensitivityTile выше) — единое состояние «сейчас редактирую» видно на уровне всего блока, а
            // не только по пунктиру вокруг отдельных кружков (тот остаётся как есть, это не взаимоисключает)
            colorEditing && 'outline-dashed outline-2 outline-offset-2 outline-info/70',
          )}
        >
          {/* Декоративная иконка-якорь (Palette) в левом верхнем углу блока убрана по просьбе владельца —
          она была чисто декоративным маркером, без функции переключения вида (та — кнопка реордера справа,
          см. ниже). После удаления строка кружков больше не резервирует под неё отступ слева (было pl-8,
          теперь ряд начинается от базового p-3 контейнера, как и ряды бегунков ниже) */}
          {/* Цвет ленты — набор готовых кнопок (чистые HEX, см. LED_COLOR_PRESETS выше) для частых оттенков
          плюс произвольный цвет — элемент той же сетки (gap-4 у всех одинаковый — в обоих режимах
          одинаковый и достаточно просторный, owner: gap-3 выглядел слишком плотно). Кнопка реордера —
          абсолютно позиционирована в углу блока (как раньше resize/пипетка), но теперь с pr-резервом на
          самой строке кружков (pr-10), поэтому НЕ заезжает под первый ряд (проверено: без резерва была бы
          ровно та же ошибка, что чинили для пипетки раньше) — и при этом верхний паддинг блока остаётся
          минимальным (только базовый p-3 контейнера), без отдельной строки-«вешалки» под кнопку, которая
          раньше создавала лишний воздух сверху. Кнопка НЕ перекрывается с внешней кнопкой заголовка
          карточки (та — в шапке секции, эта — в углу именно этого блока, разнесены на ~220px по
          вертикали — проверено Playwright). Сам input остаётся в DOM и лежит поверх кружка пипетки
          (absolute inset-0) — так открытие системного color picker'а работает обычным кликом, без
          ref/programmatic click. Декоративный кружок пипетки: если текущий цвет не совпадает ни с одним
          пресетом — закрашивается этим цветом (как у пресетов), иначе — радужная заливка (RAINBOW_GRADIENT
          выше) с белым кружком-иконкой внутри. Все кнопки шлют один и тот же action: 'color' сразу по
          тапу/выбору, без отдельной кнопки «Сохранить» */}
          <Button
            type='button'
            size='icon'
            variant='ghost'
            className='absolute right-2 top-2 z-20 size-6 rounded-full border border-border/70 text-muted-foreground hover:bg-muted/50'
            disabled={!data}
            onClick={() => setColorEditing((v) => !v)}
            aria-pressed={colorEditing}
            aria-label={colorEditing ? 'Готово — порядок цветов' : 'Изменить порядок цветов «Цвет ленты»'}
          >
            {colorEditing ? <Check className='size-3.5' /> : <LayoutGrid className='size-3.5' />}
          </Button>
          {colorEditing ? (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onColorDragEnd}>
              <SortableContext items={colorOrder} strategy={rectSortingStrategy}>
                <div className='flex flex-wrap items-center gap-4 pr-10'>
                  {colorOrder.map((id) => (
                    <LedColorSortableItem key={id} id={id} label={id === 'pipette' ? 'Произвольный цвет' : (presetByHexId.get(id)?.label ?? id)}>
                      {colorNodes[id]}
                    </LedColorSortableItem>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          ) : (
            <div className='flex flex-wrap items-center gap-4 pr-10'>
              {colorOrder.map((id) => (
                <Fragment key={id}>{colorNodes[id]}</Fragment>
              ))}
            </div>
          )}
          {/* Порядок — Насыщенность/Сегменты/Яркость (жалоба владельца: было Яркость/Сегменты/Насыщенность) */}
          <RangeSlider
            label='Насыщенность'
            value={data?.saturation.value ?? null}
            min={data?.saturation.min ?? 0}
            max={data?.saturation.max ?? 100}
            unit='%'
            busy={busy.has('saturation') || !data?.available}
            accent='bg-cyan-500'
            onCommit={(v) => send({ action: 'saturation', value: v }, 'Насыщенность')}
          />
          <RangeSlider
            label='Число сегментов'
            value={data?.segments.value ?? null}
            min={data?.segments.min ?? 1}
            max={data?.segments.max ?? 14}
            busy={busy.has('segments') || !data?.available}
            accent='bg-emerald-500'
            onCommit={(v) => send({ action: 'segments', value: v }, 'Число сегментов')}
          />
          <RangeSlider
            label='Яркость'
            value={data?.brightness.value ?? null}
            min={data?.brightness.min ?? 0}
            max={data?.brightness.max ?? 100}
            unit='%'
            busy={busy.has('brightness') || !data?.available}
            accent='bg-amber-500'
            onCommit={(v) => send({ action: 'brightness', value: v }, 'Яркость')}
          />
        </div>
      </div>

      {editTile && (
        <TileDialog
          b={editTile.b}
          title={`Плитка «${editTile.b.label}»`}
          pending={viewPending}
          onSave={(v) => {
            saveView(editTile.id, { label: v.label, icon: v.icon, color: v.color })
            setEditTile(null)
          }}
          onClose={() => setEditTile(null)}
        />
      )}
    </section>
  )
}
