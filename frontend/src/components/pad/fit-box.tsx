// Содержимое, которое масштабируется целиком под размер блока с сохранением пропорций (капсула громкости и другие
// виджеты): дочерний узел рисуется в «расчётной» ширине design px, его естественная высота меряется, а затем всё
// уменьшается/увеличивается одним transform: scale так, чтобы влезть в блок и по ширине, и по высоте. Блок уже —
// содержимое меньше; выше — тоже, если ему есть куда расти. Шрифты, отступы и проценты внутри не пересчитываются.
import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export function FitBox({ design, children, className, max = 2 }: { design: number; children: React.ReactNode; className?: string; max?: number }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ k: number; h: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const o = outer.current
    const i = inner.current
    if (!o || !i) return
    const measure = () => {
      const W = o.clientWidth
      const H = o.clientHeight
      const h = i.offsetHeight
      if (!W || !H || !h) return
      const k = Math.min(max, W / design, H / h)
      const top = Math.max(0, Math.round((H - h * k) / 2))
      setFit((p) => (p && Math.abs(p.k - k) < 0.002 && p.h === h && p.top === top ? p : { k, h, top }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(o)
    ro.observe(i)
    return () => ro.disconnect()
  }, [design, max])
  return (
    <div ref={outer} className={cn('relative h-full w-full overflow-hidden', className)} data-fit-scale={fit ? fit.k.toFixed(3) : undefined}>
      <div
        ref={inner}
        className='absolute left-1/2 origin-top'
        style={{ top: fit?.top ?? 0, width: design, transform: `translateX(-50%) scale(${fit?.k ?? 1})`, visibility: fit ? 'visible' : 'hidden' }}
      >
        {children}
      </div>
    </div>
  )
}
