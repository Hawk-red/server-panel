// Долгое нажатие на кнопку пультов на движке раскладки «Пульта» (MARANTZ, TV, UGOOS, VOLUME) — тот же редактор названия
// цвета, значка и места, что на UNIVERSAL и SAMSUNG (components/button-look-editor.tsx, /api/button-looks/<страница>; место —
// порядок в блоке раскладки pad.<страница>): «зажал → поменял» везде одинаково.
// Срабатывает на элементе с одной кнопкой без автоповтора при удержании (громкость, стрелки, «Заглушить» — data-hold):
// у них удержание уже занято. Своя подпись — поверх подписи из правки раскладки, свой цвет — заливкой кнопки (pad-looks.css).
import { useEffect, useRef } from 'react'
import { LONG_PRESS_MS } from '@/lib/use-long-press'
import { lookButton, usePadLooks } from './pad-looks-context'

const shownLabel = (b: HTMLElement) => (b.innerText || '').trim().replace(/\s+/g, ' ') || b.getAttribute('aria-label') || ''

/** defLabel — исходная подпись кнопки (из правки раскладки или название элемента) — для «Как было» */
export function LookPress({ id, defLabel, children, ...rest }: { id: string; defLabel: string; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const ctx = usePadLooks()
  const ref = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  useEffect(() => () => clearTimeout(timer.current), [])
  const stop = () => {
    clearTimeout(timer.current)
    start.current = null
  }
  const look = ctx?.looks?.[id]
  return (
    <div
      ref={ref}
      {...rest}
      data-look-color={look?.color ? '' : undefined}
      style={{ ...rest.style, ...(look?.color ? { ['--look-bg' as string]: look.color } : {}) }}
      onPointerDownCapture={(e) => {
        fired.current = false
        if (!ctx || e.button !== 0 || !ref.current) return
        const btn = lookButton(ref.current, e.target)
        if (!btn) return
        start.current = { x: e.clientX, y: e.clientY }
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          fired.current = true
          start.current = null
          navigator.vibrate?.(15)
          const saved = ctx.looks?.[id]
          const label = shownLabel(btn)
          ctx.open({ id, def: { label: defLabel }, current: { label, color: saved?.color, icon: saved?.icon }, saved: Boolean(saved), place: ctx.place(id) })
        }, LONG_PRESS_MS)
      }}
      onPointerMoveCapture={(e) => {
        const s = start.current
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) stop()
      }}
      onPointerUpCapture={stop}
      onPointerCancelCapture={stop}
      onPointerLeave={stop}
      onClickCapture={(e) => {
        // после долгого нажатия обычное нажатие не срабатывает
        if (!fired.current) return
        fired.current = false
        e.stopPropagation()
        e.preventDefault()
      }}
      onContextMenuCapture={(e) => ref.current && lookButton(ref.current, e.target) && ctx && e.preventDefault()}
    >
      {children}
    </div>
  )
}
