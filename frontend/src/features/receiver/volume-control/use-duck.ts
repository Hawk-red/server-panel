import { useRef } from 'react'
import { buzz } from '@/features/receiver/use-hold'

/** «Заглушить», пока нажато: −12 по нажатию, по отпусканию — прежняя громкость. Общий для капсулы и экранов «Пульта»
 *  (UNIVERSAL, universal-screen.tsx) — обработчики вешаются на любую кнопку */
export function useDuck(value: number | null, disabled: boolean, onSend: (v: number, final: boolean) => void) {
  const duck = useRef<{ base: number; pid: number } | null>(null)
  const duckDown = (e: React.PointerEvent<HTMLElement>) => {
    if (disabled || value === null) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const base = value
    duck.current = { base, pid: e.pointerId }
    buzz()
    onSend(Math.max(0, base - 12), true)
  }
  const duckUp = (e: React.PointerEvent<HTMLElement>) => {
    const st = duck.current
    if (!st || st.pid !== e.pointerId) return
    duck.current = null
    onSend(st.base, true)
  }
  return { onPointerDown: duckDown, onPointerUp: duckUp, onPointerCancel: duckUp, onPointerLeave: duckUp, onContextMenu: (e: React.MouseEvent) => e.preventDefault() }
}
