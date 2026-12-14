// Регулятор громкости: протяжка пальцем вверх/вниз (Pointer Events + setPointerCapture, страница при этом не скроллится).
// Положение следует за пальцем сразу (оптимистично), на сервер уходит не чаще кадра и только последнее значение
// (этим занимается use-volume). Опрос состояния во время протяжки положение не перезаписывает: показывается своё значение.
import { useEffect, useRef, useState } from 'react'
import { ArrowUpToLine, Volume1, Volume2, VolumeX } from 'lucide-react'
import { StatusText } from '@/components/status-text'
import { cn } from '@/lib/utils'
import { dragSensitivity, dragSpan, dragToVolume, isFillSkin, levelOf, STEP, stepVolume, volumeUnits, volumeWhole, VOLUME_SKIN_TITLE, VOLUME_SKINS, type VolumeSkin } from '@/lib/volume-drag'
import { buzz } from '../use-hold'
import { CapsuleSkin, DjSkin, KnobSkin, LadderSkin, MixerSkin, volumeLevelColor } from './skins'

export type VolumeKnobProps = {
  value: number | null // текущая громкость по данным сервера (null — неизвестна)
  max: number // потолок (config.marantz.maxVolume с сервера)
  mute: boolean
  disabled: boolean // ресивер выключен или нет связи
  reason?: string | null // подпись, почему регулятор серый
  skin: VolumeSkin
  onSkin?: (s: VolumeSkin) => void // переключатель скина (в компактном виде не показываем)
  onSend: (value: number, final: boolean) => void
  /** живое значение протяжки (null — протяжки нет, показывать подтверждённое с сервера): для цифры в шапке
   *  карточки (MarantzStatusRow в index.tsx), которая иначе ждёт следующего опроса ['receiver'] (10 с) */
  onLiveVolume?: (v: number | null) => void
  onMute?: () => void
  /** статус связи с ресивером — только для fill-«Капсулы»: рисуется между угловыми кнопками Mute/«Заглушить»
   *  (в шапке карточки для этого вида он больше не показывается, см. index.tsx/MarantzStatusRow) */
  online?: boolean
  compact?: boolean
  fullScreen?: boolean
  fill?: boolean // «Капсула» в карточке «Громкость»: растянуться на всю высоту родителя вместо фиксированных h-48/h-64
  /** крупная цифра над капсулой (см. cornerButtons) — скрыть, когда её рисует кто-то снаружи отдельным
   *  свободно позиционируемым блоком (volume-canvas.tsx: там цифра — свой блок 'number', не часть капсулы).
   *  По умолчанию true — везде, где такого внешнего блока нет (compact/fullScreen), ничего не меняется */
  showBigNumber?: boolean
  /** см. SkinProps.capsuleFillWidth в skins.tsx — пилюля на всю ширину своей обёртки, без aspect-ratio.
   *  Используется только для блока 'capsule' свободной раскладки (volume-canvas.tsx), по умолчанию false —
   *  везде остальным (compact/fullScreen/мобильная вкладка Volume) оставляет прежнюю узкую форму */
  capsuleFillWidth?: boolean
  /** showMute/showDuck/showOnline — как showBigNumber: скрыть эти три элемента внутри VolumeKnob, когда их
   *  рисует отдельными свободно позиционируемыми блоками кто-то снаружи (volume-canvas.tsx: там это блоки
   *  'mute'/'duck'/'online', не часть капсулы). По умолчанию true — везде, где такого внешнего блока нет,
   *  ничего не меняется: все три по-прежнему рисуются сами внутри cornerButtons (см. ниже) */
  showMute?: boolean
  showDuck?: boolean
  showOnline?: boolean
}

/** Кнопка Mute — переиспользуемая (встроенная в cornerButtons ниже ИЛИ отдельным свободным блоком,
 *  см. volume-canvas.tsx): сама не позиционируется (без absolute/inset) — это решает вызывающая сторона */
export function MuteButton({ mute, disabled, onMute, className }: { mute: boolean; disabled: boolean; onMute?: () => void; className?: string }) {
  return (
    <button
      type='button'
      aria-pressed={mute}
      aria-label={mute ? 'Включить звук' : 'Выключить звук (Mute)'}
      disabled={disabled || !onMute}
      onClick={() => {
        buzz()
        onMute?.()
      }}
      className={cn(
        'flex size-24 items-center justify-center rounded-full transition-colors active:scale-95',
        mute ? 'bg-destructive text-destructive-foreground' : 'bg-destructive/15 text-destructive hover:bg-destructive/25',
        className,
      )}
      style={{ touchAction: 'manipulation' }}
    >
      <VolumeX className='size-10' aria-hidden />
    </button>
  )
}

