// Долгое нажатие (550 мс, как в макете владельца) — общий жест «изменить название и цвет кнопки» на экранах «Пульта».
// Короткое нажатие — обычный onPress; после долгого обычное нажатие не срабатывает. Палец сдвинулся больше чем на
// 10 px — жест отменяется (прокрутка, протяжка). Системное контекстное меню (долгое касание на телефоне) подавляется.
import { useEffect, useRef, useState } from 'react'

export const LONG_PRESS_MS = 550

export function useLongPress(onPress: () => void, onLong: (() => void) | undefined, ms = LONG_PRESS_MS) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  const fired = useRef(false)
  const [pressed, setPressed] = useState(false)
  useEffect(() => () => clearTimeout(timer.current), [])
  const stop = () => {
    clearTimeout(timer.current)
    start.current = null
    setPressed(false)
  }
  return {
    pressed,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0) return
        fired.current = false
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
        setPressed(true)
        if (!onLong) return
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          fired.current = true
          setPressed(false)
          navigator.vibrate?.(15)
          onLong()
        }, ms)
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current
        if (s && s.id === e.pointerId && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) stop()
      },
      onPointerUp: () => {
        const was = start.current !== null
        stop()
        if (was && !fired.current) onPress()
      },
      onPointerCancel: stop,
      onPointerLeave: stop,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      // клавиатура: Enter/пробел — обычное нажатие (onPointerUp не приходит)
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onPress()
        }
      },
    },
  }
}
