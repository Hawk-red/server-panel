// Лента LED (uac_ble_light) на раскладке UNIVERSAL. Вторая правка 2026-12-14: кнопки LED — элементы движка (как плитки
// TV/MARANTZ): в режиме «Изменить раскладку» их держат и перетаскивают внутри блока и в другие блоки, прячут в «Скрытые»,
// меняют размер, подпись и цвет. Блок квадратный — движок сам подбирает число колонок на всю ширину (без пустой полосы);
// фейдер яркости — столбец во всю высоту блока (размер «во всю высоту», h = 0) у правого края.
// Вид блока (led.skin: «Пульт» / «Кольцо» / «Сцены») меняет состав элементов: в «Кольце» круг оттенков (элемент 3×3)
// заменяет цветные образцы (остаются белый и «Свой»), в «Сценах» образцы — с названиями. Порядок цветов — как у владельца
// (layout.led-color-order). Сохранённая раньше раскладка с виджетом led.block переводится сервером (routes/layout.ts).
import type { PadBlockDef, PadItemDef, ResolvedBlock } from '@/lib/pad'
import type { LedSkin } from '@/lib/led-skin'
import type { PadItemCtx } from '@/components/pad/pad-page'
import { LED_COLOR_PRESETS } from './led-card'
import { LedItem, LedTitle, LedTools, useLedCtx, useLedSkin } from './led-block'
import type { UniPadExt } from './universal-layout'

const S = { w: 1, h: 1 }
const NO_LABEL = { canLabel: false, canColor: false }
export const LED_BLOCK: PadBlockDef = { id: 'led', title: 'LED', cols: 7, cell: 96, square: true, wide: { x: 0, y: 6, w: 8, h: 15 }, mid: { w: 8, h: 12 } }

/** Элементы блока по виду; colorOrder — порядок образцов владельца ('pipette' — «Свой») */
export function ledItems(skin: LedSkin, colorOrder: string[]): PadItemDef[] {
  const it = (id: string, title: string, extra: Partial<PadItemDef> = {}): PadItemDef => ({ id, title, home: 'led', size: S, ...extra })
  const modes = [
    it('led.light', 'AbyLight'),
    it('led.dark', 'Dark Screen Light'),
    it('led.dream', 'Light and Shadow Dream'),
    it('led.low', 'Чувствительность Low', { canColor: true }),
    it('led.mid', 'Чувствительность Mid', { canColor: true }),
    it('led.high', 'Чувствительность High', { canColor: true }),
  ]
  const knobs = [it('led.sat', 'Насыщенность', NO_LABEL), it('led.seg', 'Сегменты', NO_LABEL)]
  const fader = it('led.bright', 'Яркость (фейдер)', { size: { w: 1, h: 0 }, canColor: false })
  const known = new Map(LED_COLOR_PRESETS.map((p) => [p.hex.slice(1), p]))
  const colors = colorOrder.flatMap((id) => {
    if (id === 'pipette') return [it('led.pick', 'Свой цвет', NO_LABEL)]
    const p = known.get(id)
    return p ? [it(`led.c-${id}`, `Цвет: ${p.label}`, { canColor: false })] : []
  })
  if (skin === 'b') {
    const keep = colors.filter((x) => x.id === 'led.pick' || x.id === 'led.c-ffffff')
    return [it('led.ring', 'Кольцо оттенков', { size: { w: 3, h: 3 }, ...NO_LABEL }), ...modes, ...knobs, ...keep, fader]
  }
  if (skin === 'c') return [...modes, ...knobs, ...colors, fader]
  return [...modes, ...colors, ...knobs, fader]
}

/** Хук вкладки: блок и элементы LED, их отрисовка, заголовок блока с переключателем вида */
export function useLedPad() {
  const c = useLedCtx()
  const { skin } = useLedSkin()
  const ext: UniPadExt = { blocks: [LED_BLOCK], items: ledItems(skin, c.order) }
  const render = (item: PadItemDef, ctx: PadItemCtx): React.ReactNode | undefined => {
    if (!item.id.startsWith('led.')) return undefined
    return <LedItem c={c} id={item.id} look={{ label: ctx.label, color: ctx.color }} cell={ctx.cell} named={skin === 'c'} />
  }
  const renderTitle = (b: ResolvedBlock): React.ReactNode | undefined => (b.id === 'led' ? <LedTitle title={b.title} c={c} /> : undefined)
  const renderTools = (b: ResolvedBlock): React.ReactNode | undefined => (b.id === 'led' ? <LedTools /> : undefined)
  return { ext, render, renderTitle, renderTools, skin }
}
