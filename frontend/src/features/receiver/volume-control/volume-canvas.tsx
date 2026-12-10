// Свободная раскладка карточки «Громкость» — эксперимент только для вида «Капсула» (fill), см. index.tsx
// (Крутилка/Пульт карточку не трогают, у них прежняя фиксированная вёрстка). Шесть независимых блоков —
// «Marantz» (title), крупная цифра (number), сама пилюля-заливка (capsule, БЕЗ кнопок/статуса — те раньше
// были прибиты к ней намертво, см. cornerButtons в volume-knob.tsx, теперь каждый отдельно), Mute (mute),
// «Заглушить» (duck), статус ONLINE/OFFLINE (online). Позиции — в процентах контейнера (receiver.volumeLayout,
// см. volume-layout.ts), протяжка — тот же приём, что у RangeSlider в led-card.tsx/самой громкости: pointer
// capture на блоке, локальный оверлей значения во время движения, отправка на сервер — по отпусканию/смене
// (не на каждый кадр, но и не без немедленной оптимистичной отдачи — см. commitField ниже).
//
// Переключатель вида (Крутилка/Пульт/Капсула) сюда сознательно не выведен: сама раскладка работает только
// для «Капсулы», так что в режиме редактирования эти чипы были бы не у дела. Сменить вид всё ещё можно —
// тот же receiver.volumeSkin виден и переключаем в компактном столбце «Марантц» на дашборде (там чипы
// показаны всегда, см. compact в use-volume.ts/index.tsx), просто не с этого экрана.
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { SCENE_COLORS, type SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import { levelOf, volumeWhole } from '@/lib/volume-drag'
import { DEFAULT_VOLUME_LAYOUT, dragBlock, SCENE_COLOR_HEX, type VolumeBlockId, type VolumeBlockLayout } from '@/lib/volume-layout'
import { SCENE_BG, SCENE_COLOR_LABEL } from '@/features/smarthome/scene-style'
import { StatusText } from '@/components/status-text'
import { Button } from '@/components/ui/button'
import { volumeLevelColor } from './skins'
import { useVolumeLayout } from './use-volume'
import { DuckButton, MuteButton } from './volume-knob'

const BLOCK_LABEL: Record<VolumeBlockId, string> = { title: '«Marantz»', number: 'Цифра громкости', capsule: 'Капсула', mute: 'Mute', duck: '«Заглушить»', online: 'ONLINE/OFFLINE', power: 'Питание ресивера' }
// У кого есть ползунок размера шрифта в мини-панели (см. BlockPanel) — online тоже текст (StatusText), просто
// раньше у него размер был зашит в className='text-xl' в volume-knob.tsx; здесь же это px через fontSize,
// как у title/number. power — такой же текстовый индикатор, см. ниже. У mute/duck (круглые кнопки) размера
// нет вовсе — только позиция
const HAS_FONT_SIZE = new Set<VolumeBlockId>(['title', 'number', 'online', 'power'])
// Питание ресивера (PW?/PWON/PWSTANDBY — receiver.ts) — НЕ статус связи с панелью (online/ONLINE-OFFLINE
// выше) и не Mute: отдельный реально опрашиваемый признак усилителя. ON — яркий зелёный акцент (как у чисел
// громкости, SCENE_COLOR_HEX.emerald), STANDBY/неизвестно — приглушённый серый (SCENE_COLOR_HEX.slate)
const POWER_LABEL: Record<'ON' | 'STANDBY' | 'UNKNOWN', string> = { ON: 'ON', STANDBY: 'STANDBY', UNKNOWN: '—' }
// Ручной цвет (та же палитра SCENE_COLOR, что у number/power) — теперь у всех четырёх текстовых блоков,
// не только у number/power: title и online раньше могли показываться только своим автоматическим цветом
// (тема/ONLINE-OFFLINE). AUTO_LABEL — подпись кнопки сброса на авто, своя для каждого (что именно «авто» значит)
const HAS_COLOR = new Set<VolumeBlockId>(['title', 'number', 'online', 'power'])
const AUTO_LABEL: Record<'title' | 'number' | 'online' | 'power', string> = {
  title: 'Обычный цвет темы',
  number: 'Авто (по громкости)',
  online: 'Авто (по ONLINE/OFFLINE)',
  power: 'Авто (по состоянию питания)',
}

type DragState = { id: VolumeBlockId; pid: number; startPx: { x: number; y: number }; startPos: { x: number; y: number } }

export function VolumeCanvas({
  editing,
  headerVolume,
  max,
  disabled,
  mute,
  online,
  power,
  onMute,
  onSend,
  knobNode,
}: {
  editing: boolean
  headerVolume: number | null
  max: number
  disabled: boolean
  mute: boolean
  online: boolean
  /** Реальное питание ресивера (PW?), не статус связи с панелью (online выше) — null, пока неизвестно */
  power: 'ON' | 'STANDBY' | null
  onMute?: () => void
  onSend: (value: number, final: boolean) => void
  /** собранный в index.tsx <VolumeKnob .../> — он же блок 'capsule': только пилюля-заливка, без кнопок/статуса
   *  (showMute/showDuck/showOnline/showBigNumber=false — их рисует сам VolumeCanvas отдельными блоками) */
  knobNode: React.ReactNode
}) {
  const { layoutOf, save } = useVolumeLayout()
  const containerRef = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<VolumeBlockId | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  // Локальный оптимистичный оверлей — и для протяжки (x/y), и для ползунков/цвета в мини-панели (w/h/
  // fontSize/color): без него контролируемый <input type=range> показывал бы старое значение из кэша до
  // ответа сервера (а range непрерывно шлёт onChange во время движения — i.e. не только по отпусканию), из-за
  // чего ползунок визуально «не слушался». Снимаем оверлей конкретного поля только когда сервер подтвердил
  // то же самое значение (await save в commitField/onContainerPointerUp) — иначе был бы заметный прыжок
  const [override, setOverride] = useState<Partial<Record<VolumeBlockId, Partial<VolumeBlockLayout>>>>({})

  useEffect(() => {
    if (!editing) setSelected(null)
  }, [editing])

  const blockOf = (id: VolumeBlockId): VolumeBlockLayout => ({ ...layoutOf(id), ...override[id] })

  /** Только локально (без сети) — двигает блок/ползунок на экране мгновенно. Вызывается на каждое промежуточное
   *  значение протяжки/ползунка (onChange у <input type=range> в React фактически срабатывает на nativeEvent
   *  'input', то есть НЕПРЕРЫВНО во время движения, не только по отпусканию) */
  const setLocal = (id: VolumeBlockId, patch: Partial<VolumeBlockLayout>) => setOverride((o) => ({ ...o, [id]: { ...o[id], ...patch } }))

  /** Реально отправить на сервер — вызывать ТОЛЬКО по отпусканию/завершению жеста (pointerup у ползунков,
   *  pointerup у протяжки блока, клик у кнопок цвета — там и так один клик, флуда нет). Раньше PUT уходил на
   *  каждое промежуточное значение ползунка — пачками по несколько в секунду, часть обгоняла другую в ответах,
   *  и сыпались ложные тосты «не удалось сохранить», хотя итоговое значение после отпускания было верным.
   *  Мерджим с тем, что уже есть (сервер + текущий оверлей), чтобы PUT не затёр соседние поля, которые сейчас
   *  не трогаем (тот же приём, что раньше, просто теперь вызывается реже) */
  const commitField = async (id: VolumeBlockId, patch: Partial<VolumeBlockLayout>) => {
    const merged = { ...layoutOf(id), ...override[id], ...patch }
    setLocal(id, patch)
    await save(id, merged)
    setOverride((o) => {
      const rest = { ...(o[id] ?? {}) } as Record<string, unknown>
      for (const k of Object.keys(patch)) delete rest[k]
      const next = { ...o }
      if (Object.keys(rest).length) next[id] = rest as Partial<VolumeBlockLayout>
      else delete next[id]
      return next
    })
  }

  const onBlockPointerDown = (id: VolumeBlockId) => (e: React.PointerEvent) => {
    if (!editing) return
    e.preventDefault()
    e.stopPropagation() // не даём контейнеру своим onPointerDown снять выделение сразу после выбора
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setSelected(id)
    const cur = blockOf(id)
    setDrag({ id, pid: e.pointerId, startPx: { x: e.clientX, y: e.clientY }, startPos: { x: cur.x, y: cur.y } })
  }
  const onContainerPointerMove = (e: React.PointerEvent) => {
    if (!drag || drag.pid !== e.pointerId) return
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    // капсула — только по вертикали: она и так почти на всю ширину канвы (см. w/h в DEFAULT_VOLUME_LAYOUT),
    // горизонтальная протяжка почти не даёт видимого эффекта, но легко утаскивает её край за пределы канвы
    const dx = drag.id === 'capsule' ? 0 : e.clientX - drag.startPx.x
    const dy = e.clientY - drag.startPx.y
    const next = dragBlock(drag.startPos, { x: dx, y: dy }, { w: rect.width, h: rect.height })
    setOverride((o) => ({ ...o, [drag.id]: { ...o[drag.id], x: next.x, y: next.y } }))
  }
  const onContainerPointerUp = async (e: React.PointerEvent) => {
    if (!drag || drag.pid !== e.pointerId) return
    const { id, startPos } = drag
    setDrag(null)
    const ov = override[id]
    const final = ov?.x !== undefined && ov?.y !== undefined ? { x: ov.x, y: ov.y } : startPos
    // просто тап без заметного сдвига — выделили блок, но позиция не менялась, сохранять нечего
    if (Math.abs(final.x - startPos.x) < 0.1 && Math.abs(final.y - startPos.y) < 0.1) return
    await commitField(id, { x: final.x, y: final.y })
  }
  // Тап по пустому месту канвы (не по блоку — блоки сами stopPropagation в onBlockPointerDown) снимает выделение
  const onContainerPointerDown = () => void (editing && setSelected(null))

  const title = blockOf('title')
  const number = blockOf('number')
  const capsule = blockOf('capsule')
  const muteBlock = blockOf('mute')
  const duckBlock = blockOf('duck')
  const onlineBlock = blockOf('online')
  const powerBlock = blockOf('power')
  const levelFrac = headerVolume === null ? 0 : levelOf(headerVolume, max)
  const numberOverride = layoutOf('number').color
  const numberColor = numberOverride ? SCENE_COLOR_HEX[numberOverride] : volumeLevelColor(levelFrac)
  // Ручной цвет power — та же схема, что у number: перекрывает автоматическую раскраску по ON/STANDBY
  // (null — явный сброс на авто), выбирается тем же набором свотчей SCENE_COLOR (см. BlockPanel ниже)
  const powerOverride = layoutOf('power').color
  const powerColor = powerOverride ? SCENE_COLOR_HEX[powerOverride] : SCENE_COLOR_HEX[power === 'ON' ? 'emerald' : 'slate']
  // title/online — та же возможность ручного цвета, что у number/power: null — прежняя автоматика (обычный
  // цвет темы у title; раскраска по ONLINE/OFFLINE у online, как в StatusText), иначе — выбранный SCENE_COLOR.
  // titleColor===null означает «нет оверрайда» — тогда className ниже оставляет обычный text-info (тему)
  const titleOverride = layoutOf('title').color
  const titleColor = titleOverride ? SCENE_COLOR_HEX[titleOverride] : null
  const onlineOverride = layoutOf('online').color
  const onlineColor = onlineOverride ? SCENE_COLOR_HEX[onlineOverride] : undefined
  const selectedLayout = selected ? blockOf(selected) : null

  /** Общие классы/обработчик позиционируемого блока — один и тот же паттерн для всех семи ниже */
  const blockCls = (id: VolumeBlockId, extra?: string) =>
    cn('absolute', extra, editing && 'cursor-grab touch-none outline-2 outline-offset-4 outline-dashed outline-transparent', editing && selected === id && 'outline-info/70')
  const blockStyle = (id: VolumeBlockId, extra?: React.CSSProperties) => {
    const b = id === 'title' ? title : id === 'number' ? number : id === 'capsule' ? capsule : id === 'mute' ? muteBlock : id === 'duck' ? duckBlock : id === 'online' ? onlineBlock : powerBlock
    return { left: `${b.x}%`, top: `${b.y}%`, transform: 'translate(-50%, -50%)', ...extra }
  }
  // title/online — на iPhone (узкий контейнер, см. aspect-[3/4] в volume-control/index.tsx) надпись «Marantz»
  // и ONLINE/OFFLINE при сохранённом крупном fontSize могли налезать друг на друга/соседние блоки — clamp()
  // с cqw (% ширины САМОГО канваса, не вьюпорта — containerType ниже) держит реальный размер не больше
  // сохранённого (верхняя граница — ту же, что настроена ползунком в BlockPanel), но уменьшает его на узких
  // контейнерах; на вкладке UNIVERSAL/desktop (контейнер обычно не ýже ~350px) верхняя граница почти всегда
  // выигрывает и видимый размер не меняется
  const responsiveFontSize = (px: number | undefined, cqwFactor: number) => `clamp(11px, ${cqwFactor}cqw, ${px ?? 16}px)`

  return (
    <div className='flex h-full w-full flex-col gap-2'>
      <div
        ref={containerRef}
        data-testid='volume-canvas-container'
        className='relative min-h-0 flex-1 overflow-hidden rounded-xl'
        style={{ touchAction: editing ? 'none' : 'auto', containerType: 'inline-size' }}
        onPointerDown={onContainerPointerDown}
        onPointerMove={editing ? onContainerPointerMove : undefined}
        onPointerUp={editing ? onContainerPointerUp : undefined}
        onPointerCancel={editing ? onContainerPointerUp : undefined}
      >
        <div
          role={editing ? 'button' : undefined}
          aria-label={editing ? 'Надпись «Marantz» — потянуть, чтобы переместить' : undefined}
          className={blockCls('title', cn('font-extrabold select-none rounded-md', !titleColor && 'text-info'))}
          style={blockStyle('title', { fontSize: responsiveFontSize(title.fontSize, 6), lineHeight: 1.1, color: titleColor ?? undefined })}
          onPointerDown={onBlockPointerDown('title')}
        >
          Marantz
        </div>
        <div
          role={editing ? 'button' : undefined}
          aria-label={editing ? 'Цифра громкости — потянуть, чтобы переместить' : undefined}
          aria-live='polite'
          className={blockCls('number', 'rounded-lg px-3 py-0.5 font-black tabular-nums transition-colors duration-300 select-none')}
          // Как у title/online: не больше сохранённого, но меньше на маленьком холсте. 8.5cqw — при ширине холста
          // 424 px (вкладка «Volume» на 1920×1080) это ровно 36 px (дефолт), т.е. на больших экранах цифра как
          // сохранена; на 1366×768 (холст 285 px) — ~24 px, и плашка цифры больше не упирается в верх капсулы
          style={blockStyle('number', { fontSize: responsiveFontSize(number.fontSize, 8.5), background: '#121820', color: numberColor })}
          onPointerDown={onBlockPointerDown('number')}
        >
          {volumeWhole(headerVolume)}
        </div>
        <div
          role={editing ? 'button' : undefined}
          aria-label={editing ? 'Капсула — потянуть, чтобы переместить' : undefined}
          data-testid='volume-canvas-capsule'
          className={blockCls('capsule', 'rounded-2xl')}
          style={blockStyle('capsule', { width: `${capsule.w}%`, height: `${capsule.h}%` })}
          onPointerDown={onBlockPointerDown('capsule')}
        >
          {knobNode}
        </div>
        <div
          role={editing ? 'button' : undefined}
          aria-label={editing ? 'Mute — потянуть, чтобы переместить' : undefined}
          className={blockCls('mute', 'rounded-full')}
          style={blockStyle('mute')}
          onPointerDown={onBlockPointerDown('mute')}
        >
          {/* disabled || editing — в режиме редактирования блок сам по себе не должен работать как настоящая
              кнопка (тап/протяжка тут значит «переместить», а не «замьютить»/«подкрутить тише») */}
          <MuteButton mute={mute} disabled={disabled || editing} onMute={onMute} />
        </div>
        <div
          role={editing ? 'button' : undefined}
          aria-label={editing ? '«Заглушить» — потянуть, чтобы переместить' : undefined}
          className={blockCls('duck', 'rounded-full')}
          style={blockStyle('duck')}
          onPointerDown={onBlockPointerDown('duck')}
        >
          <DuckButton value={headerVolume} disabled={disabled || editing} onSend={onSend} />
        </div>
        <div
          role={editing ? 'button' : undefined}
          aria-label={editing ? 'Статус ONLINE/OFFLINE — потянуть, чтобы переместить' : undefined}
          className={blockCls('online')}
          style={blockStyle('online')}
          onPointerDown={onBlockPointerDown('online')}
        >
          {/* style, не className='text-xl' — размер теперь из receiver.volumeLayout (fontSize), регулируется
              ползунком в BlockPanel; inline style всегда перебивает классы из базового StatusText (цвет —
              тоже: onlineColor задан — перекрывает text-emerald-500/text-red-500, undefined — обычная автоматика) */}
          <StatusText on={online} onLabel='ONLINE' offLabel='OFFLINE' style={{ fontSize: responsiveFontSize(onlineBlock.fontSize, 5.5), color: onlineColor }} />
        </div>
        <div
          role={editing ? 'button' : undefined}
          aria-label={editing ? 'Питание ресивера — потянуть, чтобы переместить' : undefined}
          className={blockCls('power', 'font-extrabold tracking-wide uppercase select-none drop-shadow-sm')}
          style={blockStyle('power', { fontSize: powerBlock.fontSize, color: powerColor })}
          onPointerDown={onBlockPointerDown('power')}
        >
          {POWER_LABEL[power ?? 'UNKNOWN']}
        </div>
      </div>
      {editing && selected && selectedLayout && (
        <BlockPanel
          id={selected}
          layout={selectedLayout}
          onFontSizeChange={(v) => setLocal(selected, { fontSize: v })}
          onFontSizeCommit={(v) => void commitField(selected, { fontSize: v })}
          onHeightChange={(v) => setLocal(selected, { h: v })}
          onHeightCommit={(v) => void commitField(selected, { h: v })}
          onWidthChange={(v) => setLocal(selected, { w: v })}
          onWidthCommit={(v) => void commitField(selected, { w: v })}
          onColor={(v) => void commitField(selected, { color: v })}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}

/** Мини-панель выбранного блока — ползунок размера (шрифт у title/number/online, ширина+высота у capsule,
 *  ничего — у mute/duck, у них только позиция) и, только у number, выбор цвета: палитра SCENE_COLORS (как у
 *  плиток/сцен, см. SCENE_BG) плюс «VU» — явный сброс на автоматическую VU-раскраску (volumeLevelColor в
 *  skins.tsx), которую ручной цвет перекрывает.
 *
 *  У каждого range-инпута ДВА обработчика, не один: onChange двигает блок на экране мгновенно, но НЕ шлёт
 *  ничего на сервер (это просто setLocal в VolumeCanvas) — onPointerUp/onKeyUp/onBlur коммитят реальный PUT,
 *  причём один раз, по факту отпускания/окончания жеста. Раньше обе роли выполнял один onChange, а React
 *  привязывает onChange у <input type=range> к нативному 'input', который стреляет НЕПРЕРЫВНО во время
 *  протяжки — пачка PUT в секунду приводила к гонке ответов и ложным тостам «не удалось сохранить» (хотя
 *  итоговое значение после отпускания было верным) */
function BlockPanel({
  id,
  layout,
  onFontSizeChange,
  onFontSizeCommit,
  onHeightChange,
  onHeightCommit,
  onWidthChange,
  onWidthCommit,
  onColor,
  onClose,
}: {
  id: VolumeBlockId
  layout: VolumeBlockLayout
  onFontSizeChange: (v: number) => void
  onFontSizeCommit: (v: number) => void
  onHeightChange: (v: number) => void
  onHeightCommit: (v: number) => void
  onWidthChange: (v: number) => void
  onWidthCommit: (v: number) => void
  onColor: (c: SceneColor | null) => void
  onClose: () => void
}) {
  return (
    <div className='flex shrink-0 flex-wrap items-center gap-3 rounded-xl border bg-muted/30 p-2'>
      <span className='text-xs font-semibold text-muted-foreground'>{BLOCK_LABEL[id]}</span>
      {id === 'capsule' ? (
        // Ширина и высота — СТОЛБЦОМ, не в один ряд: два range-инпута рядом в тесной строке (была версия с
        // flex-1 min-w-0 у обоих) сжимались настолько, что подписи «Ширина»/«Высота» налезали друг на друга
        // на узких экранах — min-w-0 разрешает флекс-элементу ужаться куда угодно, включая меньше ширины
        // своего текста. В столбец — у каждого вся ширина панели, подписи больше не конкурируют за место
        <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
          <label className='flex items-center gap-2 text-xs text-muted-foreground'>
            Ширина
            <input
              type='range'
              min={30}
              max={98}
              value={layout.w ?? DEFAULT_VOLUME_LAYOUT.capsule.w}
              onChange={(e) => onWidthChange(Number(e.target.value))}
              onPointerUp={(e) => onWidthCommit(Number(e.currentTarget.value))}
              onKeyUp={(e) => onWidthCommit(Number(e.currentTarget.value))}
              onBlur={(e) => onWidthCommit(Number(e.currentTarget.value))}
              className='flex-1'
              style={{ touchAction: 'manipulation' }}
            />
          </label>
          <label className='flex items-center gap-2 text-xs text-muted-foreground'>
            Высота
            <input
              type='range'
              min={25}
              max={95}
              value={layout.h ?? DEFAULT_VOLUME_LAYOUT.capsule.h}
              onChange={(e) => onHeightChange(Number(e.target.value))}
              onPointerUp={(e) => onHeightCommit(Number(e.currentTarget.value))}
              onKeyUp={(e) => onHeightCommit(Number(e.currentTarget.value))}
              onBlur={(e) => onHeightCommit(Number(e.currentTarget.value))}
              className='flex-1'
              style={{ touchAction: 'manipulation' }}
            />
          </label>
        </div>
      ) : HAS_FONT_SIZE.has(id) ? (
        <label className='flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground'>
          Размер
          <input
            type='range'
            min={14}
            max={64}
            value={layout.fontSize ?? DEFAULT_VOLUME_LAYOUT[id].fontSize}
            onChange={(e) => onFontSizeChange(Number(e.target.value))}
            onPointerUp={(e) => onFontSizeCommit(Number(e.currentTarget.value))}
            onKeyUp={(e) => onFontSizeCommit(Number(e.currentTarget.value))}
            onBlur={(e) => onFontSizeCommit(Number(e.currentTarget.value))}
            className='flex-1'
            style={{ touchAction: 'manipulation' }}
          />
        </label>
      ) : (
        <span className='flex-1 text-xs text-muted-foreground'>потяните блок, чтобы переместить</span>
      )}
      {HAS_COLOR.has(id) && (
        <div className='flex flex-wrap items-center gap-1.5' role='radiogroup' aria-label={`Цвет: ${BLOCK_LABEL[id]}`}>
          <button
            type='button'
            role='radio'
            aria-checked={layout.color == null}
            aria-label={AUTO_LABEL[id as 'title' | 'number' | 'online' | 'power']}
            title={AUTO_LABEL[id as 'title' | 'number' | 'online' | 'power']}
            onClick={() => onColor(null)}
            className={cn(
              'flex size-6 items-center justify-center rounded-full border font-bold',
              id === 'number' ? 'text-[8px]' : 'text-[6px]',
              layout.color == null ? 'border-foreground bg-muted' : 'border-border/70 text-muted-foreground'
            )}
          >
            {id === 'number' ? 'VU' : 'AUTO'}
          </button>
          {SCENE_COLORS.map((c) => (
            <button
              key={c}
              type='button'
              role='radio'
              aria-checked={layout.color === c}
              aria-label={SCENE_COLOR_LABEL[c]}
              title={SCENE_COLOR_LABEL[c]}
              onClick={() => onColor(c)}
              className={cn('size-6 rounded-full', SCENE_BG[c], layout.color === c && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')}
            />
          ))}
        </div>
      )}
      <Button type='button' size='icon' variant='ghost' className='size-6 shrink-0' aria-label='Снять выделение' onClick={onClose}>
        <X className='size-3.5' />
      </Button>
    </div>
  )
}
