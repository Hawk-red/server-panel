// Шапки нет, а на телефоне меню — шторка: её открывает маленькая полупрозрачная круглая кнопка в левом верхнем углу
// поверх содержимого и свайп от левого края экрана. То же — на iPad/десктопе, если в «Оформлении» меню прячется
// целиком (offcanvas): иначе развернуть его было бы нечем, кроме Cmd/Ctrl+B.
import { useEffect, useLayoutEffect } from 'react'
import { Menu } from 'lucide-react'
import { useLayout } from '@/context/layout-provider'
import { useSidebar } from '@/components/ui/sidebar'

const EDGE = 24 // px от левого края, откуда начинается свайп
const SWIPE = 60 // px вправо — открыть

export function MobileMenuButton() {
  const { isMobile, openMobile, setOpenMobile, state, toggleSidebar } = useSidebar()
  const { collapsible } = useLayout()
  const hidden = isMobile ? openMobile : !(collapsible === 'offcanvas' && state === 'collapsed')

  // свайп от левого края (только телефон)
  useEffect(() => {
    if (!isMobile) return
    let from: { x: number; y: number } | null = null
    const start = (e: TouchEvent) => {
      const t = e.touches[0]
      from = e.touches.length === 1 && t.clientX <= EDGE ? { x: t.clientX, y: t.clientY } : null
    }
    const move = (e: TouchEvent) => {
      if (!from) return
      const t = e.touches[0]
      const dx = t.clientX - from.x
      if (Math.abs(t.clientY - from.y) > Math.abs(dx)) from = null
      else if (dx > SWIPE) {
        from = null
        setOpenMobile(true)
      }
    }
    const end = () => (from = null)
    window.addEventListener('touchstart', start, { passive: true })
    window.addEventListener('touchmove', move, { passive: true })
    window.addEventListener('touchend', end, { passive: true })
    return () => {
      window.removeEventListener('touchstart', start)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', end)
    }
  }, [isMobile, setOpenMobile])

  // пока кнопка есть, содержимое начинается ниже неё (styles/index.css: html[data-menu-button]) — не закрывает заголовки
  const shown = !(isMobile ? false : hidden)
  // отступ меняет место под вкладками «Пульта», а они пересчитывают высоту по resize (useFitHeight) — сообщаем
  useLayoutEffect(() => {
    if (!shown) return
    const relayout = () => window.dispatchEvent(new Event('resize'))
    document.documentElement.dataset.menuButton = ''
    relayout()
    return () => {
      delete document.documentElement.dataset.menuButton
      relayout()
    }
  }, [shown])

  if (hidden) return null
  return (
    <button
      type='button'
      aria-label='Открыть меню'
      data-mobile-menu
      onClick={toggleSidebar}
      className='fixed top-[calc(env(safe-area-inset-top)+0.375rem)] left-1.5 z-40 grid size-9 place-items-center rounded-full border border-border/60 bg-background/55 text-foreground/80 shadow-sm backdrop-blur-md outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95'
    >
      <Menu className='size-[18px]' aria-hidden />
    </button>
  )
}
