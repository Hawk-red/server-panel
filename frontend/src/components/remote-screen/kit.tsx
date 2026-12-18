// Общие части экранов «Пульта» по макетам владельца (UNIVERSAL 17.12.2026, SAMSUNG 18.12.2026): квадратная плитка с
// долгим нажатием (или автоповтором), сетка плиток с правкой («скрыть» / «вернуть» / «+»), «Меню» и «+ Добавить»,
// табло Marantz, строка громкости, крестовина с OK. Стили — remote-screen.css (.rc-app), раскладку задаёт экран.
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, EyeOff, Menu, Plus, RotateCcw, Volume1, VolumeX, type LucideIcon } from 'lucide-react'
import { soundBoard } from '@/lib/universal-screen'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import { tileBackground } from '@/lib/button-looks'
import { useLongPress } from '@/lib/use-long-press'
import { buzz, useHoldButton } from '@/features/receiver/use-hold'
import { cls, volFrac, volText } from './kit-lib'
import type { Vol } from './use-remote-screen'
import './remote-screen.css'

/** Плитка: что показать и как нажимать. Icon — значок (нет — буква text, как у A B C D); repeat — автоповтор при удержании
 *  (стрелки, громкость): у такой кнопки долгого нажатия нет */
export type RcTileDef = { id: string; label: string; color: string; Icon: LucideIcon | null; text?: string; disabled?: boolean; repeat?: boolean; title?: string }

export function RcTile({ t, active, waiting, waitText, onPress, onLong, className }: {
  t: RcTileDef
  active?: boolean
  waiting?: boolean
  /** подпись на время ожидания (питание: «ЖДУ…») */
  waitText?: string
  onPress: () => void
  onLong?: () => void
  className?: string
}) {
  const lp = useLongPress(onPress, t.repeat ? undefined : onLong)
  const hold = useHoldButton(onPress)
  const Icon = t.Icon
  return (
    <button
      type='button'
      className={cls('u-tile', lp.pressed && 'pr', active && 'act', waiting && 'wait', t.disabled && 'dis', !Icon && t.text && 'letter', className)}
      data-tile={t.id}
      aria-label={t.label}
      aria-pressed={active || undefined}
      aria-busy={waiting || undefined}
      title={t.title ?? (t.repeat ? t.label : `${t.label} · долгое нажатие — изменить кнопку`)}
      style={{ background: tileBackground(t.color) }}
      {...(t.repeat && !t.disabled ? hold : lp.handlers)}
    >
      {Icon ? <Icon aria-hidden /> : t.text ? <b aria-hidden>{t.text}</b> : null}
      <span>{waiting && waitText ? waitText : t.label}</span>
    </button>
  )
}

/** Правка плиток («Изменить раскладку»): на плитке «скрыть», скрытые — полупрозрачные с «вернуть», в конце «+» */
export type RcTilesEdit = { hidden: RcTileDef[]; onHide: (t: RcTileDef) => void; onShow: (t: RcTileDef) => void; onAdd?: () => void }

export function RcEditTile({ t, hidden, onToggle }: { t: RcTileDef; hidden: boolean; onToggle: () => void }) {
  const Icon = t.Icon
  return (
    <div className={cls('u-tile edit', hidden && 'hid', !Icon && t.text && 'letter')} data-tile={t.id} style={{ background: tileBackground(t.color) }}>
      {Icon ? <Icon aria-hidden /> : t.text ? <b aria-hidden>{t.text}</b> : null}
      <span>{t.label}</span>
      <button
        type='button'
        className='u-tbadge'
        aria-label={hidden ? `Вернуть «${t.label}»` : `Скрыть «${t.label}»`}
        title={hidden ? 'Вернуть на экран' : 'Скрыть (останется в наборе пульта)'}
        onClick={onToggle}
      >
        {hidden ? <RotateCcw aria-hidden /> : <EyeOff aria-hidden />}
      </button>
    </div>
  )
}

export function AddTile({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button type='button' className={cls('u-tile add', className)} onClick={onClick} aria-label='Добавить кнопку из набора пульта' title='Добавить кнопку из набора пульта'>
      <Plus aria-hidden />
      <span>Добавить</span>
    </button>
  )
}

/** Телефон: «Меню» панели в свободной клетке сетки (плавающая кнопка меню на этих экранах скрыта) */
export function MenuTile({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button type='button' className={cls('u-tile menu', className)} onClick={onClick} aria-label='Открыть меню панели'>
      <Menu aria-hidden />
      <span>Меню</span>
    </button>
  )
}

/** Сетка плиток: обычный вид или правка; tail — «Меню» / «+ Добавить» в конце */
export function RcTiles({ tiles, isActive, isWaiting, waitText, onPress, onLong, tail, edit, className, tileClass }: {
  tiles: RcTileDef[]
  isActive?: (t: RcTileDef) => boolean
  isWaiting?: (t: RcTileDef) => boolean
  waitText?: (t: RcTileDef) => string | undefined
  onPress: (t: RcTileDef) => void
  onLong: (t: RcTileDef) => void
  tail?: React.ReactNode
  edit?: RcTilesEdit
  className?: string
  tileClass?: string
}) {
  if (edit)
    return (
      <div className={cls('u-tiles', className)}>
        {tiles.map((t) => (
          <RcEditTile key={t.id} t={t} hidden={false} onToggle={() => edit.onHide(t)} />
        ))}
        {edit.hidden.map((t) => (
          <RcEditTile key={t.id} t={t} hidden onToggle={() => edit.onShow(t)} />
        ))}
        {edit.onAdd && <AddTile onClick={edit.onAdd} />}
      </div>
    )
  return (
    <div className={cls('u-tiles', className)}>
      {tiles.map((t) => (
        <RcTile key={t.id} t={t} className={tileClass} active={isActive?.(t)} waiting={isWaiting?.(t)} waitText={waitText?.(t)} onPress={() => onPress(t)} onLong={() => onLong(t)} />
      ))}
      {tail}
    </div>
  )
}

