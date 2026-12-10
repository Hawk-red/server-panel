import { useLayoutEffect, useState } from 'react'

// Общий хук «экран без прокрутки»: вкладка «Volume» (features/receiver/volume-tab.tsx) и простые пульты
// Samsung/Marantz/UGOOS (features/simple-remote). Вынесен из volume-tab.tsx, когда пользователей стало больше одного.

// Минимальный нижний зазор под пультом (px), чтобы край карточки не прилипал к низу окна. Фактический —
// не меньше нижнего padding у <main> страницы: он разный (на телефоне 15 px, замер Playwright), и если
// вычесть меньше, страница получает прокрутку на разницу (так и было: +3 px на 390×844)
const BOTTOM_GAP = 12

/** Высота «экрана» вкладки = видимая высота окна минус то, что над вкладкой (шапка с кнопками вкладок).
 *  Меряется, а не задаётся формулой: раньше было calc(100vh - var(--header-h,4rem)), но --header-h нигде
 *  не задан, а высота шапки разная на телефоне/планшете/десктопе. visualViewport — реально видимая
 *  область (на мобильных браузерах без адресной строки/тулбара, как dvh). Пересчёт — на resize окна и
 *  visualViewport (поворот, появление тулбара) */
export function useFitHeight(ref: React.RefObject<HTMLDivElement | null>) {
  const [h, setH] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const vh = window.visualViewport?.height ?? window.innerHeight
      const top = el.getBoundingClientRect().top + window.scrollY
      const main = el.closest('main')
      const gap = Math.max(BOTTOM_GAP, main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0)
      setH(Math.max(240, Math.floor(vh - top - gap)))
    }
    update()
    window.addEventListener('resize', update)
    window.visualViewport?.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener('resize', update)
    }
  }, [ref])
  return h
}
