import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { AxiosError } from 'axios'
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, Battery, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, BatteryWarning, Check, Ellipsis, LayoutGrid, Lightbulb, Plug, Thermometer, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { applyOrder, moveItem } from '@/lib/layout-order'
import { DEYE_HISTORY_HOURS, type DeyeHistory, type DeyeHistoryHours, type DeyeStatus, type DeyeTileId, type DeyeTileView, type DeyeViewMap } from '@/lib/deye'
import type { UniButton } from '@/lib/universal-pad'
import { formatPercent, formatPower } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { SceneColor } from '@/lib/smarthome'
import { NoData } from '@/components/no-data'
import { Button } from '@/components/ui/button'
import { TileDialog } from './dialogs'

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

// История — отдельный, медленнее меняющийся запрос (не HA, см. lib/deye.ts): минутного темпа достаточно
// Период графиков (восьмой раунд): одна настройка на всю карточку — три графика, спарклайны мелких плиток и
// макс./мин. в шапках считаются по одному и тому же ряду. Хранится на сервере (settings, deye.historyHours),
// как остальные настройки вида панели, — не в localStorage: одинаково на телефоне и на компьютере
const DEFAULT_HISTORY_HOURS: DeyeHistoryHours = 12

function useDeyePeriod() {
  const qc = useQueryClient()
  const key = ['deye-period']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ hours: DeyeHistoryHours }>('/deye/period')).data, staleTime: 5 * 60_000 })
  const mut = useMutation({
    mutationFn: async (hours: DeyeHistoryHours) => (await api.put<{ hours: DeyeHistoryHours }>('/deye/period', { hours })).data,
    onMutate: async (hours) => qc.setQueryData(key, { hours }),
    onError: (e) => {
      toast.error(errText(e, 'Период графиков не сохранился'))
      qc.invalidateQueries({ queryKey: key })
    },
  })
  // settled: пока сохранённый период не пришёл, историю не запрашиваем — иначе сначала грузились бы 12 ч,
  // а через миг (если сохранено 24) — ещё раз 24 ч. Ошибка чтения — тоже «пришёл»: тогда 12 по умолчанию
  return { hours: q.data?.hours ?? DEFAULT_HISTORY_HOURS, settled: !q.isPending, set: (h: DeyeHistoryHours) => mut.mutate(h) }
}

// hours — в queryKey: переключение не показывает кэш другого периода. keepPreviousData — пока грузится новый
// период, на экране остаётся прежний ряд (слегка притушенный, см. stale в DeyeCard), а не пустые графики
function useDeyeHistory(hours: DeyeHistoryHours, enabled: boolean) {
  const q = useQuery({
    queryKey: ['deye-history', hours],
    queryFn: async () => (await api.get<DeyeHistory>('/deye/history', { params: { hours } })).data,
    refetchInterval: 60_000,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    enabled,
  })
  return { data: q.data, stale: q.isPlaceholderData }
}

/** Переключатель периода «6ч · 12ч · 24ч» — тот же приём, что выбор периода у Telegram (features/telegram) и
 *  число пакетов у ping: группа Button size=sm, активная — default, остальные — outline, aria-pressed.
 *  Отдельного toggle-group в components/ui нет, заводить ради одной карточки не стал */
