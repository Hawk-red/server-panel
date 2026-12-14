import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AxiosError } from 'axios'
import { ArrowDownRight, ArrowUpRight, Battery, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, BatteryWarning, Check, Ellipsis, LayoutGrid, Lightbulb, Plug, Thermometer, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { applyOrder, moveItem } from '@/lib/layout-order'
import { type DeyeGrid, type DeyeHistory, type DeyeStatus, type DeyeTileId, type DeyeTileView, type DeyeViewMap } from '@/lib/deye'
import type { UniButton } from '@/lib/universal-pad'
import { bandsIn, clock, DEYE_PERIODS, fmtAmp, fmtSpan, fmtVolt, maxOf, movingAverage, periodSeconds, periodTitle, presence, splitFlow, tickStep, windowDelay, type DeyePeriod } from '@/lib/deye-chart'
import { formatPercent, formatPower } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { SceneColor } from '@/lib/smarthome'
import { NoData } from '@/components/no-data'
import { Button } from '@/components/ui/button'
import { TileDialog } from './dialogs'
import { TimeChart } from './deye-chart'

// Hex тех же 10 цветов SCENE_COLORS (палитра Tailwind 600, совпадает с SCENE_BG у остальных плиток). Локальная
// копия, а не импорт из lib/volume-layout.ts (там такая же таблица для «Громкости»): карточки вкладки
// самодостаточны, и коммит Deye не тянет за собой файлы другой карточки
const SCENE_COLOR_HEX: Record<SceneColor, string> = {
  green: '#16a34a',
  red: '#dc2626',
  magenta: '#c026d3',
  blue: '#2563eb',
  brown: '#92400e',
  emerald: '#059669',
  violet: '#7c3aed',
  orange: '#f97316',
  slate: '#475569',
  cyan: '#0891b2',
}

const errText = (e: unknown, fallback: string) => ((e instanceof AxiosError ? (e.response?.data as { message?: string } | undefined)?.message : null) ?? fallback)

function useDeye() {
  const q = useQuery({ queryKey: ['deye-status'], queryFn: async () => (await api.get<DeyeStatus>('/deye/status')).data, refetchInterval: 3000 })
  return { data: q.data, isError: q.isError }
}

// Период графиков: одна настройка на вкладку (графики, спарклайны, макс./мин. по одному ряду), хранится на сервере
// (settings, deye.historyHours): 6/12/24 ч или живые 5 минут. Сервер отвечает { hours } или { minutes: 5 }
const DEFAULT_PERIOD: DeyePeriod = 12
type PeriodBody = { hours?: number; minutes?: number }
const fromBody = (b: PeriodBody | undefined): DeyePeriod => (b?.minutes === 5 ? 'live' : b?.hours === 6 || b?.hours === 12 || b?.hours === 24 ? b.hours : DEFAULT_PERIOD)
const toBody = (p: DeyePeriod): PeriodBody => (p === 'live' ? { minutes: 5 } : { hours: p })

function useDeyePeriod() {
  const qc = useQueryClient()
  const key = ['deye-period']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<PeriodBody>('/deye/period')).data, staleTime: 5 * 60_000 })
  const mut = useMutation({
    mutationFn: async (p: DeyePeriod) => (await api.put<PeriodBody>('/deye/period', toBody(p))).data,
    onMutate: async (p) => qc.setQueryData(key, toBody(p)),
    onError: (e) => {
      toast.error(errText(e, 'Период графиков не сохранился'))
      qc.invalidateQueries({ queryKey: key })
    },
  })
  // settled: пока сохранённый период не пришёл, историю не запрашиваем (иначе сначала 12 ч, через миг — другой)
  return { period: fromBody(q.data), settled: !q.isPending, set: (p: DeyePeriod) => mut.mutate(p) }
}

// Живые 5 минут — сырые точки, обновление раз в 2.5 с (как пишет poller.py; график сам плавно едет между
// обновлениями, см. deye-chart.tsx); периоды в часах — раз в 30 с.
// keepPreviousData — при переключении на экране прежний ряд (притушен), а не пустые графики
function useDeyeHistory(period: DeyePeriod, enabled: boolean) {
  const live = period === 'live'
  const q = useQuery({
    queryKey: ['deye-history', period, live],
    queryFn: async () => (await api.get<DeyeHistory>('/deye/history', { params: live ? { minutes: 5 } : { hours: period } })).data,
    refetchInterval: live ? 2500 : 30_000,
    staleTime: live ? 0 : 15_000,
    placeholderData: keepPreviousData,
    enabled,
  })
  return { data: q.data, stale: q.isPlaceholderData }
}

/** Свет есть / нет (по напряжению сети, интервалы считает deye-monitor) — раз в 10 с */
function useDeyeGrid() {
  const q = useQuery({ queryKey: ['deye-grid'], queryFn: async () => (await api.get<DeyeGrid>('/deye/grid')).data, refetchInterval: 10_000 })
  return q.data
}

/** Переключатель периода «5 мин · 6ч · 12ч · 24ч» — группа Button size=sm, активная — default, aria-pressed */
function PeriodSwitch({ period, onChange }: { period: DeyePeriod; onChange: (p: DeyePeriod) => void }) {
  return (
    <div role='group' aria-label='Период графиков' className='flex gap-1'>
      {DEYE_PERIODS.map((p) => (
        <Button key={p} type='button' size='sm' variant={p === period ? 'default' : 'outline'} aria-pressed={p === period} className='h-7 px-2.5 text-xs tabular-nums' onClick={() => onChange(p)}>
          {periodTitle(p)}
        </Button>
      ))}
    </div>
  )
}

