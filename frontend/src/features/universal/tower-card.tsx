import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { Fan, Power } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { TowerCommand, TowerField, TowerHistory, TowerHistoryPoint, TowerStatus } from '@/lib/tower'
import { cn } from '@/lib/utils'
import { NoData } from '@/components/no-data'

const errText = (e: unknown, fallback: string) => ((e instanceof AxiosError ? (e.response?.data as { message?: string } | undefined)?.message : null) ?? fallback)

function useTower() {
  const qc = useQueryClient()
  const key = ['tower-status']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<TowerStatus>('/tower/status')).data, refetchInterval: 3000 })
  const mut = useMutation({
    mutationFn: async (cmd: TowerCommand) => (await api.post<TowerStatus>('/tower/command', cmd)).data,
    onSuccess: (d) => qc.setQueryData(key, d),
  })
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(new Set())
  const send = async (cmd: TowerCommand, label: string) => {
    if (inFlight.has(cmd.action)) return
    setInFlight((s) => new Set([...s, cmd.action]))
    try {
      await mut.mutateAsync(cmd)
    } catch (e) {
      toast.error(errText(e, `Не удалось выполнить «${label}»`))
    } finally {
      setInFlight((s) => new Set([...s].filter((x) => x !== cmd.action)))
    }
  }
  return { data: q.data, isError: q.isError, busy: inFlight, send }
}

// История температуры/влажности для мини-графика (Sparkline) в SensorCell — отдельный запрос от текущих
// значений (useTower выше): обновлять историю на каждые 3с опроса статуса незачем (HA Recorder сам пишет
// точки гораздо реже, см. GET /api/tower/history в backend/src/routes/tower.ts), минута — с запасом достаточно
function useTowerHistory() {
  const q = useQuery({ queryKey: ['tower-history'], queryFn: async () => (await api.get<TowerHistory>('/tower/history')).data, refetchInterval: 60_000, staleTime: 30_000 })
  return q.data
}

// Качество воздуха (PM1/PM2.5/PM10/TVOC) — свой простой порог «хорошо/средне/плохо» для цветной точки-индикатора
// перед значением (как на макете фирменного приложения); это НЕ калиброванная шкала AQI, точных границ для
// этого проекта не задавали — приемлемая эвристика для декоративного индикатора на домашней панели.
type Tone = 'good' | 'moderate' | 'bad' | 'unknown'
const pmTone = (v: number | null): Tone => (v == null ? 'unknown' : v <= 12 ? 'good' : v <= 35 ? 'moderate' : 'bad')
const tvocTone = (v: number | null): Tone => (v == null ? 'unknown' : v <= 100 ? 'good' : v <= 400 ? 'moderate' : 'bad')
// Влажность/температура (sensor.wellbeing_tower_*, отдельная неофициальная интеграция wellbeing — см. lib/tower.ts)
// — тоже эвристика, не медицинская норма: комфортный диапазон в жилом помещении, не показатель качества воздуха
// (поэтому в worstTone ниже не участвуют — тот считает только PM/TVOC)
const humidityTone = (v: number | null): Tone => (v == null ? 'unknown' : v >= 40 && v <= 60 ? 'good' : v >= 30 && v <= 70 ? 'moderate' : 'bad')
const tempTone = (v: number | null): Tone => (v == null ? 'unknown' : v >= 20 && v <= 24 ? 'good' : v >= 18 && v <= 26 ? 'moderate' : 'bad')
const DOT_CLASS: Record<Tone, string> = { good: 'bg-emerald-500', moderate: 'bg-amber-500', bad: 'bg-red-500', unknown: 'bg-muted-foreground/40' }
// Свечение под точку — тот же цвет, что заливка, просто как shadow (тень есть и у плиток LED/Deye,
// SCENE_BG+shadow-sm, здесь крупнее и цветная, чтобы точка не терялась на фоне bg-muted/30 ячейки)
const DOT_GLOW_CLASS: Record<Tone, string> = { good: 'shadow-[0_0_6px_1px] shadow-emerald-500/50', moderate: 'shadow-[0_0_6px_1px] shadow-amber-500/50', bad: 'shadow-[0_0_6px_1px] shadow-red-500/50', unknown: '' }
const STATUS_TEXT: Record<Tone, string> = { good: 'Хорошо', moderate: 'Средне', bad: 'Плохо', unknown: '—' }
const STATUS_CLASS: Record<Tone, string> = { good: 'text-emerald-600', moderate: 'text-amber-600', bad: 'text-red-600', unknown: 'text-muted-foreground' }
// Хуже из нескольких — для общего статуса в шапке карточки (в HA нет отдельной сущности «статус воздуха», см.
// docs/universal-tab.md: интеграция electrolux, Bronze quality scale, считаем сами на фронте по PM-сенсорам)
const worstTone = (tones: Tone[]): Tone => (tones.includes('bad') ? 'bad' : tones.includes('moderate') ? 'moderate' : tones.includes('good') ? 'good' : 'unknown')

