// Плитка-кнопка вкладок «Пульта»: цвет — палитра «Быстрых сцен» (SCENE_BG), вид подстраивается под размер в ячейках:
// 1×1 — значок и короткая подпись, широкая в один ряд — значок слева и подпись в строку, от двух рядов — крупно.
// Нажатие как у экранных пультов: вдавливание, вибрация; с hold — удержание с автоповтором (громкость, стрелки).
import { Loader2, type LucideIcon } from 'lucide-react'
import type { SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import { StatusText } from '@/components/status-text'
import { SCENE_BG } from '@/features/smarthome/scene-style'
import { buzz, useHoldButton } from '@/features/receiver/use-hold'

export type PadTileProps = {
  label: string
  icon?: LucideIcon
  color: SceneColor
  /** размер в ячейках блока (после ограничения числом колонок) */
  span: { w: number; h: number }
  /** выключатель: true/false — состояние (бейдж ON/OFF, выключенная плитка приглушена); undefined — обычная кнопка */
  on?: boolean
  /** «сейчас выбрано» (вход, режим звука): обводка и галочка-бейдж */
  active?: boolean
  busy?: boolean
  disabled?: boolean
  repeat?: boolean
  title?: string
  /** мелкая строка под подписью (превью «★», текущее значение) */
  note?: React.ReactNode
  onPress: () => void
  dataId?: string
  /** значок-эмодзи вместо Lucide (входы ресивера) */
  emoji?: string
  /** «контур»: неактивная — цветной контур и текст, активная — заливка (входы и режимы MARANTZ) */
  outline?: boolean
  /** крупнее подпись (режимы звука) */
  large?: boolean
  /** сторона ячейки в px: квадрат 1×1 от 64 px рисуется крупно (значок в круге, подпись по центру) */
  cell?: number
}

// Контурный вид: цвет текста и рамки по палитре сцен (классы целиком — для Tailwind)
const OUTLINE: Record<SceneColor, string> = {
  green: 'border-green-600/50 text-green-700 dark:border-green-400/40 dark:text-green-300',
  red: 'border-red-600/50 text-red-700 dark:border-red-400/40 dark:text-red-300',
  magenta: 'border-fuchsia-600/50 text-fuchsia-700 dark:border-fuchsia-400/40 dark:text-fuchsia-300',
  blue: 'border-blue-600/50 text-blue-700 dark:border-blue-400/40 dark:text-blue-300',
  brown: 'border-amber-700/50 text-amber-800 dark:border-amber-400/40 dark:text-amber-300',
  emerald: 'border-emerald-600/50 text-emerald-700 dark:border-emerald-400/40 dark:text-emerald-300',
  violet: 'border-violet-600/50 text-violet-700 dark:border-violet-400/40 dark:text-violet-300',
  orange: 'border-orange-600/50 text-orange-700 dark:border-orange-400/40 dark:text-orange-300',
  slate: 'border-border text-foreground',
  cyan: 'border-cyan-600/50 text-cyan-700 dark:border-cyan-400/40 dark:text-cyan-300',
}

export function PadTile({ label, icon: Icon, color, span, on, active, busy, disabled, repeat, title, note, onPress, dataId, emoji, outline, large, cell }: PadTileProps) {
  const hold = useHoldButton(onPress)
  const sq = span.w === 1 && span.h === 1 && (cell ?? 0) >= 64
  // длинная подпись в квадрате («Dark Screen Light») — мельче и в три строки, значок меньше, чтобы влезла целиком
  const longSq = sq && label.length > 11
  const tiny = span.w === 1 && span.h === 1 && !sq
  const big = span.h >= 2
  const off = on === false
  return (
    <div className='relative h-full min-w-0'>
      <button
        type='button'
        data-pad-tile={dataId}
        aria-label={label}
        aria-pressed={on === undefined ? (active ? true : undefined) : on}
        aria-disabled={disabled || busy || undefined}
        title={title ?? label}
        style={{ touchAction: 'manipulation' }}
        className={cn(
          'flex h-full w-full min-w-0 overflow-hidden rounded-2xl text-white shadow-sm transition-transform duration-100 select-none',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none',
          disabled ? 'bg-muted text-muted-foreground' : off ? 'bg-muted text-foreground' : outline && !active ? cn('border-2 bg-transparent shadow-none', OUTLINE[color]) : SCENE_BG[color],
          active && !outline && 'ring-3 ring-white/90 ring-inset',
          outline && active && 'border-2 border-transparent',
          !disabled && !busy ? 'active:scale-[0.94]' : 'cursor-not-allowed',
          big ? 'flex-col justify-between p-3 text-left' : sq ? cn('flex-col items-center justify-center p-2 text-center', longSq ? 'gap-1' : 'gap-1.5') : tiny ? 'flex-col items-center justify-center gap-0.5 p-1 text-center' : 'items-center gap-2 px-3 text-left',
        )}
        {...(repeat && !disabled ? hold : {})}
        onClick={
          repeat
            ? undefined
            : () => {
                if (disabled || busy) return
                buzz()
                onPress()
              }
        }
      >
        {emoji && !busy && <span className={cn('shrink-0', big ? 'text-2xl' : 'text-lg')} aria-hidden>{emoji}</span>}
        {(Icon || busy) && (
          <span className={cn('flex shrink-0 items-center justify-center rounded-full', big || (sq && !longSq) ? 'size-9 bg-white/20' : longSq ? 'size-7 bg-white/20' : tiny ? 'size-6' : 'size-7 bg-white/15', (off || (outline && !active)) && 'bg-foreground/10')}>
            {busy ? <Loader2 className={cn('animate-spin', big || sq ? 'size-5' : 'size-4')} aria-hidden /> : Icon ? <Icon className={big || sq ? 'size-5' : 'size-4'} aria-hidden /> : null}
          </span>
        )}
        <span className={cn('flex min-w-0 flex-col', sq && 'max-w-full items-center')}>
          <span className={cn('leading-tight font-semibold break-words', sq ? (longSq ? 'line-clamp-3 text-[13px] [overflow-wrap:normal]' : cn('line-clamp-2 [overflow-wrap:anywhere]', (cell ?? 0) >= 96 ? 'text-[15px]' : 'text-[13px]')) : large ? (big ? 'line-clamp-3 text-base [overflow-wrap:normal] sm:text-lg' : 'line-clamp-2 text-base') : big ? 'line-clamp-2 text-lg' : tiny ? 'line-clamp-2 text-[11px]' : 'line-clamp-2 text-sm')}>{label}</span>
          {note && <span className={cn('truncate opacity-80', tiny ? 'text-[9px]' : 'text-[11px]')}>{note}</span>}
        </span>
      </button>
      {on !== undefined && !tiny && <StatusText on={on} className={cn('pointer-events-none absolute', sq ? 'end-1.5 top-1 text-[10px]' : 'end-2 top-1.5 text-xs')} />}
    </div>
  )
}