// Все 9 плиток — для вида (подпись/цвет, DEFAULT_VIEW ниже, правится TileDialog). Перетаскиваются только 4
// «мелкие» внизу; остальные 5 — в трёх фиксированных группах (Батарея/Нагрузка/Сеть, см. *Group ниже)
const DEYE_SMALL_IDS: DeyeTileId[] = ['deye-battery-soc', 'deye-battery-temperature', 'deye-daily-charge', 'deye-daily-discharge']

// Вид по умолчанию — до первой правки владельцем через TileDialog. Значок (icon) здесь хранится только ради
// совместимости с форматом deye.view/TileDialog — карточка его НЕ показывает: у Deye свой набор значков
// lucide, зависящий от состояния (см. «Значки» ниже), выбор значка в TileDialog для Deye скрыт (hideIcon).
// Цвета подобраны по контрасту внутри пары на общем графике (тон по кругу Hue из SCENE_COLOR_HEX):
//   Батарея:  Ток(red,0°) / Напряжение(blue,221°)              — разница 139°
//   Нагрузка: Квартира(emerald,162°) / Батарея(brown,25°) — разница 137°
//   Сеть:     Сеть(orange,24°) / Частота(cyan,192°)             — разница 168° (эталон владельца)
const DEFAULT_VIEW: Record<DeyeTileId, DeyeTileView> = {
  'deye-grid-power': { label: 'Сеть', icon: 'socket', color: 'orange' },
  'deye-battery-power': { label: 'Батарея', icon: 'power', color: 'brown' },
  'deye-battery-soc': { label: 'Уровень заряда', icon: 'volume', color: 'green' },
  'deye-battery-voltage': { label: 'Напряжение батареи', icon: 'monitor', color: 'blue' },
  'deye-battery-current': { label: 'Ток батареи', icon: 'sparkles', color: 'red' },
  'deye-battery-temperature': { label: 'Температура', icon: 'flame', color: 'violet' },
  'deye-load-power': { label: 'Квартира', icon: 'lightbulb', color: 'emerald' },
  'deye-daily-charge': { label: 'Заряжено сегодня', icon: 'laptop', color: 'magenta' },
  'deye-daily-discharge': { label: 'Отдано сегодня', icon: 'smartphone', color: 'slate' },
}

function useDeyeView() {
  const qc = useQueryClient()
  const key = ['deye-view']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<DeyeViewMap>('/deye/view')).data, staleTime: 60_000 })
  const mut = useMutation({
    mutationFn: async (v: { id: DeyeTileId; view: DeyeTileView }) => (await api.put<DeyeViewMap>(`/deye/view/${v.id}`, v.view)).data,
    onSuccess: (d) => qc.setQueryData(key, d),
    onError: (e) => toast.error(errText(e, 'Не удалось сохранить вид плитки')),
  })
  const viewOf = (id: DeyeTileId): DeyeTileView => q.data?.[id] ?? DEFAULT_VIEW[id]
  return { viewOf, save: (id: DeyeTileId, v: DeyeTileView) => mut.mutate({ id, view: v }), pending: mut.isPending }
}

// Порядок 4 мелких плиток — общий механизм /api/layout/:page, свой page-ключ (как LED_ORDER_PAGE в led-card.tsx)
const DEYE_ORDER_PAGE = 'deye-tiles'

function useDeyeOrder() {
  const qc = useQueryClient()
  const key = ['layout', DEYE_ORDER_PAGE]
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ order: string[] }>(`/layout/${DEYE_ORDER_PAGE}`)).data, staleTime: 5 * 60_000 })
  const save = useMutation({
    mutationFn: async (order: string[]) => (await api.put<{ order: string[] }>(`/layout/${DEYE_ORDER_PAGE}`, { order })).data,
    onMutate: async (order) => qc.setQueryData(key, { order }),
    onError: () => {
      toast.error('Порядок плиток не сохранился')
      qc.invalidateQueries({ queryKey: key })
    },
  })
  const order = applyOrder(
    DEYE_SMALL_IDS.map((id) => ({ id })),
    q.data?.order ?? [],
  ).map((b) => b.id)
  return { order, move: (from: number, to: number) => save.mutate(moveItem(order, from, to)) }
}

function DeyeSortableTile({ id, children }: { id: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={isDragging ? 'z-30 opacity-80' : undefined} {...attributes} {...listeners}>
      {children}
    </div>
  )
}

// ─── Значки ──────────────────────────────────────────────────────────────────────────────────────────────
// Свой набор lucide, а не общий SCENE_ICONS (четвёртый раунд UX-ревью): в общем наборе нет батареи/молнии/
// стрелок, а часть значков у Deye зависит от состояния (заряд/разряд, уровень SOC) — статичный выбор в
// TileDialog этого не выразит. Расширять SCENE_ICONS ради одной карточки не стал: батареи и молнии засорили бы
// выбор значков у TV/MARANTZ/LED, где они не нужны. Повторы допустимы (Сеть/Частота — обе вилка): смысл важнее.
type IconComp = React.ComponentType<{ className?: string; style?: React.CSSProperties }>

