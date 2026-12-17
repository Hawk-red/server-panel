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

// ---------- Квадрат: значок и подпись растут вместе с плиткой ----------
let measureCtx: CanvasRenderingContext2D | null | undefined
/** Ширина текста в px при шрифте страницы (жирный 600) — по canvas; без canvas (тесты) — грубая оценка */
function textWidth(text: string, px: number): number {
  if (measureCtx === undefined) measureCtx = typeof document !== 'undefined' ? (document.createElement('canvas').getContext?.('2d') ?? null) : null
  if (!measureCtx) return text.length * px * 0.62
  measureCtx.font = `600 ${px}px ${getComputedStyle(document.body).fontFamily}`
  return measureCtx.measureText(text).width
}
/** Размер шрифта подписи квадрата side px: по возможности в одну строку (не мельче 72% от крупного и 11 px), иначе
 *  перенос по словам — размер такой, чтобы самое длинное слово влезло целиком, до lines строк */
function squareLabel(label: string, side: number): { px: number; lines: number; oneLine: boolean } {
  const max = Math.min(24, Math.max(11, side * 0.15))
  const room = side * 0.84
  const whole = (max * room) / Math.max(1, textWidth(label, max))
  if (whole >= Math.max(11, max * 0.72)) return { px: Math.min(max, Math.floor(whole * 10) / 10), lines: 1, oneLine: true }
  const words = label.split(/\s+/).filter(Boolean)
  const longest = Math.max(...words.map((w) => textWidth(w, max)))
  const px = Math.max(10, Math.min(max * 0.92, (max * room) / Math.max(1, longest)))
  return { px: Math.floor(px * 10) / 10, lines: words.length > 2 ? 3 : 2, oneLine: false }
}

export function PadTile({ label, icon: Icon, color, span, on, active, busy, disabled, repeat, title, note, onPress, dataId, emoji, outline, large, cell }: PadTileProps) {
  const hold = useHoldButton(onPress)
  const sq = span.w === 1 && span.h === 1 && (cell ?? 0) >= 64
  const tiny = span.w === 1 && span.h === 1 && !sq
  const big = span.h >= 2
  const off = on === false
  const side = sq ? (cell ?? 64) : 0
  const lab = sq ? squareLabel(label, side) : null
  const ring = sq ? Math.round(Math.min(64, Math.max(28, side * (lab && lab.lines > 2 ? 0.26 : 0.32)))) : 0
  return (
    <div className='relative h-full min-w-0'>
      <button
        type='button'
        data-pad-tile={dataId}
        data-hold={repeat || undefined}
        aria-label={label}
        aria-pressed={on === undefined ? (active ? true : undefined) : on}
        aria-disabled={disabled || busy || undefined}
        title={title ?? label}
        className={cn(
          'flex h-full w-full min-w-0 overflow-hidden rounded-2xl text-white shadow-sm transition-transform duration-100 select-none',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none',
          disabled ? 'bg-muted text-muted-foreground' : off ? 'bg-muted text-foreground' : outline && !active ? cn('border-2 bg-transparent shadow-none', OUTLINE[color]) : SCENE_BG[color],
          active && !outline && 'ring-3 ring-white/90 ring-inset',
          outline && active && 'border-2 border-transparent',
          !disabled && !busy ? 'active:scale-[0.94]' : 'cursor-not-allowed',
          big ? 'flex-col justify-between p-3 text-left' : sq ? 'flex-col items-center justify-center text-center' : tiny ? 'flex-col items-center justify-center gap-0.5 p-1 text-center' : 'items-center gap-2 px-3 text-left',
        )}
        style={sq ? { touchAction: 'manipulation', padding: Math.round(side * 0.08), gap: Math.round(side * (lab && lab.lines > 2 ? 0.04 : 0.06)) } : { touchAction: 'manipulation' }}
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
        {emoji && !busy && <span className={cn('shrink-0', big ? 'text-2xl' : 'text-lg')} style={sq ? { fontSize: Math.round(ring * 0.6) } : undefined} aria-hidden>{emoji}</span>}
        {(Icon || busy) && (
          <span
            className={cn('flex shrink-0 items-center justify-center rounded-full', sq ? 'bg-white/20' : big ? 'size-9 bg-white/20' : tiny ? 'size-6' : 'size-7 bg-white/15', (off || (outline && !active)) && 'bg-foreground/10')}
            style={sq ? { width: ring, height: ring } : undefined}
          >
            {busy ? (
              <Loader2 className={cn('animate-spin', sq ? undefined : big ? 'size-5' : 'size-4')} style={sq ? { width: ring * 0.56, height: ring * 0.56 } : undefined} aria-hidden />
            ) : Icon ? (
              <Icon className={sq ? undefined : big ? 'size-5' : 'size-4'} style={sq ? { width: ring * 0.56, height: ring * 0.56 } : undefined} aria-hidden />
            ) : null}
          </span>
        )}
        <span className={cn('flex min-w-0 flex-col', sq && 'max-w-full items-center')}>
          <span
            className={cn('leading-tight font-semibold', sq ? (lab?.oneLine ? 'whitespace-nowrap' : cn('[overflow-wrap:normal]', lab?.lines === 3 ? 'line-clamp-3' : 'line-clamp-2')) : 'break-words', sq ? '' : large ? (big ? 'line-clamp-3 text-base [overflow-wrap:normal] sm:text-lg' : 'line-clamp-2 text-base') : big ? 'line-clamp-2 text-lg' : tiny ? 'line-clamp-2 text-[11px]' : 'line-clamp-2 text-sm')}
            style={sq && lab ? { fontSize: lab.px } : undefined}
          >
            {label}
          </span>
          {note && <span className={cn('truncate opacity-80', tiny ? 'text-[9px]' : 'text-[11px]')} style={sq ? { fontSize: Math.max(10, Math.round(side * 0.1)) } : undefined}>{note}</span>}
        </span>
      </button>
      {on !== undefined && !tiny && (
        <StatusText on={on} className={cn('pointer-events-none absolute', sq ? 'end-1.5 top-1' : 'end-2 top-1.5 text-xs')} style={sq ? { fontSize: Math.max(10, Math.round(side * 0.1)) } : undefined} />
      )}
    </div>
  )
}
