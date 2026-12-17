import { useEffect, useLayoutEffect, useRef } from 'react'
import { useSidebar } from '@/components/ui/sidebar'

// Экраны Deye и TOWER (2026-12-17): на планшете/широком экране раскрытое боковое меню отнимает ~300 px, и экран
// не помещается в свою раскладку (Deye — «4 в ряд» от 820 px контента). При открытии вкладки меню сворачивается
// само — один раз. Телефон (меню-шторка, isMobile) не трогаем. Если пользователь сам открыл меню кнопкой ≡ —
// это запоминается на сессию (sessionStorage), и меню больше не сворачивается, пока он сам его не закроет.

export const MANUAL_OPEN_KEY = 'sidebar-manual-open'
const flag = {
  get: () => {
    try {
      return sessionStorage.getItem(MANUAL_OPEN_KEY) === '1'
    } catch {
      return false
    }
  },
  set: (v: boolean) => {
    try {
      if (v) sessionStorage.setItem(MANUAL_OPEN_KEY, '1')
      else sessionStorage.removeItem(MANUAL_OPEN_KEY)
    } catch {
      /* без sessionStorage — просто не помним */
    }
  },
}

/** Решение «сворачивать ли»: не телефон, меню раскрыто, пользователь его сам не открывал, экрану мало места */
export const shouldAutoCollapse = (o: { isMobile: boolean; open: boolean; manual: boolean; width: number; minWidth: number }) =>
  !o.isMobile && o.open && !o.manual && o.width > 0 && o.width < o.minWidth

/** ref — корень экрана; minWidth — сколько ему нужно (ширина элемента, px) */
export function useAutoCollapseSidebar(ref: React.RefObject<HTMLElement | null>, minWidth: number) {
  const { open, setOpen, isMobile } = useSidebar()
  const done = useRef(false)
  const ours = useRef(false)
  const prev = useRef(open)

  useLayoutEffect(() => {
    if (done.current) return
    done.current = true
    const width = ref.current?.clientWidth ?? 0
    if (shouldAutoCollapse({ isMobile, open, manual: flag.get(), width, minWidth })) {
      ours.current = true
      setOpen(false)
    }
  }, [ref, minWidth, isMobile, open, setOpen])

  // ручные переключения, пока вкладка открыта: открыл — запомнить; закрыл — забыть
  useEffect(() => {
    if (prev.current === open || isMobile) {
      prev.current = open
      return
    }
    prev.current = open
    if (!open && ours.current) {
      ours.current = false
      return
    }
    flag.set(open)
  }, [open, isMobile])
}
