// Сетка квадратных кнопок экранов-пультов SAMSUNG и UGOOS (общая раскладка samsung-screen.css, классы .tvs-*).
import { useLayoutEffect } from 'react'
import { fitSquares } from '@/lib/samsung-screen'

/** Наименьшая высота крестовины с плеером и A B C D на телефоне и средней ширине: остальное по высоте — сетке кнопок */
const NAV_MIN = { phone: 200, mid: 300 }

/**
 * Сетка кнопок по месту (всё в один экран): сторона квадратной плитки — наибольшая, при которой все n плиток влезают.
 * iPad горизонтально — в свою клетку слева (колонок 3–8, основная 6: 30 кнопок — 6×5, меньше кнопок — плитки крупнее);
 * телефон и средняя ширина — по ширине 5/6 в ряд, но по высоте не больше, чем оставляет крестовине NAV_MIN.
 * В правке не подгоняется (там прокрутка). Пишет --kc (колонок) и --ks (сторона) в .tvs-keys
 */
/** Колонки по умолчанию (SAMSUNG); первая — основная. UGOOS: 4–7 в ряд (макет) */
export type FitCols = { wide: number[]; mid: number[]; phone: number[] }
const SAMSUNG_COLS: FitCols = { wide: [6, 5, 7, 4], mid: [6, 7, 8], phone: [5, 6, 7] }
/** iPad горизонтально: ряды растягиваются по высоте колонки (без пустых полос), плитка — не выше 1,45 ширины */
const MAX_TALL = 1.45

export function useTileFit(ref: React.RefObject<HTMLDivElement | null>, n: number, off: boolean, cols: FitCols = SAMSUNG_COLS) {
  useLayoutEffect(() => {
    const app = ref.current
    const keys = app?.querySelector<HTMLElement>('.tvs-keys')
    if (!app || !keys) return
    const run = () => {
      const clear = () => (keys.classList.remove('fit'), ['--kc', '--ks', '--kh'].forEach((v) => keys.style.removeProperty(v)))
      if (off) return clear()
      const w = app.clientWidth
      const wide = w >= 1000
      const mid = w >= 560
      const cs = getComputedStyle(keys)
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) * 2
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) * 2
      const gap = mid ? 7 : 5
      let box: { w: number; h: number }
      if (wide) box = { w: keys.offsetWidth - padX, h: keys.offsetHeight - padY }
      else {
        const lay = app.querySelector<HTMLElement>('.tvs-lay')!
        const g = parseFloat(getComputedStyle(lay).rowGap) || 8
        // колонка экрана: табло, кнопки, крестовина, подсказка, громкость строкой (на iPad громкость — колонной справа)
        const shown = ['.tvs-snd', '.tvs-keys', '.tvs-nav', '.tvs-hint', '.tvs-vol'].map((sel) => app.querySelector<HTMLElement>(sel)).filter((el): el is HTMLElement => !!el && el.offsetHeight > 0)
        const other = shown.filter((el) => !el.matches('.tvs-keys, .tvs-nav')).reduce((sum, el) => sum + el.offsetHeight, 0)
        box = { w: keys.offsetWidth - padX, h: lay.clientHeight - other - g * (shown.length - 1) - (mid ? NAV_MIN.mid : NAV_MIN.phone) - padY }
      }
      const fit = fitSquares(box.w, box.h, n, gap, wide ? cols.wide : mid ? cols.mid : cols.phone, wide ? 170 : 150)
      if (!fit) return clear()
      keys.classList.add('fit')
      keys.style.setProperty('--kc', String(fit.cols))
      keys.style.setProperty('--ks', `${fit.side}px`)
      const rows = Math.ceil(n / fit.cols)
      const rowH = wide ? Math.min(Math.floor((box.h - gap * (rows - 1)) / rows), Math.round(fit.side * MAX_TALL)) : fit.side
      keys.style.setProperty('--kh', `${Math.max(fit.side, rowH)}px`)
    }
    run()
    const ro = new ResizeObserver(run)
    ro.observe(app)
    return () => ro.disconnect()
  }, [ref, n, off, cols])
}