// Молния и РЯДОМ (не поверх — наложенная в угол выглядела криво, пятый раунд) диагональная стрелка того же
// размера: ↘ — энергия пришла (заряжено), ↗ — ушла (отдано). className (размер) применяется к каждому значку
// отдельно, поэтому пара занимает две ширины значка, а не сжимается в одну
function ZapArrow({ dir, className, style }: { dir: Dir; className?: string; style?: React.CSSProperties }) {
  const A = dir === 'in' ? ArrowDownRight : ArrowUpRight
  return (
    <span className='inline-flex shrink-0 items-center' style={style} aria-hidden>
      <Zap className={className} />
      <A className={className} strokeWidth={2.5} />
    </span>
  )
}
const ZapIn: IconComp = (p) => <ZapArrow dir='in' {...p} />
const ZapOut: IconComp = (p) => <ZapArrow dir='out' {...p} />

function socIcon(soc: number | null | undefined): IconComp {
  if (soc == null) return Battery
  if (soc >= 70) return BatteryFull
  if (soc >= 35) return BatteryMedium
  if (soc >= 15) return BatteryLow
  return BatteryWarning
}

// ─── Направление энергии и форматы ────────────────────────────────────────────────────────────────────────
// Знаки проверены по истории deye-monitor (неделя, 2026-12-12): battery_power/current < 0 — ЗАРЯД, > 0 — РАЗРЯД
// (знаки тока и мощности совпадают во всех 229 тыс. строках); grid_power > 0 — берём ИЗ сети, < 0 — отдаём В сеть
// (за неделю 5 точек до −16 Вт — шум). На графиках всё по модулю (см. splitFlow в lib/deye-chart.ts)
type Dir = 'in' | 'out'
const fmtFreq = (v: number) => `${v.toFixed(1)} Гц`
// Частота — мелким текстом в строке «Сеть», цветом только при отклонении от 50 Гц больше ±0.2 Гц
const FREQ_NOMINAL = 50
const FREQ_WARN_DEV = 0.2
// Порог «батарея полная»: BMS часто держит 99–100% и дёргается между ними
const SOC_FULL = 99

// ─── Кривая спарклайна ───────────────────────────────────────────────────────────────────────────────────
function smoothPath(points: { x: number; y: number }[]) {
  if (points.length < 2) return ''
  if (points.length === 2) return `M${points[0].x},${points[0].y} L${points[1].x},${points[1].y}`
  let d = `M${points[0].x},${points[0].y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? 0 : i - 1]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1]
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)}`
  }
  return d
}
// ─── Температура: цвет по состоянию ──────────────────────────────────────────────────────────────────────
// Батарея — LiFePO4 16S (напряжение за неделю 48.5–57.5 В при номинале 51.2 В). Ориентиры для LiFePO4:
// рабочий оптимум до ~35 °C; 35–45 °C — допустимо, но ускоряет старение («тепло»); заряд выше 45 °C
// большинство BMS уже ограничивает или запрещает («горячо»). Отдельно: заряд НИЖЕ 0 °C для LiFePO4 вреден
// (литиевое осаждение) — поэтому четвёртое состояние «холодно» (пятый раунд): ниже 5 °C — синий, запас до
// нуля, чтобы предупреждение было видно до того, как BMS запретит заряд.
const TEMP_COLD_C = 5
const TEMP_WARM_C = 35
const TEMP_HOT_C = 45
// Датчик иногда отдаёт −100 °C (мусор, 521 точка из 229 тыс. за неделю) — такие значения не показываем
// и выкидываем из спарклайна, иначе одна точка сплющивает весь график в линию, а цвет стал бы «норма»
const TEMP_VALID_MIN_C = -40
const tempValid = (t: number | null | undefined): t is number => t != null && t > TEMP_VALID_MIN_C
function tempColor(t: number): string {
  if (t >= TEMP_HOT_C) return SCENE_COLOR_HEX.red
  if (t >= TEMP_WARM_C) return SCENE_COLOR_HEX.orange
  if (t < TEMP_COLD_C) return SCENE_COLOR_HEX.blue
  return SCENE_COLOR_HEX.green
}

// «Живость» данных: лёгкая подсветка числа при РЕАЛЬНОМ изменении значения, не на каждый тик опроса
function usePulseOnChange(value: string): boolean {
  const [pulse, setPulse] = useState(false)
  const prev = useRef(value)
  useEffect(() => {
    if (prev.current === value) return
    prev.current = value
    setPulse(true)
    const t = setTimeout(() => setPulse(false), 450)
    return () => clearTimeout(t)
  }, [value])
  return pulse
}

/** Мини-спарклайн тренда под числом мелкой плитки (24ч) — декоративный, без тултипа и осей */
function Sparkline({ data, color }: { data: number[]; color: string }) {
  if (data.length < 2) return null
  const smooth = movingAverage(data, 4)
  const min = Math.min(...smooth)
  const max = Math.max(...smooth)
  const span = Math.max(1e-6, max - min)
  const pts = smooth.map((v, i) => ({ x: (i / (smooth.length - 1)) * 100, y: 100 - ((v - min) / span) * 90 - 5 }))
  const gid = `deye-spark-${color.slice(1)}`
  return (
    <svg viewBox='0 0 100 100' preserveAspectRatio='none' data-spark className='h-6 w-full overflow-visible' aria-hidden>
      <defs>
        <linearGradient id={gid} x1='0' y1='0' x2='0' y2='1'>
          <stop offset='0%' stopColor={color} stopOpacity='0.35' />
          <stop offset='100%' stopColor={color} stopOpacity='0' />
        </linearGradient>
      </defs>
      <path d={`${smoothPath(pts)} L100,100 L0,100 Z`} fill={`url(#${gid})`} stroke='none' />
      <path d={smoothPath(pts)} fill='none' stroke={color} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
    </svg>
  )
}

