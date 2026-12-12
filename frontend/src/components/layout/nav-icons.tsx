// Свои значки бокового меню — в том же контурном стиле, что lucide (viewBox 24, обводка currentColor, скругления),
// для того, чего в lucide нет: ТВ-приставка (UGOOS), ручка громкости (VOLUME), qBittorrent («qb» в круге), Docker
// (кит с контейнерами), Deye (солнце над батареей). Без тяжёлых наборов логотипов: несколько линий SVG.
import { forwardRef } from 'react'
import type { LucideProps } from 'lucide-react'

type Props = LucideProps
const make = (name: string, body: React.ReactNode) => {
  const Icon = forwardRef<SVGSVGElement, Props>(({ size = 24, strokeWidth = 2, className, color = 'currentColor', ...rest }, ref) => (
    <svg
      ref={ref}
      xmlns='http://www.w3.org/2000/svg'
      width={size}
      height={size}
      viewBox='0 0 24 24'
      fill='none'
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap='round'
      strokeLinejoin='round'
      className={className}
      aria-hidden
      {...rest}
    >
      {body}
    </svg>
  ))
  Icon.displayName = name
  return Icon
}

/** ТВ-приставка: плоский корпус на ножках, «play» и индикатор */
export const SetTopBoxIcon = make(
  'SetTopBoxIcon',
  <>
    <rect x='2' y='8' width='20' height='9' rx='2' />
    <path d='M6 17v2M18 17v2' />
    <path d='m6.5 10.5 3 2-3 2z' />
    <path d='M13 12.5h3' />
    <circle cx='18.5' cy='12.5' r='0.6' fill='currentColor' />
  </>,
)

/** Ручка громкости: круг с указателем и деления шкалы */
export const VolumeKnobIcon = make(
  'VolumeKnobIcon',
  <>
    <circle cx='12' cy='12.5' r='6' />
    <path d='M12 12.5 15.2 9.3' />
    <path d='M4.6 17.4 3.2 18.2M4.6 7.6 3.2 6.8M12 4V2.5M19.4 7.6l1.4-.8M19.4 17.4l1.4.8' />
  </>,
)

/** qBittorrent: «qb» в круге, как на логотипе */
export const QbittorrentIcon = make(
  'QbittorrentIcon',
  <>
    <circle cx='12' cy='12' r='10' />
    <circle cx='8.6' cy='13' r='2.4' />
    <path d='M11 10.6V18' />
    <path d='M13 6.8V15.4' />
    <circle cx='15.4' cy='13' r='2.4' />
  </>,
)

/** Docker: кит с контейнерами на спине */
export const DockerIcon = make(
  'DockerIcon',
  <>
    <path d='M2.5 12.5h16.8c.9 0 1.7-.4 2.2-1.1.5.1 1 0 1.3-.3-.3-.6-.9-.9-1.6-.9-.2-.9-.7-1.5-1.3-1.8l-.4.4c-.5.5-.6 1.4-.4 2.1' />
    <path d='M2.5 12.5c.4 3.9 3.6 6.5 8.2 6.5 4.2 0 7.4-2 8.6-6.5' />
    <path d='M5 12.5V10h2.6v2.5M7.6 12.5V10h2.6v2.5M10.2 12.5V10h2.6v2.5M7.6 10V7.5h2.6V10M10.2 10V7.5h2.6V10M10.2 7.5V5h2.6v2.5M12.8 12.5V10h2.6v2.5' />
  </>,
)

/** Deye: солнце над батареей с молнией (инвертор с аккумулятором) */
export const DeyeIcon = make(
  'DeyeIcon',
  <>
    <circle cx='6.5' cy='6.5' r='2.5' />
    <path d='M6.5 1.5v1M6.5 10.5v1M1.5 6.5h1M10.5 6.5h1M3 3l.7.7M10 3l-.7.7M3 10l.7-.7' />
    <rect x='9' y='11' width='11.5' height='8' rx='1.5' />
    <path d='M22.5 13.8v2.4' />
    <path d='m15.4 12.6-2 3h3l-2 3' />
  </>,
)