const fmt = (v: number | null): string => (v == null ? '—' : String(Math.round(v)))

// Сглаживание + мягкая кривая (Catmull-Rom → кубический Безье) — та же математика, что у IoChart в
// disks.tsx (карточка «Диски», эталон стиля графиков) и у Sparkline в deye-card.tsx; локальная копия, не
// общий импорт — по заведённому в проекте правилу карточки вкладки «Универсальный» самодостаточны и не
// делят между собой вёрстку/графику (см. комментарий у Sparkline в deye-card.tsx).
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
// sky-500 — тот же акцент, что у активной кнопки Smart/Manual и у подсвеченного кружка скорости ниже
const SPARKLINE_COLOR = '#0ea5e9'

/** Мини-график истории под значением ячейки (Температура/Влажность, см. useTowerHistory) — decorативный, без
 *  сетки/осей/тултипа, просто форма тренда (как Sparkline в deye-card.tsx). id — суффикс для <linearGradient>:
 *  в карточке одновременно может быть два графика (температура и влажность), id у SVG-примитивов обязан быть
 *  уникальным на странице. Меньше 2 точек — рисовать нечего (история ещё не накопилась/HA недоступен) */
function Sparkline({ data, id, tall }: { data: number[]; id: string; tall?: boolean }) {
  if (data.length < 2) return null
  const smooth = movingAverage(data, 3)
  const min = Math.min(...smooth)
  const max = Math.max(...smooth)
  const span = Math.max(1e-6, max - min)
  const pts = smooth.map((v, i) => ({ x: (i / (smooth.length - 1)) * 100, y: 100 - ((v - min) / span) * 80 - 10 }))
  const gid = `tower-spark-${id}`
  return (
    <svg viewBox='0 0 100 100' preserveAspectRatio='none' className={cn('w-full overflow-visible', tall ? 'h-10' : 'h-6')} aria-hidden>
      <defs>
        <linearGradient id={gid} x1='0' y1='0' x2='0' y2='1'>
          <stop offset='0%' stopColor={SPARKLINE_COLOR} stopOpacity='0.3' />
          <stop offset='100%' stopColor={SPARKLINE_COLOR} stopOpacity='0' />
        </linearGradient>
      </defs>
      <path d={`${smoothPath(pts)} L100,100 L0,100 Z`} fill={`url(#${gid})`} stroke='none' />
      <path d={smoothPath(pts)} fill='none' stroke={SPARKLINE_COLOR} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
    </svg>
  )
}