function PeriodSwitch({ hours, onChange }: { hours: DeyeHistoryHours; onChange: (h: DeyeHistoryHours) => void }) {
  return (
    <div role='group' aria-label='Период графиков' className='flex gap-1'>
      {DEYE_HISTORY_HOURS.map((h) => (
        <Button key={h} type='button' size='sm' variant={h === hours ? 'default' : 'outline'} aria-pressed={h === hours} className='h-6 px-2 text-xs tabular-nums' onClick={() => onChange(h)}>
          {h}ч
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

// ─── Направление энергии словами (четвёртый раунд) ──────────────────────────────────────────────────────
// Знаки проверены по истории deye-monitor (48 ч, 2026-12-10): во всех отрезках, где SOC рос, battery_power и
// battery_current < 0, где падал — > 0; grid_power никогда не бывает < 0 (в сеть не отдаём), а
// нагрузка ≈ сеть + battery_power (расхождение ~36 Вт — потери инвертора). Итого:
//   battery_power/current < 0 — ЗАРЯД, > 0 — РАЗРЯД;  grid_power > 0 — берём ИЗ сети, < 0 — отдаём В сеть.
// Для показа знак батареи переворачиваем (sign −1): «заряд» становится плюсом и на графике идёт вверх.
// Пороги «около нуля» — по реальному шуму в простое (SOC=100%, 7 дней): батарея держит поддерживающий
// подзаряд ~39 Вт / ~0.75 А (p90 44 Вт / 0.83 А) — с порогом меньше 60 Вт / 1.2 А полная батарея всё время
// «заряжалась бы на 39 Вт». Сеть же либо ровно 0 (28% времени), либо больше 60 Вт — ей хватает 20 Вт.
// Пятый раунд: слово направления в самом значении есть только у мощности батареи («Заряжается ↓ 2.2 кВт»);
// у тока и сети направление показывает одна стрелка («↓ 42.6 A», «Сеть ↓ 2.4 кВт») — текст короче, строка
// шапки не переносится. В подписях шкалы/тултипе графика слова остаются (posShort/negShort) — там без них
// не понять, что ниже нуля. В «макс.» у величин с двумя направлениями — стрелка (posStat/negStat)
type Dir = 'in' | 'out'
type Flow = {
  sign: 1 | -1
  thr: number
  fmt: (v: number) => string
  pos?: string
  neg?: string
  idle: string
  posShort: string
  negShort: string
  posStat: string
  negStat: string
}
// tone: idle — состояние покоя, показывается нейтральным серым (седьмой раунд: красный «Ожидание» у тока
// читался как тревога, хотя это норма); full — батарея в покое и полная, спокойный зелёный «Заряжена»
type Shown = { word?: string; num?: string; dir?: Dir; tone?: 'idle' | 'full' }

// Латиница A/V (владелец, пятый раунд) — короче и привычнее по шильдикам инвертора и батареи
const fmtAmp = (v: number) => `${v.toFixed(1)} A`
const fmtVolt = (v: number) => `${v.toFixed(1)} V`
const fmtFreq = (v: number) => `${v.toFixed(1)} Гц`
// Частота — мелким текстом в строке «Сеть» (седьмой раунд), цветом только при отклонении от 50 Гц больше
// ±0.2 Гц: в норме сеть держит сотые доли (за сутки 49.95–50.05), ±0.2 — граница нормального режима сети
const FREQ_NOMINAL = 50
const FREQ_WARN_DEV = 0.2
// Порог «батарея полная»: BMS часто держит 99–100% и дёргается между ними
const SOC_FULL = 99

const BATTERY_FLOW: Flow = { sign: -1, thr: 60, fmt: formatPower, pos: 'Заряжается', neg: 'Разряжается', idle: 'Ожидание', posShort: 'заряд', negShort: 'разряд', posStat: 'макс. ↓', negStat: 'макс. ↑' }
const CURRENT_FLOW: Flow = { sign: -1, thr: 1.2, fmt: fmtAmp, idle: 'Ожидание', posShort: 'заряд', negShort: 'разряд', posStat: 'макс. ↓', negStat: 'макс. ↑' }
// Из сети здесь только берём (за 48 ч ни одного значения < 0) — «макс.» без стрелки; если когда-то пойдёт
// отдача в сеть, появится вторая строка «макс. ↑ …»
const GRID_FLOW: Flow = { sign: 1, thr: 20, fmt: formatPower, idle: 'не используется', posShort: 'из сети', negShort: 'в сеть', posStat: 'макс.', negStat: 'макс. ↑' }

// soc передают только шапки батареи (ток и мощность): в покое при SOC ≥ 99% вместо «Ожидание» — «Заряжена»
function showFlow(f: Flow, raw: number | null | undefined, soc?: number | null): Shown {
  if (raw == null) return { num: '—' }
  const v = raw * f.sign
  if (Math.abs(v) < f.thr) return soc != null && soc >= SOC_FULL ? { word: 'Заряжена', tone: 'full' } : { word: f.idle, tone: 'idle' }
  return v > 0 ? { word: f.pos, num: f.fmt(v), dir: 'in' } : { word: f.neg, num: f.fmt(-v), dir: 'out' }
}
// Для шкалы и тултипа графика: значение уже в «показательном» знаке (заряд — плюс), минус превращаем в слово
const flowText = (f: Flow) => (v: number) => (Math.abs(v) < f.thr ? f.fmt(0) : v > 0 ? `${f.posShort} ${f.fmt(v)}` : `${f.negShort} ${f.fmt(-v)}`)
const toDisplay = (f: Flow, arr: number[]) => arr.map((v) => v * f.sign)

// ─── Сглаживание, кривая, мин/макс ───────────────────────────────────────────────────────────────────────
// Та же математика, что у IoChart в disks.tsx, локальная копия (карточки вкладки самодостаточны)
function movingAverage(arr: number[], window = 4) {
  return arr.map((_, i) => {
    const slice = arr.slice(Math.max(0, i - window + 1), i + 1)
    return slice.reduce((a, b) => a + b, 0) / slice.length
  })
}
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
// Мин/макс для шапки — по СЫРОЙ истории плюс текущее значение (шестой раунд). Раньше брались по сглаженному
// ряду (movingAverage), он срезал экстремумы — на экране было «Квартира 126 Вт» рядом с «мин. 133 Вт».
// Текущее значение входит в диапазон всегда: число на экране не может выйти за свои же «макс./мин.».
// Линия графика по-прежнему сглаженная — поэтому края шкалы графика могут быть чуть уже этих чисел, это норма
function rawRange(arr: number[], now: number | null | undefined): { min: number; max: number } | null {
  const vals = now == null ? arr : [...arr, now]
  if (vals.length === 0) return null
  return { min: Math.min(...vals), max: Math.max(...vals) }
}
// Для величин с направлением — не «пик/мин» со знаком, а «макс. ↓ X / макс. ↑ Y»: каждая строка показывается,
// только если такое направление за окно вообще было (за сутки без разряда — одна строка). display и now — уже
// в «показательном» знаке (заряд — плюс)
function flowStats(f: Flow, display: number[], now: number | null | undefined): string[] {
  const r = rawRange(display, now)
  if (!r) return []
  const out: string[] = []
  if (r.max >= f.thr) out.push(`${f.posStat} ${f.fmt(r.max)}`)
  if (r.min <= -f.thr) out.push(`${f.negStat} ${f.fmt(-r.min)}`)
  return out
}
function plainStats(fmt: (v: number) => string, arr: number[], now: number | null | undefined): string[] {
  const r = rawRange(arr, now)
  return r ? [`макс. ${fmt(r.max)}`, `мин. ${fmt(r.min)}`] : []
}
const signed = (f: Flow, raw: number | null | undefined) => (raw == null ? null : raw * f.sign)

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
    <svg viewBox='0 0 100 100' preserveAspectRatio='none' className='h-6 w-full overflow-visible' aria-hidden>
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
          'flex h-full min-h-20 w-full flex-col gap-1 rounded-xl border bg-card p-2.5 text-left shadow-sm select-none',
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
          className={cn('-mx-1 rounded px-1 tabular-nums transition-colors duration-300', big ? 'text-2xl font-extrabold' : 'text-base font-bold', pulse && 'bg-info/20')}
          style={(big || tint) && available ? { color: accent } : undefined}
        >
          {value}
        </span>
        {showTrend && (
          <div className='mt-auto -mb-1'>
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

/** Половина шапки группы: ОДНА строка [значок (+ название)] [слово ↓ ЗНАЧЕНИЕ] [extra] … [макс./мин. справа,
 *  по центру строки]. На ширине колонки (контейнер ≥ 30rem) строка НЕ переносится (flex-nowrap); перенос —
 *  только на телефоне, и тогда макс./мин. уходит под значение, а не обрезается.
 *  showLabel=false — у группы «Батарея» и у батареи в «Нагрузке» подписи нет, хватает значка; label всё
 *  равно нужен для aria-label/title и TileDialog. Клик — показать/скрыть линию (как SpeedTile в disks.tsx),
 *  в editing — TileDialog; toggleable=false — шапка с единственной линией (Сеть): прятать её кликом
 *  бессмысленно. Цвет значения — цвет серии, кроме покоя (tone, см. Shown) */
function MetricHeader({
  label,
  showLabel = true,
  Icon,
  color,
  shown,
  extra,
  stats,
  available,
  editing,
  active,
  toggleable = true,
  onToggle,
  onEdit,
}: {
  label: string
  showLabel?: boolean
  Icon: IconComp
  color: string
  shown: Shown
  /** Мелкий текст сразу после значения (частота в строке «Сеть») */
  extra?: React.ReactNode
  stats: string[]
  available: boolean
  editing: boolean
  active: boolean
  toggleable?: boolean
  onToggle: () => void
  onEdit: () => void
}) {
  const dim = !available || (!active && !editing)
  const pulse = usePulseOnChange(`${shown.word ?? ''}|${shown.num ?? ''}`)
  const Arrow = shown.dir === 'in' ? ArrowDown : shown.dir === 'out' ? ArrowUp : null
  const valueText = [shown.word, shown.num].filter(Boolean).join(' ')
  const valueColor = shown.tone === 'idle' ? undefined : shown.tone === 'full' ? SCENE_COLOR_HEX.green : color
  return (
    <div className='relative'>
      <button
        type='button'
        onClick={editing ? onEdit : toggleable ? onToggle : undefined}
        aria-pressed={editing || !toggleable ? undefined : active}
        aria-label={editing ? `${label}: подпись, цвет…` : toggleable ? `${label}: ${valueText}. ${active ? 'Скрыть' : 'Показать'} на графике` : `${label}: ${valueText}`}
        title={editing || !toggleable ? undefined : active ? `Скрыть «${label}» на графике` : `Показать «${label}» на графике`}
        className={cn(
          'flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left transition-opacity @[30rem]:flex-nowrap',
          dim && 'opacity-40',
          !editing && !toggleable && 'cursor-default',
          editing && 'cursor-pointer outline-dashed outline-2 -outline-offset-2 outline-info/70',
        )}
      >
        <span className='flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground'>
          <span className='flex size-6 shrink-0 items-center justify-center rounded-full' style={dim ? undefined : { backgroundColor: `${color}26` }}>
            <Icon className='size-4' style={dim ? undefined : { color }} />
          </span>
          {showLabel && label}
        </span>
        {!available ? (
          <span className='text-lg font-bold text-muted-foreground'>—</span>
        ) : !active && !editing ? (
          <span className='text-lg font-bold text-muted-foreground'>Скрыто</span>
        ) : (
          <span
            className={cn('-mx-1 flex shrink-0 items-center gap-1 rounded px-1 whitespace-nowrap transition-colors duration-300', !valueColor && 'text-muted-foreground', pulse && 'bg-info/20')}
            style={valueColor ? { color: valueColor } : undefined}
          >
            {shown.word && <span className={shown.num ? 'text-xs font-semibold' : 'text-base font-bold'}>{shown.word}</span>}
            {Arrow && <Arrow className='size-4 shrink-0' strokeWidth={2.5} aria-hidden />}
            {shown.num && <span className='text-lg font-bold tabular-nums'>{shown.num}</span>}
            {extra}
          </span>
        )}
        {!editing && active && stats.length > 0 && (
          <span className='ml-auto shrink-0 self-center text-right text-[10px] leading-tight text-muted-foreground tabular-nums'>
            {stats.map((s) => (
              <span key={s} className='block whitespace-nowrap'>
                {s}
              </span>
            ))}
          </span>
        )}
      </button>
      {editing && (
        <Button type='button' size='icon' variant='ghost' className='absolute end-1 top-1 size-6 text-muted-foreground hover:bg-muted' aria-label={`Действия с плиткой «${label}»`} onClick={onEdit}>
          <Ellipsis className='size-3.5' />
        </Button>
      )}
    </div>
  )
}

// Пустые поля сверху/снизу у линий — 2% (было 5%): линии почти во всю высоту графика (четвёртый раунд)
const CHART_PAD = 2
// Подписи времени и hover-логика — одинаковые у обоих графиков
function timeLabels(ts: number[], n: number) {
  const hasTs = ts.length === n
  const fmt = (sec: number) => (sec < 60 ? `${Math.round(sec)} с назад` : sec < 3600 ? `${Math.round(sec / 60)} мин назад` : `${Math.round(sec / 3600)} ч назад`)
  return {
    ago: (i: number) => fmt(hasTs ? Math.max(0, ts[n - 1] - ts[i]) : 0),
    horizon: fmt(hasTs && n > 1 ? ts[n - 1] - ts[0] : 0),
  }
}
function hoverIndex(el: HTMLDivElement, clientX: number, n: number): number | null {
  const rect = el.getBoundingClientRect()
  if (rect.width === 0) return null
  return Math.round(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * (n - 1))
}

// Строка подписей шкалы СНАРУЖИ области линий (шестой раунд): раньше подписи лежали поверх графика по углам и
// наезжали на линии («53.9 V» на красной) и на подпись времени («49.50 Гц» поверх «сейчас»). Теперь сверху
// графика — верх шкалы, снизу — низ шкалы, ещё ниже — время; каждая строка — слева серия a, справа b
function AxisRow({ left, right, muted }: { left?: React.ReactNode; right?: React.ReactNode; muted?: boolean }) {
  return (
    <div className={cn('flex min-h-3 justify-between gap-2 text-[10px] leading-3 whitespace-nowrap tabular-nums', muted && 'text-muted-foreground/50')}>
      <span>{left}</span>
      <span className='text-right'>{right}</span>
    </div>
  )
}

/** График на две серии РАЗНЫХ единиц (А/В у батареи, Вт/Гц у сети) — в стиле IoChart из disks.tsx, но с
 *  двойной шкалой: каждая серия нормализуется в свой min…max и подписана своим цветом (слева a, справа b).
 *  Значения приходят уже «показательные» (заряд — плюс), подписи и тултип — через aFormat/bFormat, со словами.
 *  Если серия a пересекает ноль (ток: заряд/разряд), её ноль отмечен тонкой линией — видно, где «вверх = заряд» */
/** Вкладка «Deye» (deye-tab.tsx): группы растягиваются на высоту своего блока, графики занимают остаток */
export const DeyeFill = createContext(false)

function GridFrequencyChart({
  a,
  b,
  ts,
  aColor,
  bColor,
  aFormat,
  bFormat,
  showA = true,
  showB = true,
}: {
  a: number[]
  b: number[]
  ts: number[]
  aColor: string
  bColor: string
  aFormat: (v: number) => string
  bFormat: (v: number) => string
  showA?: boolean
  showB?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const fill = useContext(DeyeFill)
  if (a.length < 2 || b.length < 2) return null

  const n = Math.min(a.length, b.length, ts.length || a.length)
  const scale = (arr: number[]) => {
    const smooth = movingAverage(arr.slice(0, n), 4)
    const min = Math.min(...smooth)
    const max = Math.max(...smooth)
    const span = Math.max(1e-6, max - min)
    const y = (v: number) => 100 - ((v - min) / span) * (100 - 2 * CHART_PAD) - CHART_PAD
    return { min, max, zeroY: min < 0 && max > 0 ? y(0) : null, pts: smooth.map((v, i) => ({ x: (i / (n - 1)) * 100, y: y(v) })) }
  }
  const pa = scale(a)
  const pb = scale(b)
  const gid = `deye-dual-fill-${aColor.slice(1)}`
  const time = timeLabels(ts, n)
  const hoverX = hover != null ? (showA ? pa.pts : pb.pts)[hover]?.x : null

  return (
    <div className={fill ? 'flex min-h-0 w-full flex-1 flex-col gap-1' : 'w-full space-y-1'}>
      <AxisRow left={showA && <span style={{ color: aColor }}>{aFormat(pa.max)}</span>} right={showB && <span style={{ color: bColor }}>{bFormat(pb.max)}</span>} />
      <div className={cn('relative w-full cursor-crosshair', fill ? 'min-h-16 flex-1' : 'h-21')} onPointerMove={(e) => setHover(hoverIndex(e.currentTarget, e.clientX, n))} onPointerLeave={() => setHover(null)}>
        <svg viewBox='0 0 100 100' preserveAspectRatio='none' className='h-full w-full overflow-visible' aria-hidden>
          <defs>
            <linearGradient id={gid} x1='0' y1='0' x2='0' y2='1'>
              <stop offset='0%' stopColor={aColor} stopOpacity='0.3' />
              <stop offset='100%' stopColor={aColor} stopOpacity='0' />
            </linearGradient>
          </defs>
          {[25, 50, 75].map((y) => (
            <line key={y} x1='0' x2='100' y1={y} y2={y} className='text-border' stroke='currentColor' strokeWidth='0.5' vectorEffect='non-scaling-stroke' />
          ))}
          {showA && pa.zeroY != null && <line x1='0' x2='100' y1={pa.zeroY} y2={pa.zeroY} stroke={aColor} strokeOpacity='0.5' strokeWidth='1' strokeDasharray='2,2' vectorEffect='non-scaling-stroke' />}
          {showA && <path d={`${smoothPath(pa.pts)} L100,100 L0,100 Z`} fill={`url(#${gid})`} stroke='none' />}
          {showA && <path d={smoothPath(pa.pts)} fill='none' stroke={aColor} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />}
          {showB && <path d={smoothPath(pb.pts)} fill='none' stroke={bColor} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />}
          {hoverX != null && <line x1={hoverX} x2={hoverX} y1='0' y2='100' className='text-muted-foreground/50' stroke='currentColor' strokeWidth='0.5' strokeDasharray='3,3' vectorEffect='non-scaling-stroke' />}
        </svg>
        {hoverX != null && hover != null && (
          <div
            className='pointer-events-none absolute top-0 z-10 -translate-y-full rounded-sm border bg-card px-1.5 py-1 text-[10px] whitespace-nowrap shadow-sm'
            style={{ left: `${hoverX}%`, transform: `translateX(${hoverX > 80 ? '-100%' : hoverX < 20 ? '0%' : '-50%'})` }}
          >
            <div className='text-muted-foreground'>{hover === n - 1 ? 'сейчас' : time.ago(hover)}</div>
            {showA && <div style={{ color: aColor }}>{aFormat(a[hover])}</div>}
            {showB && <div style={{ color: bColor }}>{bFormat(b[hover])}</div>}
          </div>
        )}
      </div>
      <AxisRow left={showA && <span style={{ color: aColor }}>{aFormat(pa.min)}</span>} right={showB && <span style={{ color: bColor }}>{bFormat(pb.min)}</span>} />
      <AxisRow muted left={time.horizon} right='сейчас' />
    </div>
  )
}

/** График с ОБЩЕЙ шкалой для одной единицы (Вт) — как read/write в IoChart (disks.tsx). Ноль всегда внутри
 *  шкалы и отмечен линией: батарея в «показательном» знаке (заряд вверх, разряд вниз под ноль). axisFormat —
 *  для подписей шкалы (низ шкалы ниже нуля — это разряд, подпись словом), aFormat/bFormat — для тултипа.
 *  Серия b необязательна: у «Сети» с седьмого раунда одна линия (частота ушла в текст шапки) */
function SharedScaleChart({
  a,
  b = [],
  ts,
  aColor,
  bColor = aColor,
  aFormat,
  bFormat = aFormat,
  axisFormat,
  showA = true,
  showB: showBProp = true,
}: {
  a: number[]
  b?: number[]
  ts: number[]
  aColor: string
  bColor?: string
  aFormat: (v: number) => string
  bFormat?: (v: number) => string
  axisFormat: (v: number) => string
  showA?: boolean
  showB?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const fill = useContext(DeyeFill)
  const hasB = b.length > 0
  const showB = showBProp && hasB
  if (a.length < 2 || (hasB && b.length < 2)) return null

  const n = Math.min(a.length, hasB ? b.length : a.length, ts.length || a.length)
  const smoothA = movingAverage(a.slice(0, n), 4)
  const smoothB = movingAverage(b.slice(0, n), 4)
  const visible = [...(showA ? smoothA : []), ...(showB ? smoothB : [])]
  const vals = visible.length ? visible : [0]
  const min = Math.min(0, ...vals)
  const max = Math.max(1e-6, ...vals)
  const span = Math.max(1e-6, max - min)
  const y = (v: number) => 100 - ((v - min) / span) * (100 - 2 * CHART_PAD) - CHART_PAD
  const toPoints = (arr: number[]) => arr.map((v, i) => ({ x: (i / (n - 1)) * 100, y: y(v) }))
  const ptsA = toPoints(smoothA)
  const ptsB = toPoints(smoothB)
  const zeroY = y(0)
  const gidA = `deye-shared-fill-${aColor.slice(1)}`
  const gidB = `deye-shared-fill-${bColor.slice(1)}`
  const time = timeLabels(ts, n)
  const hoverX = hover != null ? ptsA[hover]?.x : null

  return (
    <div className={fill ? 'flex min-h-0 w-full flex-1 flex-col gap-1' : 'w-full space-y-1'}>
      <AxisRow left={<span className='text-muted-foreground'>{axisFormat(max)}</span>} />
      <div className={cn('relative w-full cursor-crosshair', fill ? 'min-h-16 flex-1' : 'h-21')} onPointerMove={(e) => setHover(hoverIndex(e.currentTarget, e.clientX, n))} onPointerLeave={() => setHover(null)}>
        <svg viewBox='0 0 100 100' preserveAspectRatio='none' className='h-full w-full overflow-visible' aria-hidden>
          <defs>
            <linearGradient id={gidA} x1='0' y1='0' x2='0' y2='1'>
              <stop offset='0%' stopColor={aColor} stopOpacity='0.3' />
              <stop offset='100%' stopColor={aColor} stopOpacity='0' />
            </linearGradient>
            <linearGradient id={gidB} x1='0' y1='0' x2='0' y2='1'>
              <stop offset='0%' stopColor={bColor} stopOpacity='0.3' />
              <stop offset='100%' stopColor={bColor} stopOpacity='0' />
            </linearGradient>
          </defs>
          {[25, 50, 75].map((yy) => (
            <line key={yy} x1='0' x2='100' y1={yy} y2={yy} className='text-border' stroke='currentColor' strokeWidth='0.5' vectorEffect='non-scaling-stroke' />
          ))}
          <line x1='0' x2='100' y1={zeroY} y2={zeroY} className='text-muted-foreground/70' stroke='currentColor' strokeWidth='1' vectorEffect='non-scaling-stroke' />
          {showA && <path d={`${smoothPath(ptsA)} L100,${zeroY} L0,${zeroY} Z`} fill={`url(#${gidA})`} stroke='none' />}
          {showB && <path d={`${smoothPath(ptsB)} L100,${zeroY} L0,${zeroY} Z`} fill={`url(#${gidB})`} stroke='none' />}
          {showA && <path d={smoothPath(ptsA)} fill='none' stroke={aColor} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />}
          {showB && <path d={smoothPath(ptsB)} fill='none' stroke={bColor} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />}
          {hoverX != null && <line x1={hoverX} x2={hoverX} y1='0' y2='100' className='text-muted-foreground/50' stroke='currentColor' strokeWidth='0.5' strokeDasharray='3,3' vectorEffect='non-scaling-stroke' />}
        </svg>
        {hoverX != null && hover != null && (
          <div
            className='pointer-events-none absolute top-0 z-10 -translate-y-full rounded-sm border bg-card px-1.5 py-1 text-[10px] whitespace-nowrap shadow-sm'
            style={{ left: `${hoverX}%`, transform: `translateX(${hoverX > 80 ? '-100%' : hoverX < 20 ? '0%' : '-50%'})` }}
          >
            <div className='text-muted-foreground'>{hover === n - 1 ? 'сейчас' : time.ago(hover)}</div>
            {showA && <div style={{ color: aColor }}>{aFormat(a[hover])}</div>}
            {showB && <div style={{ color: bColor }}>{bFormat(b[hover])}</div>}
          </div>
        )}
      </div>
      <AxisRow left={<span className='text-muted-foreground'>{axisFormat(min)}</span>} />
      <AxisRow muted left={time.horizon} right='сейчас' />
    </div>
  )
}

/** Рамка группы: внешняя плитка + внутренняя подложка как «Активность» в disks.tsx. @container — чтобы пара
 *  заголовков на узкой ширине (телефон) встала друг под другом, а не сжималась в две колонки по ~165 px */
function GroupFrame({ children }: { children: React.ReactNode }) {
  const fill = useContext(DeyeFill)
  return (
    <div className={cn('w-full rounded-xl border bg-card p-2.5', fill && 'flex h-full flex-col')}>
      <div className={cn('@container rounded-lg bg-muted/25 p-2.5', fill ? 'flex min-h-0 flex-1 flex-col gap-2' : 'space-y-2')}>{children}</div>
    </div>
  )
}
// Единый контейнер пары заголовков (второй раунд): одна рамка, разделитель между половинами. Уже 40rem —
// половины друг под другом (divide-y), шире — рядом (divide-x)
const PAIR_CLASS = 'grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border bg-card @[40rem]:grid-cols-2 @[40rem]:divide-x @[40rem]:divide-y-0'

type GroupProps = { available: boolean; editing: boolean; onEdit: (id: DeyeTileId, v: DeyeTileView) => void; history?: DeyeHistory; data?: DeyeStatus; viewOf: (id: DeyeTileId) => DeyeTileView }

/** Группа 1 — Ток + Напряжение батареи (два свойства одной батареи, P = U·I; просадка напряжения под большим
 *  током — главный признак износа). Ток — с направлением (заряд вверх), напряжение — как есть */
function BatteryGroup({ available, editing, onEdit, history, data, viewOf }: GroupProps) {
  const [show, setShow] = useState({ current: true, voltage: true })
  const cv = viewOf('deye-battery-current')
  const vv = viewOf('deye-battery-voltage')
  const aColor = SCENE_COLOR_HEX[cv.color]
  const bColor = SCENE_COLOR_HEX[vv.color]
  const histA = toDisplay(CURRENT_FLOW, history?.batteryCurrent ?? [])
  const histB = history?.batteryVoltage ?? []
  const volt = data?.batteryVoltage.value
  const cur = showFlow(CURRENT_FLOW, data?.batteryCurrent.value, data?.batterySoc.value)
  // Пятый раунд: подписей в этой группе нет — значки говорят сами (батарея = ток в/из батареи, молния = «вольтаж»)
  return (
    <GroupFrame>
      <div className={PAIR_CLASS}>
        <MetricHeader
          label={cv.label}
          showLabel={false}
          Icon={cur.dir === 'in' ? BatteryCharging : Battery}
          color={aColor}
          shown={cur}
          stats={flowStats(CURRENT_FLOW, histA, signed(CURRENT_FLOW, data?.batteryCurrent.value))}
          available={available}
          editing={editing}
          active={show.current}
          onToggle={() => setShow((s) => ({ ...s, current: !s.current }))}
          onEdit={() => onEdit('deye-battery-current', cv)}
        />
        <MetricHeader
          label={vv.label}
          showLabel={false}
          Icon={Zap}
          color={bColor}
          shown={{ num: volt == null ? '—' : fmtVolt(volt) }}
          stats={plainStats(fmtVolt, histB, volt)}
          available={available}
          editing={editing}
          active={show.voltage}
          onToggle={() => setShow((s) => ({ ...s, voltage: !s.voltage }))}
          onEdit={() => onEdit('deye-battery-voltage', vv)}
        />
      </div>
      <GridFrequencyChart a={histA} b={histB} ts={history?.ts ?? []} aColor={aColor} bColor={bColor} aFormat={flowText(CURRENT_FLOW)} bFormat={fmtVolt} showA={show.current} showB={show.voltage} />
    </GroupFrame>
  )
}

/** Группа 2 — Квартира + Батарея (обе в Вт → общая шкала). Нагрузка физически не бывает
 *  отрицательной — редкие −89 Вт в данных это погрешность датчика, для показа обрезаем до 0, чтобы ниже нуля
 *  на этом графике был только разряд батареи */
function LoadGroup({ available, editing, onEdit, history, data, viewOf }: GroupProps) {
  const [show, setShow] = useState({ load: true, battery: true })
  const lv = viewOf('deye-load-power')
  const bv = viewOf('deye-battery-power')
  const aColor = SCENE_COLOR_HEX[lv.color]
  const bColor = SCENE_COLOR_HEX[bv.color]
  const histA = (history?.loadPower ?? []).map((v) => Math.max(0, v))
  const histB = toDisplay(BATTERY_FLOW, history?.batteryPower ?? [])
  const load = data?.loadPower.value
  const batt = showFlow(BATTERY_FLOW, data?.batteryPower.value, data?.batterySoc.value)
  return (
    <GroupFrame>
      <div className={PAIR_CLASS}>
        <MetricHeader
          label={lv.label}
          Icon={Lightbulb}
          color={aColor}
          shown={{ num: load == null ? '—' : formatPower(Math.max(0, load)) }}
          stats={plainStats(formatPower, histA, load == null ? null : Math.max(0, load))}
          available={available}
          editing={editing}
          active={show.load}
          onToggle={() => setShow((s) => ({ ...s, load: !s.load }))}
          onEdit={() => onEdit('deye-load-power', lv)}
        />
        <MetricHeader
          label={bv.label}
          showLabel={false}
          Icon={batt.dir === 'in' ? BatteryCharging : Battery}
          color={bColor}
          shown={batt}
          stats={flowStats(BATTERY_FLOW, histB, signed(BATTERY_FLOW, data?.batteryPower.value))}
          available={available}
          editing={editing}
          active={show.battery}
          onToggle={() => setShow((s) => ({ ...s, battery: !s.battery }))}
          onEdit={() => onEdit('deye-battery-power', bv)}
        />
      </div>
      <SharedScaleChart
        a={histA}
        b={histB}
        ts={history?.ts ?? []}
        aColor={aColor}
        bColor={bColor}
        aFormat={(v) => `квартира ${formatPower(v)}`}
        bFormat={flowText(BATTERY_FLOW)}
        axisFormat={(v) => (v < 0 ? `разряд ${formatPower(-v)}` : formatPower(v))}
        showA={show.load}
        showB={show.battery}
      />
    </GroupFrame>
  )
}

/** Группа 3 — Сеть: одна шапка на всю ширину и одна линия (седьмой раунд). Частота — не отдельной половиной,
 *  а мелким текстом в той же строке после мощности («↓ 270 Вт · 50.0 Гц»): за сутки она держится в пределах
 *  49.95–50.05 Гц, отдельная половина и вторая линия под почти постоянное число были лишними. Цветом —
 *  только при отклонении больше ±0.2 Гц от 50 (FREQ_WARN_DEV), иначе серым */
function NetGroup({ available, editing, onEdit, history, data, viewOf }: GroupProps) {
  const gv = viewOf('deye-grid-power')
  const aColor = SCENE_COLOR_HEX[gv.color]
  const histA = toDisplay(GRID_FLOW, history?.gridPower ?? [])
  const freq = data?.loadFrequency.value
  const freqOff = freq != null && Math.abs(freq - FREQ_NOMINAL) > FREQ_WARN_DEV
  return (
    <GroupFrame>
      <div className='overflow-hidden rounded-lg border bg-card'>
        <MetricHeader
          label={gv.label}
          Icon={Plug}
          color={aColor}
          shown={showFlow(GRID_FLOW, data?.gridPower.value)}
          extra={
            freq != null && (
              <span
                className={cn('ml-1 text-xs font-medium tabular-nums', !freqOff && 'text-muted-foreground')}
                style={freqOff ? { color: SCENE_COLOR_HEX.orange } : undefined}
                title={freqOff ? 'Частота вне нормы (больше ±0.2 Гц от 50 Гц)' : 'Частота сети'}
              >
                · {fmtFreq(freq)}
              </span>
            )
          }
          stats={flowStats(GRID_FLOW, histA, signed(GRID_FLOW, data?.gridPower.value))}
          available={available}
          editing={editing}
          active
          toggleable={false}
          onToggle={() => {}}
          onEdit={() => onEdit('deye-grid-power', gv)}
        />
      </div>
      <SharedScaleChart a={histA} ts={history?.ts ?? []} aColor={aColor} aFormat={flowText(GRID_FLOW)} axisFormat={flowText(GRID_FLOW)} />
    </GroupFrame>
  )
}

/** Карточка «Deye Sun 6K»: три группы (Батарея → Нагрузка → Сеть, порядок — по важности для владельца), под
 *  ними 4 мелкие плитки. Главный принцип (четвёртый раунд): понятно человеку без знаний электрики — никаких
 *  голых минусов, направление энергии словами и стрелками (↓ пришла, ↑ ушла). Солнечных панелей нет —
 *  pvPower в DeyeStatus есть, но не показывается. Группы фиксированы; перетаскиваются только мелкие плитки */
/** Части карточки по отдельности: одна карточка на UNIVERSAL раньше, блоки на вкладке «Deye» (deye-tab.tsx) теперь */
export function useDeyeParts() {
  const { data, isError } = useDeye()
  const period = useDeyePeriod()
  const { data: history, stale } = useDeyeHistory(period.hours, period.settled)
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
  const groupProps: GroupProps = { available, editing, onEdit: openEdit, history, data, viewOf }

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
        return <ReadingTile {...common} Icon={id === 'deye-daily-charge' ? ZapIn : ZapOut} accent={color} value={available && v != null ? `${v.toFixed(1)} кВт·ч` : '—'} history={[]} showTrend={false} />
      }
      default:
        return null
    }
  }
  const smallTileGrid = (
    <div className='grid grid-cols-2 gap-2 @[26rem]:grid-cols-3 @[42rem]:grid-cols-4'>
      {order.map((id) =>
        editing ? (
          <DeyeSortableTile key={id} id={id}>
            {smallTile(id)}
          </DeyeSortableTile>
        ) : (
          <div key={id}>{smallTile(id)}</div>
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
        <PeriodSwitch hours={period.hours} onChange={period.set} />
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
  const tiles = (
    <div className='@container'>
      {editing ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={order} strategy={rectSortingStrategy}>
            {smallTileGrid}
          </SortableContext>
        </DndContext>
      ) : (
        smallTileGrid
      )}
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

export function DeyeCard() {
  const p = useDeyeParts()
  return (
    <section className='space-y-2 rounded-xl border p-2' aria-label='UNIVERSAL: Deye Sun 6K'>
      {p.header}
      <div className={cn('space-y-2 transition-opacity', p.stale && 'opacity-60')} aria-busy={p.stale}>
        {p.battery}
        {p.load}
        {p.net}
        {p.tiles}
      </div>
      {p.dialog}
    </section>
  )
}