/** Кнопка «Заглушить» (push-to-duck) — переиспользуемая, та же логика, что раньше жила прямо в VolumeKnob:
 *  пока нажата, громкость временно снижена на 12 от значения на момент нажатия; отпустили (pointerup/cancel/
 *  leave) — возврат к этому же сохранённому значению, а не к текущему (оно могло измениться за это время,
 *  например протяжкой — но тут протяжки уже нет, так что это скорее задел на будущее, чем реальный кейс) */
export function DuckButton({ value, disabled, onSend, className }: { value: number | null; disabled: boolean; onSend: (v: number, final: boolean) => void; className?: string }) {
  const duck = useRef<{ base: number; pid: number } | null>(null)
  const duckDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || value === null) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const base = value
    duck.current = { base, pid: e.pointerId }
    buzz()
    onSend(Math.max(0, base - 12), true)
  }
  const duckUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = duck.current
    if (!st || st.pid !== e.pointerId) return
    duck.current = null
    onSend(st.base, true)
  }
  return (
    <button
      type='button'
      aria-label='Заглушить (пока нажато, −12)'
      disabled={disabled || value === null}
      onPointerDown={duckDown}
      onPointerUp={duckUp}
      onPointerCancel={duckUp}
      onPointerLeave={duckUp}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        'flex size-24 items-center justify-center rounded-full bg-sky-500/15 text-sky-500 transition-colors select-none hover:bg-sky-500/25 active:scale-95 active:bg-sky-500/30',
        className,
      )}
      style={{ touchAction: 'manipulation' }}
    >
      <Volume1 className='size-10' aria-hidden />
    </button>
  )
}

/** Переключатель вида регулятора (Крутилка/Пульт/Капсула) — вынесен из VolumeKnob, чтобы его можно было
 *  показать и СНАРУЖИ (тулбар над свободной раскладкой карточки «Громкость», см. volume-canvas.tsx), а не
 *  только внутри самого регулятора (compact — столбец «Марантц», см. onSkin в VolumeKnob ниже) */