// ---------- табло ----------
/** Текст режима меняется плавно: новый проявляется (ключ = текст, анимация u-fade) */
export function FadeText({ text, className }: { text: string; className: string }) {
  return (
    <span key={text} className={`${className} fade`} data-sound-mode>
      {text}
    </span>
  )
}

/** Табло Marantz: вход, режим, полоски — только пока идёт звук; вторая строка — extra (например, «TV ВКЛ») и дБ / MUTE */
export function SoundLcd({ rx, error, level, extra }: { rx: ReceiverFullState | undefined; error: boolean; level: string | null; extra?: React.ReactNode }) {
  const s = soundBoard(rx, error)
  const lv = level ?? s.level
  return (
    <div className='u-lcd' aria-label='Табло Marantz' role='status'>
      <div className='l1'>
        {s.src && <span className='src'>{s.src}</span>}
        <FadeText text={s.mode} className='mode' />
        <span className={cls('eq', !s.playing && 'stop')} aria-hidden data-eq={s.playing ? 'on' : 'off'}>
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      </div>
      {(lv || extra) && (
        <div className='l2'>
          {extra}
          {lv && <span data-level>{lv}</span>}
        </div>
      )}
    </div>
  )
}

// ---------- громкость Marantz ----------
export function DuckBtn({ v, className }: { v: Vol; className?: string }) {
  return (
    <button type='button' className={cls('u-rb', className)} aria-label='Приглушить (пока нажато, −12)' title='Приглушить: пока нажато, −12' disabled={v.disabled} {...v.duck}>
      <Volume1 aria-hidden />
    </button>
  )
}
export function MuteBtn({ v, className }: { v: Vol; className?: string }) {
  return (
    <button type='button' className={cls('u-rb mute', v.mute && 'act', className)} aria-label='Без звука' aria-pressed={v.mute} disabled={v.disabled} onClick={v.toggleMute}>
      <VolumeX aria-hidden />
    </button>
  )
}

/** Строка громкости: приглушить · полоса с числом · без звука */
export function VolRow({ v, className }: { v: Vol; className?: string }) {
  return (
    <div className={cls('u-vrow', className)}>
      <DuckBtn v={v} />
      <div
        className={cls('u-hvol', v.dragging && 'drag', v.disabled && 'dis')}
        role='slider'
        tabIndex={v.disabled ? -1 : 0}
        aria-label='Громкость Marantz'
        aria-valuemin={0}
        aria-valuemax={v.max}
        aria-valuenow={v.value ?? 0}
        aria-disabled={v.disabled}
        data-vol='row'
        {...v.dragHandlers('x')}
      >
        <div className='fill' style={{ width: `${volFrac(v) * 100}%` }} />
        <div className='lab'>
          <span>Marantz</span>
          <b data-vol-number>{volText(v)}</b>
          <span>громк.</span>
        </div>
      </div>
      <MuteBtn v={v} />
    </div>
  )
}

// ---------- крестовина ----------
export type DpadDir = 'up' | 'down' | 'left' | 'right'
const ARROW: Record<DpadDir, { Icon: LucideIcon; label: string }> = {
  up: { Icon: ChevronUp, label: 'Вверх' },
  down: { Icon: ChevronDown, label: 'Вниз' },
  left: { Icon: ChevronLeft, label: 'Влево' },
  right: { Icon: ChevronRight, label: 'Вправо' },
}
function Arrow({ dir, onPress, disabled }: { dir: DpadDir; onPress: () => void; disabled?: boolean }) {
  const hold = useHoldButton(onPress)
  const { Icon, label } = ARROW[dir]
  return (
    <button type='button' className={`arr ${dir}`} aria-label={label} data-dpad={dir} disabled={disabled} {...(disabled ? {} : hold)}>
      <Icon aria-hidden />
    </button>
  )
}
/** Круглая крестовина: стрелки — с автоповтором при удержании, OK по центру */
export function RcDpad({ onArrow, onOk, disabled }: { onArrow: (d: DpadDir) => void; onOk: () => void; disabled?: Partial<Record<DpadDir | 'ok', boolean>> }) {
  return (
    <div className='rc-dpad' role='group' aria-label='Крестовина'>
      {(['up', 'down', 'left', 'right'] as const).map((d) => (
        <Arrow key={d} dir={d} disabled={disabled?.[d]} onPress={() => onArrow(d)} />
      ))}
      <button
        type='button'
        className='ok'
        data-dpad='ok'
        disabled={disabled?.ok}
        onClick={() => {
          buzz()
          onOk()
        }}
      >
        OK
      </button>
    </div>
  )
}