/** Мелкая плитка внизу (SOC, температура, суточные итоги): значок + подпись, число, при showTrend — спарклайн.
 *  big — для SOC: процент — главная цифра этой плитки, крупнее остальных. accent приходит готовым hex (у
 *  температуры он зависит от значения, а не от вида плитки). В режиме editing — тап открывает TileDialog */
function ReadingTile({
  label,
  value,
  Icon,
  accent,
  available,
  editing,
  onEdit,
  history,
  showTrend = true,
  big,
  tint,
}: {
  label: string
  value: string
  Icon: IconComp
  accent: string
  available: boolean
  editing: boolean
  onEdit: () => void
  history: number[]
  showTrend?: boolean
  big?: boolean
  /** Окрасить само число цветом accent (температура: цвет — это и есть смысл, норма/тепло/горячо) */
  tint?: boolean
}) {
  const pulse = usePulseOnChange(value)
  return (
    <div className='relative h-full'>
      <button
        type='button'
        disabled={!editing}
        aria-label={editing ? `${label}: подпись, цвет…` : `${label}: ${value}`}
        title={editing ? undefined : label}
        onClick={editing ? onEdit : undefined}
        style={{ touchAction: 'manipulation', borderTopColor: available || editing ? accent : undefined, borderTopWidth: 2 }}
        className={cn(
          '@container flex h-full min-h-20 w-full flex-col gap-1 rounded-xl border bg-card p-2.5 text-left shadow-sm select-none',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none',
          !available && !editing && 'opacity-50',
          available && 'opacity-90',
          editing ? 'cursor-pointer outline-dashed outline-2 outline-offset-2 outline-info/70' : 'cursor-default',
        )}
      >
        <span className='flex items-center gap-1.5 text-xs font-medium text-muted-foreground'>
          <Icon className='size-3.5 shrink-0' style={available || editing ? { color: accent } : undefined} />
          <span className='line-clamp-1 break-words'>{label}</span>
        </span>
        <span
          className={cn('-mx-1 rounded px-1 tabular-nums transition-colors duration-300', big ? 'text-2xl font-extrabold @[11rem]:text-4xl' : 'text-base font-bold @[11rem]:text-2xl', pulse && 'bg-info/20')}
          style={(big || tint) && available ? { color: accent } : undefined}
        >
          {value}
        </span>
        {showTrend && (
          <div className='-mb-1 flex min-h-0 flex-1 flex-col justify-end overflow-hidden'>
            <Sparkline data={history} color={accent} />
          </div>
        )}
      </button>
      {editing && (
        <Button type='button' size='icon' variant='ghost' className='absolute end-1 top-1 size-7 text-muted-foreground hover:bg-muted' aria-label={`Действия с плиткой «${label}»`} onClick={onEdit}>
          <Ellipsis />
        </Button>
      )}
    </div>
  )
}

// ─── Графики (2026-12-12, правки владельца по iPad) ──────────────────────────────────────────────────────
// Всё от нуля вверх: у величин с направлением две серии по модулю разного цвета (заряд/разряд, из сети/в сеть),
// никаких «ниже нуля». Ось времени — настоящие часы по Киеву, курсор под пальцем общий для всех графиков
// (TimeChart и DeyeCursorProvider — deye-chart.tsx, математика — lib/deye-chart.ts).
/** Вкладка «Deye» (deye-tab.tsx): группы растягиваются на высоту своего блока, графики занимают остаток */
export const DeyeFill = createContext(false)

const CHARGE = SCENE_COLOR_HEX.green
const DISCHARGE = SCENE_COLOR_HEX.orange
const TO_GRID = SCENE_COLOR_HEX.cyan
// Пороги «около нуля» — по реальному шуму в простое: полная батарея держит подзаряд ~39 Вт / ~0.75 А
// (ток батареи больше не рисуется линией — только числом в шапке, поэтому порога по току нет)
const BATT_THR_W = 60
const GRID_THR_W = 20

/** Рамка группы: внешняя плитка + внутренняя подложка; @container — шапка переносится на узкой ширине */
function GroupFrame({ children, label }: { children: React.ReactNode; label: string }) {
  const fill = useContext(DeyeFill)
  return (
    <section aria-label={label} className={cn('w-full rounded-xl border bg-card p-2.5', fill && 'flex h-full flex-col')}>
      <div className={cn('@container rounded-lg bg-muted/25 p-2.5', fill ? 'flex min-h-0 flex-1 flex-col gap-2' : 'space-y-2')}>{children}</div>
    </section>
  )
}

