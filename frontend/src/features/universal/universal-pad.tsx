import { Ellipsis, Loader2, Pencil, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { uniRepeatable, uniStatus, uniSwitchState, type DeviceState, type UniButtonView } from '@/lib/universal-pad'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { StatusText } from '@/components/status-text'
import { SCENE_BG, SCENE_ICON } from '@/features/smarthome/scene-style'
import { buzz, useHoldButton } from '@/features/receiver/use-hold'

// Плитки универсального пульта (столбец Samsung или Marantz): вид как у «Быстрых сцен», нажатие — как у экранных пультов
// (вдавливание, вибрация, удержание с автоповтором у громкости и стрелок). Данные приходят готовыми, запросов здесь нет.
export function UniTile({ b, st, editing, busy = false, onPress, onEdit, onRemove }: {
  b: UniButtonView
  st: DeviceState
  editing: boolean
  /** переключение выключателя в полёте: плитка заблокирована, значок крутится */
  busy?: boolean
  onPress: (b: UniButtonView) => void
  onEdit: (b: UniButtonView) => void
  onRemove: (b: UniButtonView) => void
}) {
  const status = uniStatus(b, st)
  const Icon = SCENE_ICON[b.icon] ?? SCENE_ICON.sparkles
  const repeat = !editing && status.enabled && uniRepeatable(b)
  const hold = useHoldButton(() => onPress(b))
  // Выключатель: включён — плитка залита цветом, выключен/недоступен — приглушена (как у остальных неактивных)
  const sw = b.source === 'switch' ? uniSwitchState(b, st) : null
  const swOn = sw === 'on'
  const swOff = sw === 'off' || sw === 'unknown' || sw === 'unavailable'
  const pressable = status.enabled && !busy
  const title = editing
    ? `${b.label}: ${b.title}`
    : !status.enabled
      ? `${b.label} — ${status.reason}`
      : sw
        ? `${b.label} — ${b.title} · ${swOn ? 'включено' : 'выключено'}`
        : `${b.label} — ${b.title}`
  return (
    <div className='relative h-full'>
      <button
        type='button'
        data-tile={b.id}
        data-command={b.resolved ?? ''}
        data-state={editing ? 'edit' : status.enabled ? 'on' : 'off'}
        data-switch={sw ?? undefined}
        aria-label={b.label}
        aria-disabled={(!status.enabled || busy) && !editing}
        aria-pressed={sw && !editing ? swOn : undefined}
        title={title}
        style={{ touchAction: 'manipulation' }}
        className={cn(
          'flex h-full min-h-20 w-full flex-col justify-between gap-1.5 rounded-2xl p-2 text-left text-white shadow-sm transition-transform duration-100 select-none',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none',
          status.enabled || editing ? SCENE_BG[b.color] : 'bg-muted text-muted-foreground',
          // выключенный выключатель — приглушённая плитка (контраст текста сохраняется: тёмный на светлом)
          swOff && !editing && status.enabled && 'bg-muted text-foreground',
          pressable && !editing ? 'active:scale-95' : 'cursor-not-allowed',
          editing && 'outline-dashed outline-2 outline-offset-2 outline-info/70',
        )}
        {...(repeat ? hold : {})}
        onClick={
          repeat
            ? undefined
            : () => {
                if (editing) return onEdit(b)
                if (!pressable) return
                buzz()
                onPress(b)
              }
        }
      >
        <span className={cn('flex size-7 items-center justify-center rounded-full', (status.enabled || editing) && !swOff ? 'bg-white/20' : 'bg-foreground/10')}>
          {busy ? <Loader2 className='size-4 animate-spin' aria-hidden /> : <Icon className='size-4' aria-hidden />}
        </span>
        <span className='flex min-w-0 flex-col gap-0.5'>
          <span className='line-clamp-2 text-base leading-tight font-semibold break-words'>{b.label}</span>
        </span>
      </button>
      {/* Статус выключателя: тот же общий бейдж ON/OFF, что и у статуса связи капсулы громкости
          (StatusText) — единый вид по всей странице «Медиа», без своей плашки-фона */}
      {sw && !editing && <StatusText on={swOn} className='absolute end-1.5 top-1.5' />}
      {editing && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size='icon' variant='ghost' className='absolute end-1 top-1 size-7 text-white hover:bg-white/20 hover:text-white' aria-label={`Действия с кнопкой «${b.label}»`}>
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end'>
            <DropdownMenuItem onSelect={() => onEdit(b)}>
              <Pencil /> Подпись, цвет, значок…
            </DropdownMenuItem>
            <DropdownMenuItem variant='destructive' onSelect={() => onRemove(b)}>
              <Trash2 /> Удалить
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

export function UniversalPad({ buttons, st, editing, busy, onPress, onEdit, onRemove, wrap }: {
  buttons: UniButtonView[]
  st: DeviceState
  editing: boolean
  /** entity_id выключателей, у которых запрос в полёте */
  busy?: ReadonlySet<string>
  onPress: (b: UniButtonView) => void
  onEdit: (b: UniButtonView) => void
  onRemove: (b: UniButtonView) => void
  /** в режиме «Изменить» вкладка оборачивает плитку в перетаскиваемую обёртку */
  wrap?: (b: UniButtonView, node: React.ReactNode) => React.ReactNode
}) {
  if (buttons.length === 0) {
    return <p className='rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground'>Кнопок нет. Включите «Изменить» и добавьте нужные или сбросьте набор по умолчанию.</p>
  }
  // Число столбцов — по ширине самого блока, а не экрана: половина пульта уже, чем весь столбец
  return (
    <div className='@container'>
      <div className='grid grid-cols-2 gap-2 @[26rem]:grid-cols-3 @[42rem]:grid-cols-4'>
        {buttons.map((b) => {
          const node = <UniTile key={b.id} b={b} st={st} editing={editing} busy={Boolean(b.resolved && busy?.has(b.resolved))} onPress={onPress} onEdit={onEdit} onRemove={onRemove} />
          return wrap ? <div key={b.id}>{wrap(b, node)}</div> : node
        })}
      </div>
    </div>
  )
}
