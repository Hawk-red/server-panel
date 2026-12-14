// Лента LED (uac_ble_light) на раскладке UNIVERSAL — с 2026-12-14 один блок-виджет «LED» (led-block.tsx) с тремя видами
// вместо двух блоков «LED лента» (плитки) и «LED цвет» (палитра, бегунки): все функции в одном месте. Блок двигается и
// тянется за уголок в режиме правки, как капсула громкости; вид (Пульт / Кольцо / Сцены) — значками в его заголовке.
// Сохранённая раньше раскладка pad.universal с прежними элементами led.* не ломается: неизвестные элементы и блок
// «ledc» отбрасываются движком, блок «led» получает новый виджет (новую раскладку видно после «Сбросить страницу»).
import type { PadItemDef } from '@/lib/pad'
import type { PadItemCtx } from '@/components/pad/pad-page'
import { LedBlock } from './led-block'
import type { UniPadExt } from './universal-layout'

// Широкий экран: под TV/MARANTZ и полосой выключателей, на ширину двух левых колонок; средняя — во всю ширину
export const LED_PAD: UniPadExt = {
  blocks: [{ id: 'led', title: 'LED', cols: 1, cell: 48, widget: true, wide: { x: 0, y: 10, w: 8, h: 11 }, mid: { w: 4, h: 26 } }],
  items: [{ id: 'led.block', title: 'LED', home: 'led', size: { w: 1, h: 1 }, widget: true, canLabel: false, canColor: false }],
}

/** Хук вкладки: render — для своих элементов (undefined — не мой элемент); bare — блок без строки заголовка движка
 *  (у блока LED свой заголовок с переключателем вида) */
export function useLedPad() {
  const render = (item: PadItemDef, ctx: PadItemCtx): React.ReactNode | undefined => {
    if (item.id !== 'led.block') return undefined
    return <LedBlock fill={!ctx.narrow} />
  }
  return { ext: LED_PAD, render, bare: ['led'] }
}