type HeadValue = { text: string; color?: string }
/** Шапка группы одной строкой: [значок Название] [состояние цветом серии] [доп.] … [макс./мин. справа] */
function GroupHead({ Icon, title, value, extra, stats, color }: { Icon: IconComp; title: string; value: HeadValue[]; extra?: React.ReactNode; stats: HeadValue[]; color: string }) {
  const pulse = usePulseOnChange(value.map((v) => v.text).join('|'))
  return (
    <div className='flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card px-3 py-2 @[30rem]:flex-nowrap'>
      <span className='flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground'>
        <span className='flex size-6 shrink-0 items-center justify-center rounded-full' style={{ backgroundColor: `${color}26` }}>
          <Icon className='size-4' style={{ color }} />
        </span>
        {title}
      </span>
      <span className={cn('-mx-1 flex min-w-0 flex-wrap items-baseline gap-x-2 rounded px-1 transition-colors duration-300', pulse && 'bg-info/20')}>
        {value.map((v) => (
          <span key={v.text} className={cn('text-lg font-bold whitespace-nowrap tabular-nums', !v.color && 'text-muted-foreground')} style={v.color ? { color: v.color } : undefined}>
            {v.text}
          </span>
        ))}
        {extra}
      </span>
      {stats.length > 0 && (
        <span className='ml-auto shrink-0 self-center text-right text-[10px] leading-tight text-muted-foreground tabular-nums'>
          {stats.map((s) => (
            <span key={s.text} className='block whitespace-nowrap' style={s.color ? { color: s.color } : undefined}>
              {s.text}
            </span>
          ))}
        </span>
      )}
    </div>
  )
}

type GroupProps = { available: boolean; history?: DeyeHistory; data?: DeyeStatus; viewOf: (id: DeyeTileId) => DeyeTileView; period: DeyePeriod; grid?: DeyeGrid }

/** Общее для трёх графиков: окно, шаг меток, отставание правого края, сглаживание. Живой режим — лёгкое скользящее
 *  среднее по 4 точкам (шум датчика тока ±1–2 А не выглядит пилой), периоды в часах — по 3 */
function chartBase(history: DeyeHistory | undefined, period: DeyePeriod) {
  const win = period === 'live' ? 4 : 3
  return {
    ts: history?.ts ?? [],
    span: periodSeconds(period),
    step: tickStep(period),
    live: period === 'live',
    delay: windowDelay(period),
    sm: (a: number[] | undefined) => movingAverage(a ?? [], win),
  }
}

/** Мин–макс за период числами: «51.2–53.3 V» (одинаковые — одно число) */
function rangeText(vals: number[], fmt: (v: number) => string, unit: string): string {
  const ok = vals.filter((v) => Number.isFinite(v) && v !== 0)
  if (!ok.length) return ''
  const lo = fmt(Math.min(...ok))
  const hi = fmt(Math.max(...ok))
  return lo === hi ? lo : `${lo.replace(` ${unit}`, '')}–${hi}`
}

/** Батарея (2026-12-14, переделка по скриншоту владельца): главная величина — мощность, заряд и разряд двумя
 *  сериями от нуля вверх с заливкой (как «Квартира» и «Сеть»). Ток и напряжение — числами в шапке с мин/макс за
 *  период, а не линиями поверх: прежняя линия напряжения со шкалой «мин…макс за период» растягивала шум
 *  53.25↔53.28 V на всю высоту и выглядела пилой. Около нуля (|P| < 60 Вт) — покой, не дрожание цветов */
function BatteryGroup({ available, history, data, period }: GroupProps) {
  const fill = useContext(DeyeFill)
  const b = chartBase(history, period)
  const pow = b.sm(history?.batteryPower)
  const cur = b.sm(history?.batteryCurrent)
  const volts = history?.batteryVoltage ?? []
  const [pCh, pDis] = splitFlow(pow, BATT_THR_W, true)
  // максимумы — по сырому ряду (сглаживание срезает пики) вместе с текущим значением
  const [rawPCh, rawPDis] = splitFlow(history?.batteryPower ?? [], BATT_THR_W, true)
  const p = data?.batteryPower.value
  const c = data?.batteryCurrent.value
  const soc = data?.batterySoc.value
  const v = data?.batteryVoltage.value
  const charging = p != null && p <= -BATT_THR_W
  const discharging = p != null && p >= BATT_THR_W
  const state: HeadValue = !available || p == null
    ? { text: '—' }
    : charging
      ? { text: `Заряд ${formatPower(-p)}`, color: CHARGE }
      : discharging
        ? { text: `Разряд ${formatPower(p)}`, color: DISCHARGE }
        : soc != null && soc >= SOC_FULL
          ? { text: 'Заряжена', color: CHARGE }
          : { text: 'Покой' }
  const maxCh = maxOf(rawPCh, charging ? -p! : 0)
  const maxDis = maxOf(rawPDis, discharging ? p! : 0)
  const stats: HeadValue[] = []
  if (maxCh > 0) stats.push({ text: `макс. заряд ${formatPower(maxCh)}`, color: CHARGE })
  if (maxDis > 0) stats.push({ text: `макс. разряд ${formatPower(maxDis)}`, color: DISCHARGE })
  const vRange = rangeText(volts, fmtVolt, 'V')
  const aMax = Math.max(0, ...(history?.batteryCurrent ?? []).map(Math.abs), c != null ? Math.abs(c) : 0)
  const extra = available && (v != null || c != null) && (
    <span className='flex flex-wrap items-baseline gap-x-2 text-xs font-medium text-muted-foreground tabular-nums' data-deye-battery-numbers>
      {v != null && (
        <span title='Напряжение батареи; в скобках — мин–макс за период'>
          <span className='text-sm font-semibold text-foreground'>{fmtVolt(v)}</span>
          {vRange && <span className='ml-1'>({vRange})</span>}
        </span>
      )}
      {c != null && (
        <span title='Ток батареи; в скобках — наибольший за период'>
          <span className='text-sm font-semibold text-foreground'>{fmtAmp(Math.abs(c))}</span>
          {aMax > 0 && <span className='ml-1'>(макс. {fmtAmp(aMax)})</span>}
        </span>
      )}
    </span>
  )
  return (
    <GroupFrame label='Батарея'>
      <GroupHead Icon={charging ? BatteryCharging : Battery} title='Батарея' color={discharging ? DISCHARGE : CHARGE} value={[state]} extra={extra} stats={stats} />
      <TimeChart
        label='Батарея: мощность заряда и разряда'
        ts={b.ts}
        span={b.span}
        step={b.step}
        live={b.live}
        delay={b.delay}
        fill={fill}
        floor={100}
        series={[
          { key: 'charge', color: CHARGE, values: pCh },
          { key: 'discharge', color: DISCHARGE, values: pDis },
        ]}
        leftFmt={formatPower}
        tip={(i) => [
          pCh[i] > 0 ? { text: `Заряд ${formatPower(pCh[i])}`, color: CHARGE } : pDis[i] > 0 ? { text: `Разряд ${formatPower(pDis[i])}`, color: DISCHARGE } : { text: 'Покой' },
          { text: `${fmtAmp(Math.abs(cur[i] ?? 0))} · ${fmtVolt(volts[i] ?? 0)}` },
        ]}
      />
    </GroupFrame>
  )
}

