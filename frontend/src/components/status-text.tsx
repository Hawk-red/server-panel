import { cn } from '@/lib/utils'

/** Бейдж вкл/выкл или online/offline — общий для всей «Медиа» (плитки-выключатели UNIVERSAL, статус
 *  связи у капсулы громкости): жирный текст заглавными, без своей плашки-фона — только цвет (зелёный
 *  для положительного состояния, красный для отрицательного). drop-shadow — не фон, а лёгкая тень на
 *  случай разноцветной подложки под текстом (например плитка-выключатель), чтобы не терять контраст. */
export function StatusText({ on, onLabel = 'ON', offLabel = 'OFF', className, style }: { on: boolean; onLabel?: string; offLabel?: string; className?: string; style?: React.CSSProperties }) {
  return (
    <span className={cn('text-sm font-extrabold tracking-wide uppercase drop-shadow-sm', on ? 'text-emerald-500' : 'text-red-500', className)} style={style}>
      {on ? onLabel : offLabel}
    </span>
  )
}
