// UNIVERSAL на движке раскладки «Пульта» (lib/pad.ts, components/pad): описание блоков и элементов по умолчанию.
// Элементы — плитки трёх столбцов универсального пульта (universal.remote.tv / receiver / switches; id элемента —
// «tv.<id>», «rx.<id>», «sw.<id>»), их команды и исходный вид — оттуда же, раскладка их не меняет: перенос в другой блок,
// подпись, цвет, размер и «Скрыть» хранятся в pad.universal. Капсула громкости — блок-виджет. Deye и TOWER — свои вкладки.
// Раскладка по умолчанию — по списку владельца: все плитки одного размера, квадратные (блоки square), обязательное — первым,
// необязательное — ниже,
// ненужное — в «Скрытых» (MUTE: есть на капсуле; M.C. STEREO и PURE DIRECT). Правила — по команде, а не по id плитки,
// чтобы работать и на собственном наборе владельца.
import type { PadBlockDef, PadDef, PadItemDef, PadSize } from '@/lib/pad'
import { UNI_COLUMNS, type UniButtonView, type UniColumn, type UniData } from '@/lib/universal-pad'

export const UNIVERSAL_PAD_PAGE = 'universal'
const COL_PREFIX: Record<UniColumn, string> = { tv: 'tv', receiver: 'rx', switches: 'sw' }
const COL_BLOCK: Record<UniColumn, string> = { tv: 'tv', receiver: 'rx', switches: 'sw' }
export const uniItemId = (column: UniColumn, id: string) => `${COL_PREFIX[column]}.${id}`.toLowerCase()

/** Дополнительные элементы без плитки в столбце: Auto у ресивера (MSAUTO) */
export const UNI_EXTRA = [{ id: 'rx.x-auto', title: 'AUTO', command: 'MSAUTO', after: 'sm-music' }] as const

/** Блоки, которые добавляет вкладка сверх столбцов (LED, TOWER — отдельными модулями) */
export type UniPadExt = { blocks: PadBlockDef[]; items: PadItemDef[]; hidden?: string[] }

const S = { w: 1, h: 1 }

// ---------- правила раскладки по умолчанию (по командам) ----------
type Rule = { rank: number; size: PadSize; hidden?: boolean }
const TV_RULES: Record<string, Rule> = {
  'scene.tv_on': { rank: 0, size: S },
  'scene.o_f_f': { rank: 1, size: S },
  'scene.mode': { rank: 2, size: S },
  'scene.ps4_pro': { rank: 3, size: S },
  'scene.macbook': { rank: 4, size: S },
  'scene.android': { rank: 5, size: S },
  'scene.fire': { rank: 8, size: S },
  mute: { rank: 9, size: S, hidden: true },
}
const RX_RULES: Record<string, Rule> = {
  'in-tv': { rank: 0, size: S },
  'in-mplay': { rank: 1, size: S },
  'sm-movie': { rank: 3, size: S },
  'sm-music': { rank: 4, size: S },
  'x-auto': { rank: 5, size: S },
  'in-cblsat': { rank: 6, size: S },
  'in-satcbl': { rank: 6, size: S },
  power: { rank: 7, size: S },
  'sm-mch': { rank: 9, size: S, hidden: true },
  'sm-pure': { rank: 9, size: S, hidden: true },
}
const ruleOf = (column: UniColumn, b: { command: string }): Rule | undefined => (column === 'tv' ? TV_RULES[b.command] : column === 'receiver' ? RX_RULES[b.command] : undefined)

// Места на широком экране (12 колонок; высота ряда подгоняется под окно, 21 ряд = вся высота): слева столбцы плиток
// по 3 квадрата в ряд (TV и Выключатели, MARANTZ и LED), справа капсула громкости на всю высоту
export const UNI_BLOCKS: PadBlockDef[] = [
  { id: 'tv', title: 'TV', cols: 3, cell: 96, square: true, wide: { x: 0, y: 0, w: 4, h: 10 }, mid: { w: 4, h: 10 } },
  { id: 'rx', title: 'MARANTZ', cols: 3, cell: 96, square: true, wide: { x: 4, y: 0, w: 4, h: 10 }, mid: { w: 4, h: 10 } },
  { id: 'sw', title: 'Выключатели', cols: 3, cell: 96, square: true, wide: { x: 0, y: 10, w: 4, h: 7 }, mid: { w: 4, h: 7 } },
  { id: 'volume', title: 'Громкость', cols: 1, cell: 48, wide: { x: 8, y: 0, w: 4, h: 21 }, mid: { w: 4, h: 16 }, widget: true },
]

/** Описание страницы по живому набору плиток (новые плитки встают в свой блок) + блоки расширений */
export function universalDef(data: UniData | undefined, ext: UniPadExt[] = []): PadDef {
  const items: PadItemDef[] = []
  const hidden: string[] = []
  for (const column of UNI_COLUMNS) {
    const list = (data?.columns?.[column]?.buttons ?? []).map((b, i) => ({ b, i, rule: ruleOf(column, b) }))
    const extra = column === 'receiver' ? UNI_EXTRA.map((x) => ({ b: { id: x.id.slice(3), command: 'x-auto', label: x.title } as Pick<UniButtonView, 'id' | 'command' | 'label'>, i: 100, rule: RX_RULES['x-auto'] })) : []
    const all = [...list, ...extra].sort((a, z) => (a.rule?.rank ?? 6) - (z.rule?.rank ?? 6) || a.i - z.i)
    for (const { b, rule } of all) {
      const id = uniItemId(column, b.id)
      if (items.some((x) => x.id === id)) continue
      items.push({ id, title: b.label, home: COL_BLOCK[column], size: rule?.size ?? S })
      if (rule?.hidden) hidden.push(id)
    }
  }
  items.push({ id: 'volume', title: 'Громкость', home: 'volume', size: S, widget: true, canLabel: false, canColor: false })
  for (const e of ext) {
    items.push(...e.items)
    hidden.push(...(e.hidden ?? []))
  }
  // телефон: по списку владельца — TV, Выключатели, MARANTZ, LED, громкость
  return { page: UNIVERSAL_PAD_PAGE, blocks: [...UNI_BLOCKS, ...ext.flatMap((e) => e.blocks)], items, hidden, narrow: ['tv', 'sw', 'rx', 'led', 'ledc', 'volume'] }
}

/** Плитка столбца по id элемента («tv.uni-6» → столбец tv, кнопка uni-6) */
export function findUniButton(data: UniData | undefined, itemId: string): { column: UniColumn; b: UniButtonView } | null {
  for (const column of UNI_COLUMNS) {
    const b = data?.columns?.[column]?.buttons.find((x) => uniItemId(column, x.id) === itemId)
    if (b) return { column, b }
  }
  return null
}