/** Квартира: только потребление (load_power), одна серия от нуля вверх. Редкие −89 Вт в данных — погрешность
 *  датчика, для показа обрезаем до 0 */
function LoadGroup({ available, history, data, viewOf, period }: GroupProps) {
  const fill = useContext(DeyeFill)
  const b = chartBase(history, period)
  const lv = viewOf('deye-load-power')
  const color = SCENE_COLOR_HEX[lv.color]
  const load = b.sm(history?.loadPower).map((x) => Math.max(0, x))
  const raw = (history?.loadPower ?? []).map((x) => Math.max(0, x))
  const now = data?.loadPower.value == null ? null : Math.max(0, data.loadPower.value)
  const all = now == null ? raw : [...raw, now]
  const stats: HeadValue[] = all.length ? [{ text: `макс. ${formatPower(Math.max(...all))}` }, { text: `мин. ${formatPower(Math.min(...all))}` }] : []
  return (
    <GroupFrame label={lv.label}>
      <GroupHead Icon={Lightbulb} title={lv.label} color={color} value={[{ text: available && now != null ? formatPower(now) : '—', color }]} stats={stats} />
      <TimeChart
        label={`${lv.label}: потребление`}
        ts={b.ts}
        span={b.span}
        step={b.step}
        live={b.live}
        delay={b.delay}
        fill={fill}
        floor={100}
        series={[{ key: 'load', color, values: load }]}
        leftFmt={formatPower}
        tip={(i) => [{ text: `${lv.label} ${formatPower(load[i])}`, color }]}
      />
    </GroupFrame>
  )
}

/** «Сейчас» для длительностей «свет есть 2 ч 15 мин» — обновляется раз в 15 с (точность — минуты) */
function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), ms)
    return () => window.clearInterval(id)
  }, [ms])
  return now
}

const GRID_ON = SCENE_COLOR_HEX.green
const GRID_OFF = SCENE_COLOR_HEX.red

/** Сеть: из сети и в сеть — две серии по модулю от нуля вверх. В шапке — свет есть/нет с какого времени,
 *  напряжение и частота СЕТИ (не выхода инвертора: тот и без света держит 50 Гц), на графике — полосы без света */