function SensorCell({
  label,
  field,
  tone,
  description,
  history,
  sparkId,
  fill,
}: {
  label: string
  field: TowerField | null
  tone: Tone
  /** Короткое (1 строка) фактическое описание показателя — что это и за что отвечает, не дизайнерский текст */
  description: string
  history?: number[]
  sparkId?: string
  /** вкладка «TOWER»: ячейка на всю высоту своей строки сетки, число крупнее */
  fill?: boolean
}) {
  const dot = <span className={cn('size-2.5 shrink-0 rounded-full', DOT_CLASS[tone], DOT_GLOW_CLASS[tone])} aria-hidden />
  const number = (big: boolean) => (
    <div className='flex items-baseline gap-1'>
      <span className={cn('leading-none font-extrabold tabular-nums', big ? 'text-6xl' : 'text-3xl')}>{fmt(field?.value ?? null)}</span>
      {field?.unit && <span className={cn('font-medium text-muted-foreground', big ? 'text-base' : 'text-xs')}>{field.unit}</span>}
    </div>
  )
  const spark = history && history.length >= 2 && sparkId && <Sparkline data={history} id={sparkId} tall={fill} />
  // Вкладка «TOWER»: ячейка высокая — подпись сверху, число крупно по центру, пояснение и мини-график снизу
  if (fill)
    return (
      <div className='flex min-h-0 flex-col gap-1 rounded-xl border bg-muted/30 p-3'>
        <div className='flex items-center gap-1.5 text-sm font-semibold text-muted-foreground'>
          {dot}
          {label}
        </div>
        <div className='flex min-h-0 flex-1 items-center justify-center'>{number(true)}</div>
        <p className='text-center text-xs leading-snug text-muted-foreground/70'>{description}</p>
        {spark}
      </div>
    )
  return (
    <div className='flex flex-col gap-1 rounded-xl border bg-muted/30 p-2.5'>
      {/* Две половины по горизонтали: слева — точка+подпись+описание, справа — крупное число по центру своей
          половины. min-w-0 на обеих — иначе крупное число на узкой карточке распирало строку */}
      <div className='flex items-center gap-2'>
        <div className='flex min-w-0 flex-1 flex-col gap-1'>
          <div className='flex items-center gap-1.5 text-xs font-semibold text-muted-foreground'>
            {dot}
            {label}
          </div>
          <p className='text-[10px] leading-snug text-muted-foreground/70'>{description}</p>
        </div>
        <div className='flex min-w-0 flex-1 items-center justify-center'>{number(false)}</div>
      </div>
      {spark && <div className='-mb-1'>{spark}</div>}
    </div>
  )
}

/** Одна из трёх кнопок строки управления режимом (Smart/Power/Manual, редизайн по разметке владельца) — общий
 *  вид (треть ряда, rounded-full) один на все три, различаются только заливкой/содержимым: filled решает,
 *  залита ли кнопка fillClass. Owner явно развёл два разных сигнала, которые раньше путались в одном цвете:
 *  зелёный/красный — ТОЛЬКО индикация состояния «включено/выключено» (у Power — фон самой кнопки, у Smart/
 *  Manual — теперь только текст подписи ON/OFF, см. место вызова ниже), а фон кнопки Smart/Manual — нейтральный
 *  акцентный sky-500 (выбран режим) / приглушённый (не выбран), без зелёного/красного смысла */