export function VolumeSkinSwitch({ skin, onSkin }: { skin: VolumeSkin; onSkin: (s: VolumeSkin) => void }) {
  return (
    <div className='flex flex-wrap items-center gap-1' role='group' aria-label='Вид регулятора'>
      {VOLUME_SKINS.map((s) => (
        <button
          key={s}
          type='button'
          data-chip={s}
          aria-pressed={s === skin}
          onClick={() => onSkin(s)}
          className={cn('rounded-full border px-3 py-1 text-xs transition-colors', s === skin ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted')}
          style={{ touchAction: 'manipulation' }}
        >
          {VOLUME_SKIN_TITLE[s]}
        </button>
      ))}
    </div>
  )
}

/** prefers-reduced-motion: упрощённая подсветка без анимаций */
function useReducedMotion() {
  const [reduced, setReduced] = useState(() => (typeof window === 'undefined' ? false : !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!m) return
    const on = () => setReduced(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return reduced
}

const SKIN_VIEW = { knob: KnobSkin, mixer: MixerSkin, capsule: CapsuleSkin, dj: DjSkin, ladder: LadderSkin } as const

const HOLD_AFTER_RELEASE_MS = 1800 // сколько показываем своё значение после отпускания (дольше, чем сверка состояния в use-volume)

export function VolumeKnob({
  value,
  max,
  mute,
  disabled,
  reason,
  skin,
  onSkin,
  onSend,
  onLiveVolume,
  onMute,
  online = false,
  compact = false,
  fill = false,
  showBigNumber = true,
  capsuleFillWidth = false,
  showMute = true,
  showDuck = true,
  showOnline = true,
}: VolumeKnobProps) {
  const reduced = useReducedMotion()
  const [drag, setDrag] = useState<{ value: number; dragging: boolean; dir: -1 | 0 | 1 } | null>(null)
  const d = useRef({ pid: -1, startY: 0, start: 0, sens: 0, last: 0, next: null as number | null, raf: 0, bumped: false })
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nodeRef = useRef<HTMLDivElement>(null)
  useEffect(() => () => void (hold.current && clearTimeout(hold.current)), [])

  // Поворот экрана (или любой другой resize) ПОСРЕДИ активной протяжки: sens в d.current считан из
  // window.innerHeight на момент onPointerDown, startY — из e.clientY на тот же момент. После разворота оба
  // устарели — координата пальца в следующих onPointerMove отсчитывается уже от новой геометрии экрана,
  // и dy = e.clientY − startY может дать мусорный скачок (типично около максимума). Правильно тут не
  // пересчитать, а полностью прервать жест: не коммитим то, что успело нарисоваться, pid сбрасываем в -1 —
  // случайный пришедший позже pointerup с тем же pointerId станет безопасным no-op тем же способом, что и
  // всегда (см. ранний return по d.current.pid в onPointerUp ниже), onSend вообще не вызываем ни разу.
  useEffect(() => {
    const onResize = () => {
      if (d.current.pid === -1) return
      if (d.current.raf) {
        cancelAnimationFrame(d.current.raf)
        d.current.raf = 0
      }
      const pid = d.current.pid
      d.current.pid = -1
      d.current.next = null
      nodeRef.current?.releasePointerCapture?.(pid)
      if (hold.current) clearTimeout(hold.current)
      setDrag(null)
      onLiveVolume?.(null)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [onLiveVolume])

  const shown = drag ? drag.value : (value ?? 0)
  const Skin = SKIN_VIEW[skin]

  const release = (v: number, dragging = false) => {
    if (hold.current) clearTimeout(hold.current)
    setDrag({ value: v, dragging, dir: 0 })
    onLiveVolume?.(v)
    hold.current = setTimeout(() => {
      setDrag(null)
      onLiveVolume?.(null)
    }, HOLD_AFTER_RELEASE_MS)
  }

  const flush = () => {
    d.current.raf = 0
    const v = d.current.next
    if (v === null) return
    d.current.next = null
    const dir = v > d.current.last ? 1 : v < d.current.last ? -1 : 0
    d.current.last = v
    setDrag({ value: v, dragging: true, dir })
    onLiveVolume?.(v)
    onSend(v, false)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // preventDefault/захват указателя — ВСЕГДА, даже если регулятор disabled: иначе браузер при протяжке
    // мышью/пальцем по офлайн-капсуле не видит в этом обработчике повода не начинать нативное выделение
    // текста/скролл страницы (см. onPointerMove) — раньше ранний return здесь (до preventDefault) именно это
    // и разрешал. Значение при disabled не трогаем — просто не ведём дальше стейт-машину протяжки.
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (hold.current) clearTimeout(hold.current)
    d.current.pid = e.pointerId
    d.current.startY = e.clientY
    if (disabled || value === null) return
    Object.assign(d.current, { start: value, sens: dragSensitivity(max, dragSpan(window.innerHeight)), last: value, next: null, bumped: false })
    setDrag({ value, dragging: true, dir: 0 })
    onLiveVolume?.(value)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (d.current.pid !== e.pointerId) return
    // touch-action:none (на самой поверхности) не действует на мышь — это чисто touch-свойство. Указатель
    // захвачен (setPointerCapture в onPointerDown), но без preventDefault здесь браузер всё равно может начать
    // нативное выделение текста/авто-скролл страницы при движении мыши за пределы узкой капсулы
    e.preventDefault()
    if (disabled || value === null) return
    const out = dragToVolume({ start: d.current.start, dy: e.clientY - d.current.startY, max, sensitivity: d.current.sens })
    if (out.atTop && !d.current.bumped) {
      d.current.bumped = true
      buzz() // упор в потолок
    } else if (!out.atTop) d.current.bumped = false
    d.current.next = out.value
    if (!d.current.raf) d.current.raf = requestAnimationFrame(flush)
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (d.current.pid !== e.pointerId) return
    d.current.pid = -1
    if (disabled || value === null) return
    if (d.current.raf) {
      cancelAnimationFrame(d.current.raf)
      d.current.raf = 0
    }
    let v = d.current.next ?? d.current.last
    d.current.next = null
    // «Лесенка»: тап (без протяжки) по сегменту — громкость этого сегмента. Рост за команду всё равно ограничивает
    // сервер (+3), так что случайный тап по верху шкалы не взорвёт колонки — поднимет на 3
    const col = skin === 'ladder' && Math.abs(e.clientY - d.current.startY) < 6 && v === d.current.start ? nodeRef.current?.querySelector('[data-ladder-col]') : null
    if (col) {
      const r = col.getBoundingClientRect()
      const f = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / Math.max(1, r.height)))
      v = Math.min(max, Math.round((f * max) / STEP) * STEP)
      if (v === d.current.start) return release(v)
      buzz()
    }
    onSend(v, true) // финальное значение и сверка состояния
    release(v)
  }

  // кнопки ±5 у «Капсулы»: тот же путь, что у клавиатуры — одно финальное значение, границы 0…потолок
  const step = (delta: number) => {
    if (disabled || value === null) return
    const v = stepVolume(shown, delta, max)
    buzz()
    onSend(v, true)
    release(v)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || value === null) return
    const by = { ArrowUp: 0.5, ArrowDown: -0.5, PageUp: 3, PageDown: -3 } as Record<string, number>
    const v = e.key === 'Home' ? 0 : e.key === 'End' ? max : e.key in by ? stepVolume(shown, by[e.key], max) : null
    if (v === null) return
    e.preventDefault()
    onSend(v, true)
    release(v)
  }

  const active = drag?.dragging === true
  const skinProps = { value: shown, max, active, dir: drag?.dir ?? 0, mute, disabled, reduced, compact, fill, capsuleFillWidth, onStep: step }
  // Mute/«Заглушить»/ONLINE — небольшие элементы по нижним углам карточки, только в fill-виде (карточка
  // «Громкость» на UNIVERSAL, вкладка «Volume»): лежат поверх капсулы (position: absolute), не в общем
  // потоке, поэтому сама капсула остаётся на всю высоту карточки и по центру. В остальных видах Mute
  // остаётся прежней текстовой кнопкой со значением ниже (см. !fill блок). Тот же флаг гейтит крупную
  // цифру над капсулой — раньше она была в шапке карточки (index.tsx/MarantzStatusRow), теперь переехала
  // сюда, но только для этого вида (Крутилку/Пульт не трогаем). anyCorner — хотя бы один из трёх элементов
  // реально рисуется ЗДЕСЬ (а не снаружи отдельным блоком свободной раскладки, см. showMute/showDuck/
  // showOnline) — только тогда есть смысл резервировать нижнюю полосу (pb-28): у «голой» пилюли свободной
  // раскладки (volume-canvas.tsx передаёт все три false) резервировать нечего, полоса там не нужна вовсе
  const cornerButtonsEligible = fill && isFillSkin(skin)
  const anyCorner = cornerButtonsEligible && (showMute || showDuck || showOnline)
  const bigVolume = disabled || value === null ? null : shown
  const levelFrac = disabled || value === null ? 0 : levelOf(shown, max)
  return (
    <div data-volume-knob data-skin={skin} data-state={disabled ? 'off' : active ? 'active' : 'on'} className={cn('flex min-w-0 flex-col gap-2', fill && 'h-full')}>
      {onSkin && <VolumeSkinSwitch skin={skin} onSkin={onSkin} />}
      {/* Крупная цифра громкости над самой капсулой — отдельной строкой перед областью протяжки (раньше
          сидела в шапке карточки, см. index.tsx/MarantzStatusRow). Тёмная подложка (тот же #121820, что у
          пилюли CapsuleSkin) — без неё белый цвет нижней границы шкалы (VU_STOPS в skins.tsx) был бы не
          виден на светлой теме, тёмная подложка держит контраст независимо от темы страницы. Цвет — не
          фиксированный акцент капсулы, а VU-метр по уровню громкости (volumeLevelColor), transition — только
          на цвет (переходы положения запрещены везде в этом файле, см. шапку skins.tsx) */}
      {cornerButtonsEligible && showBigNumber && (
        <div className='flex shrink-0 justify-center'>
          <span
            className={cn('rounded-lg px-3 py-0.5 text-4xl font-black tabular-nums', !reduced && 'transition-colors duration-300')}
            style={{ background: '#121820', color: volumeLevelColor(levelFrac) }}
            aria-live='polite'
          >
            {volumeWhole(bigVolume)}
          </span>
        </div>
      )}
      {/* область протяжки: высоту задаёт сам вид регулятора, лишних полей вокруг нет (fill — высоту вместо этого
          задаёт родитель, см. комментарий у VolumeKnobProps.fill). Обёртка — relative, не серая: бейдж связи
          рисуется на ней, чтобы не гаснуть под grayscale внутренней поверхности. В fill-виде капсула занимает
          всё это место (h-full, по центру — см. CapsuleSkin в skins.tsx), а небольшие круглые кнопки
          Mute/«Заглушить» лежат поверх неё по нижним углам (position: absolute, см. ниже) — не в потоке,
          высоту с капсулой не делят. Раньше клиренс под кнопки резервировался боковым padding (px) — это
          СУЖАЛО капсулу: её ширина считается из высоты через aspect-ratio (см. CapsuleSkin в skins.tsx), и
          уменьшение доступной ШИРИНЫ ломало эту пропорцию (капсула становилась у́же, а не меньше целиком).
          pb-28 вместо px — резервирует место под кнопки по ВЫСОТЕ (капсула просто не дорастает до нижней
          полосы, где они лежат), а по ширине капсула остаётся на своей естественной, непережатой пропорции */}
      <div className={cn('relative', fill && 'flex-1 min-h-0')}>
        <div
          ref={nodeRef}
          role='slider'
          tabIndex={disabled ? -1 : 0}
          aria-label='Громкость ресивера'
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={shown}
          aria-valuetext={volumeUnits(value === null ? null : shown)}
          aria-disabled={disabled}
          data-surface
          className={cn(
            'w-full min-w-0 select-none rounded-2xl outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-ring',
            fill ? 'h-full' : 'py-1',
            anyCorner && 'pb-28',
            // pointer-events-none тут раньше и глушил скролл-фикс: при disabled событие не долетало до
            // onPointerDown/Move вообще (браузер отдавал его тому, что под капсулой), а не просто не меняло
            // значение. Сами изменения значения всё равно гасятся внутри обработчиков (disabled-проверка выше)
            disabled ? 'cursor-default opacity-45 grayscale' : 'cursor-ns-resize',
            !reduced && 'transition-[filter,opacity] duration-300',
          )}
          style={{ touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          onContextMenu={(e) => e.preventDefault()}
        >
          <Skin {...skinProps} />
        </div>
        {cornerButtonsEligible && showMute && <MuteButton mute={mute} disabled={disabled} onMute={onMute} className='absolute bottom-1 left-1' />}
        {/* Статус связи — между угловыми кнопками, по центру нижней полосы (раньше был в шапке карточки,
            см. index.tsx/MarantzStatusRow): h-24 + items-center — та же высота и вертикальный центр, что
            у кнопок (size-24) слева/справа, поэтому все три элемента этого ряда выровнены по одной линии.
            text-xl — крупнее обычного бейджа (по умолчанию text-sm у StatusText): тут это не мелкая
            плитка-выключатель, а единственный статус-индикатор на весь fill-вид, должен читаться издали */}
        {cornerButtonsEligible && showOnline && (
          <span className='absolute bottom-1 left-1/2 flex h-24 -translate-x-1/2 items-center justify-center'>
            <StatusText on={online} onLabel='ONLINE' offLabel='OFFLINE' className='text-xl' />
          </span>
        )}
        {cornerButtonsEligible && showDuck && <DuckButton value={disabled ? null : shown} disabled={disabled} onSend={onSend} className='absolute bottom-1 right-1' />}
      </div>
      {/* Значение, Mute и потолок — видно у всех видов, кроме «Громкости» (fill): там карточка — только
          сама капсула, без текста и без кнопки Mute (она остаётся в «Пульте» ресивера и на вкладке Volume) */}
      {!fill && (
        <div className='flex items-center justify-between gap-2'>
          <button
            type='button'
            data-mute
            aria-pressed={mute}
            aria-label={mute ? 'Включить звук' : 'Выключить звук (Mute)'}
            disabled={disabled || !onMute}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              buzz()
              onMute?.()
            }}
            className={cn('-mx-1 flex items-center gap-1.5 rounded-xl px-1 font-bold tabular-nums leading-none', compact ? 'text-2xl' : 'text-3xl', mute ? 'text-destructive' : 'text-foreground', !reduced && 'transition-colors duration-200')}
            style={{ touchAction: 'manipulation' }}
          >
            {mute ? <VolumeX className='size-4 shrink-0' aria-hidden /> : <Volume2 className='size-4 shrink-0' aria-hidden />}
            <span className='flex flex-col items-start'>
              <span aria-live='polite'>{volumeUnits(value === null ? null : shown)}</span>
              <span className='text-[10px] font-normal text-muted-foreground'>{mute ? 'Звук выключен' : 'тап — Mute'}</span>
            </span>
          </button>
          <span className='inline-flex items-center gap-1 text-xs text-muted-foreground'>
            <ArrowUpToLine className='size-3.5' aria-hidden />
            потолок <span className='tabular-nums'>{volumeUnits(max)}</span>
          </span>
        </div>
      )}
      {/* В fill («Громкость» на UNIVERSAL, вкладка «Volume») статус online/offline уже показан между
          угловыми кнопками выше (см. cornerButtons) — этот текст тут не нужен, иначе было бы два сообщения */}
      {!fill && disabled && reason && <p className='text-xs text-muted-foreground'>{reason}</p>}
    </div>
  )
}