function NetGroup({ available, history, data, viewOf, period, grid }: GroupProps) {
  const fill = useContext(DeyeFill)
  const b = chartBase(history, period)
  const gv = viewOf('deye-grid-power')
  const color = SCENE_COLOR_HEX[gv.color]
  const [from, to] = splitFlow(b.sm(history?.gridPower), GRID_THR_W, false)
  const [rawFrom, rawTo] = splitFlow(history?.gridPower ?? [], GRID_THR_W, false)
  const g = data?.gridPower.value
  const exporting = g != null && g <= -GRID_THR_W
  const hasTo = exporting || rawTo.some((x) => x > 0)
  const off = grid?.available === true && grid.on === false
  const now = useNow()
  const pr = grid?.available ? presence(grid, now) : null
  // без света главное значение шапки — «Света нет 16 мин», рядом только «с 06:43»; со светом — мощность и зелёная строка
  const state: HeadValue = off
    ? { text: pr?.title ?? 'Света нет', color: GRID_OFF }
    : !available || g == null
      ? { text: '—' }
      : g >= GRID_THR_W
        ? { text: `из сети ${formatPower(g)}`, color }
        : exporting
          ? { text: `в сеть ${formatPower(-g)}`, color: TO_GRID }
          : { text: 'не используется' }
  const stats: HeadValue[] = []
  const mFrom = maxOf(rawFrom, g != null && g > 0 ? g : 0)
  if (mFrom >= GRID_THR_W) stats.push({ text: `макс. из сети ${formatPower(mFrom)}` })
  if (hasTo) stats.push({ text: `макс. в сеть ${formatPower(maxOf(rawTo, exporting ? -g! : 0))}`, color: TO_GRID })
  const freq = grid?.frequency
  const freqOff = !off && freq != null && freq > 0 && Math.abs(freq - FREQ_NOMINAL) > FREQ_WARN_DEV
  const t1 = now - b.delay
  const bands = grid?.available ? bandsIn(grid.outages, t1 - b.span - 60, t1 + 60, now).map((x) => ({ ...x, color: GRID_OFF, title: `Без света ${clock(x.from)}–${clock(x.to)}` })) : []
  const volts = history?.gridVoltage
  const extra = (
    <>
      {grid?.available && !off && grid.voltage != null && grid.voltage > 0 && (
        <span className='text-xs font-medium text-muted-foreground tabular-nums' data-deye-grid-volts title='Напряжение и частота сети (вход инвертора)'>
          {Math.round(grid.voltage)} V
          {freq != null && freq > 0 && (
            <>
              {' · '}
              <span style={freqOff ? { color: SCENE_COLOR_HEX.orange } : undefined}>{fmtFreq(freq)}</span>
            </>
          )}
        </span>
      )}
      {pr && (
        <span className='text-xs font-semibold whitespace-nowrap' style={{ color: off ? GRID_OFF : GRID_ON }} data-deye-presence-head>
          {!off && pr.title}
          {pr.since && <span className='font-normal text-muted-foreground'>{off ? pr.since : ` (${pr.since})`}</span>}
        </span>
      )}
    </>
  )
  return (
    <GroupFrame label={gv.label}>
      <GroupHead Icon={Plug} title={gv.label} color={off ? GRID_OFF : color} value={[state]} extra={extra} stats={stats} />
      <TimeChart
        label={`${gv.label}: из сети и в сеть`}
        ts={b.ts}
        span={b.span}
        step={b.step}
        live={b.live}
        delay={b.delay}
        fill={fill}
        floor={100}
        bands={bands}
        series={[{ key: 'from', color, values: from }, ...(hasTo ? [{ key: 'to', color: TO_GRID, values: to }] : [])]}
        leftFmt={formatPower}
        tip={(i) => [
          from[i] > 0 ? { text: `Из сети ${formatPower(from[i])}`, color } : to[i] > 0 ? { text: `В сеть ${formatPower(to[i])}`, color: TO_GRID } : { text: 'Сеть не используется' },
          ...(volts && volts.length > i ? [volts[i] >= 150 ? { text: `${Math.round(volts[i])} V` } : { text: 'света нет', color: GRID_OFF }] : []),
        ]}
      />
    </GroupFrame>
  )
}

/** Полночь по Киеву для момента t (по часам Киева — как подписи графиков) */
function midnightOf(t: number): number {
  const hm = clock(t, true).split(':').map(Number)
  return t - (hm[0] * 3600 + hm[1] * 60 + hm[2])
}

/** Плитка «Свет»: есть / нет с какого времени, итог за сегодня и полоска суток (полночь → сейчас) с отключениями.
 *  Цвет — по состоянию (есть — зелёный, нет — красный), не по виду плитки */