function ControlButton({
  filled,
  fillClass,
  disabled,
  onClick,
  ariaLabel,
  ariaPressed,
  children,
}: {
  filled: boolean
  fillClass: string
  disabled: boolean
  onClick: () => void
  ariaLabel: string
  ariaPressed?: boolean
  children: ReactNode
}) {
  return (
    <button
      type='button'
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      className={cn(
        'flex flex-1 items-center justify-center gap-1.5 rounded-full border py-2 text-sm font-semibold transition-colors duration-150 select-none',
        filled ? cn('border-transparent text-white shadow-sm', fillClass) : 'text-muted-foreground hover:text-foreground',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      {children}
    </button>
  )
}

/** Скорость вентилятора — 9 отдельных кружков 1-9 вместо слайдера (редизайн по разметке владельца: раньше
 *  FanSpeedSlider — протяжка пальцем с commit-on-release, крупное число над треком). Клик — мгновенная
 *  команда (без drag/release: клик уже сам по себе дискретное значение, дебounсить нечего). Была промежуточная
 *  версия, где активный кружок показывал иконку Fan вместо цифры — владельцу оказалось неочевидно, какой номер
 *  выбран, откатили: цифры остаются во ВСЕХ кружках всегда, активный просто крупнее (size-10 вместо size-8) и
 *  с кольцом (ring-2 ring-sky-500 ring-offset-2) поверх заливки — выделяется размером+контуром, а не заменой
 *  содержимого. Иконка Fan переехала в подпись-заголовок над рядом (значение и так видно в самом кружке —
 *  отдельный мини-лейбл с числом слева от ряда больше не нужен). px-2 на ряду — крайние кружки (1 и 9) не
 *  прижаты вплотную к границе карточки. Доступны только в Manual (в Smart приглушены и некликабельны) */
function SpeedDots({ value, max, disabled, onPick, grid }: { value: number | null; max: number; disabled: boolean; onPick: (v: number) => void; grid?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-1.5', grid && 'min-h-0 flex-1')}>
      <div className='flex items-center gap-1.5 px-2 text-xs text-muted-foreground'>
        <Fan className='size-3.5' aria-hidden />
        Скорость вентилятора
      </div>
      <div className={grid ? 'grid min-h-0 flex-1 grid-cols-3 place-items-center gap-2 px-2' : 'flex items-center justify-between gap-1 px-2'} role='group' aria-label='Скорость вентилятора'>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => {
          const active = value === n
          return (
            <button
              key={n}
              type='button'
              disabled={disabled}
              aria-label={`Скорость ${n}`}
              aria-pressed={active}
              onClick={() => onPick(n)}
              className={cn(
                'flex shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums transition-all duration-150 select-none',
                grid && 'size-[min(4rem,100%)] text-xl',
                active ? cn(!grid && 'size-10', 'bg-sky-500 text-white shadow-sm ring-2 ring-sky-500 ring-offset-2 ring-offset-background') : cn(!grid && 'size-8', 'bg-muted text-muted-foreground'),
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              {n}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Карточка «TOWER» (очиститель воздуха Electrolux Pure A9, интеграция electrolux в Home Assistant) — того же
 *  общего вида, что LED лента/Deye Sun 6K (секция с заголовком, @container не нужен — фиксированный макет без
 *  сетки переставляемых плиток), но без режима «Изменить»: здесь не каталог плиток, а один прибор с
 *  фиксированными элементами (сетка сенсоров, Smart/Power/Manual, скорость) — как у Deye, нет ни одной лишней
 *  настраиваемой части. Влажность/температура (sensor.wellbeing_tower_humidity/_temp) — из отдельной
 *  неофициальной интеграции wellbeing (не electrolux: та их не отдаёт, Bronze quality scale, см.
 *  docs/universal-tab.md) — те же ячейки сетки, прочерк остаётся только если wellbeing сама недоступна.
 *
 *  Редизайн по разметке от руки владельца (без приложенной картинки, только текстовое описание разметки):
 *  заголовок без «(Electrolux Pure A9)», статус «Воздух: …» переехал в правый угол шапки крупным цветным
 *  текстом, у сенсорных ячеек — короткое фактическое описание показателя + мини-график истории (sparkline,
 *  стиль IoChart в disks.tsx) у Температуры/Влажности, Smart/Power/Manual — три равные кнопки в один ряд
 *  вместо тумблера+отдельной широкой кнопки «Выключить», скорость — 9 кружков вместо слайдера. */
/** Части карточки: целиком (TowerCard) или блоками вкладки «TOWER» (tower-tab.tsx: воздух и управление отдельно) */
export function useTowerParts() {
  const { data, isError, busy, send } = useTower()
  const history = useTowerHistory()
  const available = data?.available ?? false
  const tone = worstTone([pmTone(data?.pm1.value ?? null), pmTone(data?.pm25.value ?? null), pmTone(data?.pm10.value ?? null)])

  // HA отдаёт точки по возрастанию времени, но сортируем явно и защищаемся — Sparkline обращается только к
  // значениям (number[]), индекс по оси X у неё декоративный, порядок по времени важен для формы тренды
  const toValues = (pts: TowerHistoryPoint[] | undefined): number[] | undefined => (pts && pts.length >= 2 ? [...pts].sort((a, b) => a.ts - b.ts).map((p) => p.value) : undefined)
  const temperatureHistory = toValues(history?.temperature)
  const humidityHistory = toValues(history?.humidity)

  const pickMode = async (m: 'manual' | 'auto') => {
    if (m === data?.mode) return // уже в этом режиме — повторная отправка не нужна
    await send({ action: 'mode', value: m }, m === 'auto' ? 'Smart' : 'Manual')
    // Переход в Manual: HA после set_preset_mode('manual') сам не применяет видимую скорость (preset auto мог
    // крутить её сам) — без этого владельцу приходилось трогать управление скоростью отдельно, чтобы реальная
    // скорость совпала с тем, что показано. Шлём то же значение, что уже отображено (data.speed), а не
    // что-то новое — видимых изменений для владельца быть не должно.
    if (m === 'manual' && data?.speed != null) {
      // Пауза перед автоприменением: живой тест (10.12.2026) показал, что облако Electrolux иногда молча
      // «проглатывает» вторую команду, отправленную сразу вслед за первой (set_preset_mode), без видимой
      // ошибки — HTTP 200, но реальная скорость не меняется. Небольшая пауза снижает шанс попасть в это окно;
      // на случай, если всё же не повезёт, backend сам проверяет и повторяет команду (см. verifySpeedApplied в
      // backend/src/routes/tower.ts) и вернёт ошибку, если не сошлось.
      await new Promise((r) => setTimeout(r, 1000))
      await send({ action: 'speed', value: data.speed }, 'Скорость')
    }
  }

  const header = (
    <div className='flex items-center justify-between gap-2 px-1'>
      <h2 className='text-xl font-extrabold text-info'>TOWER</h2>
      {!available ? (
        <NoData reason={isError ? 'ошибка запроса' : 'Home Assistant недоступен'} />
      ) : (
        <div className='flex flex-col items-end leading-none'>
          <span className='text-[10px] font-semibold tracking-wide text-muted-foreground uppercase'>Воздух</span>
          <span className={cn('text-3xl font-extrabold', STATUS_CLASS[tone])}>{STATUS_TEXT[tone]}</span>
        </div>
      )}
    </div>
  )
  const sensors = (fill = false) => (
    <div className={fill ? 'grid h-full min-h-0 grid-cols-2 grid-rows-3 gap-2 @[36rem]:grid-cols-3 @[36rem]:grid-rows-2' : 'grid grid-cols-3 gap-2'}>
      <SensorCell fill={fill} label='PM1' field={data?.pm1 ?? null} tone={pmTone(data?.pm1.value ?? null)} description='твёрдые частицы ≤1 мкм — дым, сажа' />
      <SensorCell fill={fill} label='PM2.5' field={data?.pm25 ?? null} tone={pmTone(data?.pm25.value ?? null)} description='частицы ≤2.5 мкм — смог, выхлопные газы' />
      <SensorCell fill={fill} label='PM10' field={data?.pm10 ?? null} tone={pmTone(data?.pm10.value ?? null)} description='частицы ≤10 мкм — пыль, пыльца' />
      <SensorCell fill={fill}
        label='Влажность'
        field={data?.humidity ?? null}
        tone={humidityTone(data?.humidity.value ?? null)}
        description='относительная влажность воздуха'
        history={humidityHistory}
        sparkId='humidity'
      />
      <SensorCell fill={fill}
        label='Температура'
        field={data?.temperature ?? null}
        tone={tempTone(data?.temperature.value ?? null)}
        description='температура воздуха в комнате'
        history={temperatureHistory}
        sparkId='temperature'
      />
      <SensorCell fill={fill} label='TVOC' field={data?.tvoc ?? null} tone={tvocTone(data?.tvoc.value ?? null)} description='летучие органические соединения (краски, химия)' />
    </div>
  )
  const controls = (tall = false) => (
    <>
      {/* Smart / Power / Manual — три равные кнопки в один ряд (порядок слева направо, как на разметке
          владельца). Power — та же команда, что раньше была отдельной широкой кнопкой «Выключить» внизу,
          просто переехала в середину этого ряда и стала переключателем-индикатором состояния (зелёный —
          включено, красный — выключено), а не статичной подписью «Выключить» */}
      <div className={tall ? 'flex flex-col gap-2 [&>button]:min-h-16 [&>button]:text-base' : 'flex items-center gap-2'}>
        <ControlButton
          filled={data?.mode === 'auto'}
          fillClass='bg-sky-500'
          disabled={!available || busy.has('mode')}
          ariaLabel={`Режим Smart: ${data?.mode === 'auto' ? 'включён' : 'выключен'}`}
          ariaPressed={data?.mode === 'auto'}
          onClick={() => pickMode('auto')}
        >
          {/* ON/OFF — явная текстовая индикация состояния, не только цветом заливки (жалоба владельца: по
              одному лишь цвету недостаточно очевидно, что именно сейчас нажато). Зелёный/красный здесь красят
              ТОЛЬКО текст подписи, а не фон кнопки — фон кнопки нейтральный sky-500/приглушённый (см.
              ControlButton выше): владелец явно развёл два сигнала, которые раньше путались в одном цвете */}
          <span className='flex flex-col items-center leading-tight'>
            <span>Smart</span>
            <span className={cn('text-[10px] font-bold', data?.mode === 'auto' ? 'text-emerald-300' : 'text-red-500')}>{data?.mode === 'auto' ? 'ON' : 'OFF'}</span>
          </span>
        </ControlButton>
        <ControlButton
          filled
          fillClass={data?.on ? 'bg-emerald-500' : 'bg-red-500'}
          disabled={!available || busy.has('power')}
          ariaLabel={data?.on ? 'Выключить TOWER' : 'Включить TOWER'}
          ariaPressed={data?.on ?? false}
          onClick={() => send({ action: 'power', value: data?.on ? 'off' : 'on' }, data?.on ? 'Выключение' : 'Включение')}
        >
          <Power className='size-4' />
        </ControlButton>
        <ControlButton
          filled={data?.mode === 'manual'}
          fillClass='bg-sky-500'
          disabled={!available || busy.has('mode')}
          ariaLabel={`Режим Manual: ${data?.mode === 'manual' ? 'включён' : 'выключен'}`}
          ariaPressed={data?.mode === 'manual'}
          onClick={() => pickMode('manual')}
        >
          <span className='flex flex-col items-center leading-tight'>
            <span>Manual</span>
            <span className={cn('text-[10px] font-bold', data?.mode === 'manual' ? 'text-emerald-300' : 'text-red-500')}>{data?.mode === 'manual' ? 'ON' : 'OFF'}</span>
          </span>
        </ControlButton>
      </div>

      <SpeedDots
        value={data?.speed ?? null}
        max={data?.speedSteps ?? 9}
        disabled={!available || data?.mode !== 'manual' || busy.has('speed')}
        onPick={(v) => send({ action: 'speed', value: v }, 'Скорость')}
        grid={tall}
      />
    </>
  )
  return { header, sensors, controls }
}

export function TowerCard() {
  const p = useTowerParts()
  return (
    <section className='space-y-2 rounded-xl border p-2' aria-label='UNIVERSAL: TOWER'>
      {p.header}
      {p.sensors()}
      {p.controls()}
    </section>
  )
}
