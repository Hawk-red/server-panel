// UNIVERSAL на движке раскладки «Пульта» (lib/pad.ts, components/pad): описание блоков и элементов по умолчанию.
// Элементы — плитки трёх столбцов универсального пульта (universal.remote.tv / receiver / switches; id элемента —
// «tv.<id>», «rx.<id>», «sw.<id>»), их команды и исходный вид — оттуда же, раскладка их не меняет: перенос в другой блок,
// подпись, цвет, размер и «Скрыть» хранятся в pad.universal. LED и «Громкость» — тоже элементы движка (led-pad.tsx,
// volume-pad.tsx). Deye и TOWER — свои вкладки.
// Раскладка по умолчанию — по списку владельца: все плитки одного размера, квадратные (блоки square), обязательное — первым,
// необязательное — ниже,
// ненужное — в «Скрытых» (MUTE: есть на капсуле; M.C. STEREO и PURE DIRECT). Правила — по команде, а не по id плитки,
// чтобы работать и на собственном наборе владельца.
import type { PadBlockDef, PadDef, PadItemDef, PadSaved, PadSize } from '@/lib/pad'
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

// Места на широком экране (12 колонок; высота ряда подгоняется под окно, 21 ряд = вся высота), вторая правка 2026-12-14:
// вверху TV и MARANTZ рядом (по 4 квадрата в ряд), справа над капсулой — «Выключатели» одним рядом квадратов (раньше —
// полоса вытянутых прямоугольников на ширину двух колонок), освободившееся место под TV/MARANTZ — блоку LED (led-pad.tsx),
// справа под выключателями — «Громкость» (volume-pad.tsx). Средняя ширина: TV | MARANTZ, выключатели | громкость, LED.
export const UNI_BLOCKS: PadBlockDef[] = [
  { id: 'tv', title: 'TV', cols: 4, cell: 96, square: true, wide: { x: 0, y: 0, w: 4, h: 6 }, mid: { w: 4, h: 6 } },
  { id: 'rx', title: 'MARANTZ', cols: 4, cell: 96, square: true, wide: { x: 4, y: 0, w: 4, h: 6 }, mid: { w: 4, h: 6 } },
  { id: 'sw', title: 'Выключатели', cols: 4, cell: 96, square: true, wide: { x: 8, y: 0, w: 4, h: 4 }, mid: { w: 4, h: 5 } },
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
  for (const e of ext) {
    items.push(...e.items)
    hidden.push(...(e.hidden ?? []))
  }
  // телефон: по списку владельца — TV, Выключатели, MARANTZ, LED, громкость
  // порядок блоков = порядок укладки на средней ширине (расширения — в порядке, в котором их передала вкладка)
  return { page: UNIVERSAL_PAD_PAGE, blocks: [...UNI_BLOCKS, ...ext.flatMap((e) => e.blocks)], items, hidden, narrow: ['tv', 'sw', 'rx', 'led', 'volume'], migrate: migrateLedc }
}

/** Сохранённое до 2026-12-14 (два блока «LED лента» led и «LED цвет» ledc). Сервер переводит его сам при первом чтении
 *  (routes/layout.ts migrateUniversalPad, старое — в резерв pad.universal.bak-20261214); здесь то же для показа на случай
 *  старого ответа: расположение и размеры блоков — по умолчанию, остальное владельца (скрытые, подписи, цвета) — как было */
const UNI_GEOMETRY = new Map(UNI_BLOCKS.map((b) => [b.id, { cols: b.cols, cell: b.cell }]))
const OLD_LED_ITEMS = new Set(['led.sens', 'led.colors', 'led.bri'])
export function migrateLedc(saved: PadSaved): PadSaved {
  // признак старого — блок ledc или элементы, которых в новом блоке LED нет (led.light, led.mid… снова свои элементы)
  const old = !!saved.blocks?.some((b) => b.id === 'ledc' || (b.id === 'led' && b.items.some((i) => OLD_LED_ITEMS.has(i))))
  if (!old && !saved.wide?.some((g) => g.id === 'ledc') && !saved.mid?.some((g) => g.id === 'ledc')) return migrateWidgets(saved)
  const led = (id: string) => id === 'led' || id === 'ledc'
  return {
    v: 1,
    blocks: saved.blocks?.filter((b) => !led(b.id)).map((b) => ({ ...b, ...(UNI_GEOMETRY.get(b.id) ?? {}) })),
    gone: saved.gone?.filter((id) => !led(id)),
    hidden: saved.hidden?.filter((id) => !id.startsWith('led.')),
    look: saved.look && Object.fromEntries(Object.entries(saved.look).filter(([id]) => !id.startsWith('led.'))),
  }
}

/** Вторая правка 2026-12-14: LED и «Громкость» были виджетами (led.block, volume) — их кнопки теперь элементы движка.
 *  Как и сервер (routes/layout.ts migrateUniversalWidgets): места блоков — по умолчанию, виджеты убрать из блоков */
function migrateWidgets(saved: PadSaved): PadSaved {
  const widget = (b: { id: string; items: string[] }) => (b.id === 'led' && b.items.includes('led.block')) || (b.id === 'volume' && b.items.includes('volume'))
  if (!saved.blocks?.some(widget)) return saved
  return {
    v: 1,
    blocks: saved.blocks.map((b) => ({ ...b, items: b.items.filter((i) => i !== 'led.block' && i !== 'volume'), ...(UNI_GEOMETRY.get(b.id) ?? {}) })),
    gone: saved.gone,
    hidden: saved.hidden,
    look: saved.look,
  }
}

/** Плитка столбца по id элемента («tv.uni-6» → столбец tv, кнопка uni-6) */
export function findUniButton(data: UniData | undefined, itemId: string): { column: UniColumn; b: UniButtonView } | null {
  for (const column of UNI_COLUMNS) {
    const b = data?.columns?.[column]?.buttons.find((x) => uniItemId(column, x.id) === itemId)
    if (b) return { column, b }
  }
  return null
}