function PresenceTile({ grid }: { grid?: DeyeGrid }) {
  const now = useNow()
  const pr = grid?.available ? presence(grid, now) : null
  const off = grid?.on === false
  const color = !pr ? undefined : off ? GRID_OFF : GRID_ON
  const day = midnightOf(now)
  const bands = grid?.available ? bandsIn(grid.outages, day, now, now) : []
  const pos = (t: number) => `${((Math.max(t, day) - day) / Math.max(1, now - day)) * 100}%`
  return (
    <div
      className='flex flex-col justify-center gap-1 rounded-xl border bg-card px-3 py-2 shadow-sm'
      style={color ? { borderTopColor: color, borderTopWidth: 2 } : undefined}
      data-deye-presence={pr ? (off ? 'off' : 'on') : 'none'}
    >
      <div className='flex flex-wrap items-baseline gap-x-2'>
        <span className='flex items-center gap-1.5 text-lg font-bold whitespace-nowrap tabular-nums' style={color ? { color } : undefined}>
          <Plug className='size-4 shrink-0' />
          {pr ? pr.title : 'Свет: нет данных'}
        </span>
        {pr?.since && <span className='text-sm text-muted-foreground tabular-nums'>{pr.since}</span>}
      </div>
      {grid?.available && (
        <>
          <div className='text-xs text-muted-foreground tabular-nums' data-deye-today>
            {grid.today.count ? `Отключений сегодня: ${grid.today.count} · без света ${fmtSpan(grid.today.offSeconds)}` : 'Сегодня без отключений'}
          </div>
          {/* сутки с полуночи до сейчас: красное — без света */}
          <div className='relative h-1.5 w-full overflow-hidden rounded-full' style={{ background: `${GRID_ON}55` }} title='Сегодня с полуночи: красное — без света' aria-hidden>
            {bands.map((x) => (
              <span key={x.from} className='absolute inset-y-0' style={{ left: pos(x.from), width: `calc(${pos(x.to)} - ${pos(x.from)})`, background: GRID_OFF }} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** Части вкладки «Deye» (deye-tab.tsx): Батарея, Квартира, Сеть, мелкие плитки с заголовком и периодом. Принцип:
 *  понятно человеку без знаний электрики — никаких голых минусов, направление энергии словами и цветом.
 *  Солнечных панелей нет — pvPower в DeyeStatus есть, но не показывается */
export function useDeyeParts() {
  const { data, isError } = useDeye()
  const period = useDeyePeriod()
  const { data: history, stale } = useDeyeHistory(period.period, period.settled)
  const grid = useDeyeGrid()
  const { viewOf, save: saveView, pending: viewPending } = useDeyeView()
  const { order, move } = useDeyeOrder()
  const [editing, setEditing] = useState(false)
  const [editTile, setEditTile] = useState<{ id: DeyeTileId; b: UniButton } | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    move(order.indexOf(String(e.active.id) as DeyeTileId), order.indexOf(String(e.over.id) as DeyeTileId))
  }

  const available = data?.available ?? false
  const openEdit = (id: DeyeTileId, v: DeyeTileView) => setEditTile({ id, b: { id, source: 'switch', command: '', label: v.label, icon: v.icon, color: v.color } })
  const groupProps: GroupProps = { available, history, data, viewOf, period: period.period, grid }

  const smallTile = (id: DeyeTileId): React.ReactNode => {
    const view = viewOf(id)
    const common = { label: view.label, available, editing, onEdit: () => openEdit(id, view) }
    const color = SCENE_COLOR_HEX[view.color]
    switch (id) {
      case 'deye-battery-soc': {
        const soc = data?.batterySoc.value
        return <ReadingTile {...common} Icon={socIcon(soc)} accent={color} value={available ? formatPercent(soc ?? null) : '—'} history={history?.batterySoc ?? []} big />
      }
      case 'deye-battery-temperature': {
        const t = data?.batteryTemperature.value
        const ok = available && tempValid(t)
        return (
          <ReadingTile
            {...common}
            Icon={Thermometer}
            accent={ok ? tempColor(t) : color}
            value={ok ? `${Math.round(t)} °C` : '—'}
            history={(history?.batteryTemperature ?? []).filter((v) => tempValid(v))}
            tint={ok}
          />
        )
      }
      case 'deye-daily-charge':
      case 'deye-daily-discharge': {
        const v = id === 'deye-daily-charge' ? data?.dailyBatteryCharge.value : data?.dailyBatteryDischarge.value
        return <ReadingTile {...common} Icon={id === 'deye-daily-charge' ? ZapIn : ZapOut} accent={color} value={available && v != null ? `${v.toFixed(1)} кВт·ч` : '—'} history={(id === 'deye-daily-charge' ? history?.dailyBatteryCharge : history?.dailyBatteryDischarge) ?? []} />
      }
      default:
        return null
    }
  }
  // fill — вкладка на iPad: плитки 2×2 на всю высоту блока (крупнее число и спарклайн); телефон — по содержимому
  const smallTileGrid = (fill: boolean) => (
    <div className={cn('grid gap-2', fill ? 'h-full auto-rows-fr grid-cols-2 [&_button]:min-h-0 [&_button]:overflow-hidden [&_svg[data-spark]]:h-full [&_svg[data-spark]]:max-h-40' : 'grid-cols-2 @[26rem]:grid-cols-3 @[42rem]:grid-cols-4')}>
      {order.map((id) =>
        editing ? (
          <DeyeSortableTile key={id} id={id}>
            {smallTile(id)}
          </DeyeSortableTile>
        ) : (
          <div key={id} className='min-h-0'>{smallTile(id)}</div>
        ),
      )}
    </div>
  )

  const header = (
    <div className='flex items-center justify-between gap-2 px-1'>
      <h2 className='text-sm font-extrabold text-info'>Deye Sun 6K</h2>
      {/* Переключатель периода — здесь, в строке заголовка карточки, а не в шапках групп: настройка одна на
          всю карточку (три графика, спарклайны, макс./мин.), а в шапках групп и так плотно (две половины,
          на телефоне строка уже на пределе). Здесь он в одну строку помещается и на 390 px */}
      <div className='flex flex-wrap items-center justify-end gap-2'>
        {!available && <NoData reason={isError ? 'ошибка запроса' : 'Home Assistant недоступен'} />}
        <PeriodSwitch period={period.period} onChange={period.set} />
        <Button
          type='button'
          size='icon'
          variant='ghost'
          className='size-6 rounded-full border border-border/70 text-muted-foreground hover:bg-muted/50'
          disabled={!data}
          onClick={() => setEditing((v) => !v)}
          aria-pressed={editing}
          aria-label={editing ? 'Готово — Deye Sun 6K' : 'Изменить вид плиток «Deye Sun 6K»'}
        >
          {editing ? <Check className='size-3.5' /> : <LayoutGrid className='size-3.5' />}
        </Button>
      </div>
    </div>
  )
  // Сверху — плитка «Свет» во всю ширину (не перетаскивается: всегда первая), ниже — четыре мелкие плитки
  const tiles = (fill: boolean) => (
    <div className={cn('@container flex flex-col gap-2', fill && 'h-full')}>
      <div className='shrink-0'>
        <PresenceTile grid={grid} />
      </div>
      <div className={cn(fill && 'min-h-0 flex-1')}>
        {editing ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={order} strategy={rectSortingStrategy}>
              {smallTileGrid(fill)}
            </SortableContext>
          </DndContext>
        ) : (
          smallTileGrid(fill)
        )}
      </div>
    </div>
  )
  const dialog = (
    <>
      {editTile && (
        <TileDialog
          b={editTile.b}
          title={`Плитка «${editTile.b.label}»`}
          pending={viewPending}
          hideIcon
          onSave={(v) => {
            saveView(editTile.id, { label: v.label, icon: v.icon, color: v.color })
            setEditTile(null)
          }}
          onClose={() => setEditTile(null)}
        />
      )}
    </>
  )
  return {
    header,
    battery: <BatteryGroup {...groupProps} />,
    load: <LoadGroup {...groupProps} />,
    net: <NetGroup {...groupProps} />,
    tiles,
    dialog,
    stale,
  }
}
