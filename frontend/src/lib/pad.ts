// Раскладка вкладок «Пульта» (UNIVERSAL, MARANTZ, далее TV/UGOOS/VOLUME): блоки на сетке страницы и элементы внутри блоков.
// Чистая логика без React. Хранится одной настройкой панели pad.<страница> (backend/src/routes/layout.ts, GET/PUT /api/pad/:page).
//
// Страница — сетка блоков (как grid.<страница>, но с настоящей высотой: ряд PAD_ROW px + зазор PAD_GAP, что видно в
// режиме «Изменить раскладку» — то и в обычном виде). Три варианта по ширине области блоков: wide (12 колонок),
// mid (8), narrow (одна колонка, только порядок, высота по содержимому). Каждый вариант хранится отдельно.
//
// Блок — своя сетка элементов: cols колонок, ряд cell px. Элемент занимает w×h ячеек (w = 0 — во всю ширину блока,
// h = 0 — во всю высоту: столбец у края блока на все ряды, остальное обтекает его — фейдер яркости LED).
// Порядок элементов — плотная укладка (grid-auto-flow: dense). Элемент можно перенести в другой блок, спрятать
// (лоток «Скрытые»), поменять подпись, цвет и размер — это «вид» (look), команды элемента не трогаются.
// Блок-виджет (громкость, графики) — один элемент на весь блок; его можно двигать и тянуть за уголок, но не наполнять.
//
// Пока ничего не сохраняли — раскладка по умолчанию из описания страницы (PadDef). Неизвестные id в сохранённом
// игнорируются, новые элементы встают в свой «домашний» блок — ничего не теряется и не удаляется насовсем.
import type { SceneColor } from './smarthome'

export type PadBp = 'wide' | 'mid' | 'narrow'
export type PadGridBp = Exclude<PadBp, 'narrow'>
export const PAD_COLS: Record<PadGridBp, number> = { wide: 12, mid: 8 }
/** Пороги — ширина области блоков (как у сетки Marantz: 64rem и 42rem) */
export const PAD_BP_MIN: Record<PadGridBp, number> = { wide: 1024, mid: 672 }
export const PAD_ROW = 24
export const ITEM_GAP = 8
export const PAD_GAP = 12
export const PAD_MAX_H = 40
export const PAD_MAX_ROWS = 200
export const PAD_BP_TITLE: Record<PadBp, string> = { wide: 'широкий экран', mid: 'средняя ширина', narrow: 'узкий экран' }
export const padBpForWidth = (px: number): PadBp => (px >= PAD_BP_MIN.wide ? 'wide' : px >= PAD_BP_MIN.mid ? 'mid' : 'narrow')
/** Высота блока в px по числу рядов */
export const padHeight = (h: number) => h * PAD_ROW + (h - 1) * PAD_GAP

export type PadSize = { w: number; h: number }
export const SIZE_PRESETS = { S: { w: 1, h: 1 }, M: { w: 2, h: 1 }, L: { w: 2, h: 2 }, ROW: { w: 0, h: 1 }, COL: { w: 1, h: 0 } } as const satisfies Record<string, PadSize>
export type SizePreset = keyof typeof SIZE_PRESETS
export const ITEM_MAX_W = 8
export const ITEM_MAX_H = 6
export const BLOCK_COLS = { min: 1, max: 8 } as const
export const BLOCK_CELL = { min: 28, max: 160, step: 4 } as const

export type PadItemLook = { label?: string; color?: SceneColor; size?: PadSize }
export type PadGridItem = { id: string; x: number; y: number; w: number; h: number }
/** fixed — число колонок владелец выставил сам («Колонок больше/меньше»): у квадратных блоков тогда без автоподбора */
export type PadBlock = { id: string; title: string; items: string[]; cols: number; cell: number; fixed?: boolean }
export type PadSaved = {
  v: 1
  blocks?: PadBlock[]
  /** блоки по умолчанию, которые владелец убрал (объединил с другим) — чтобы не вернулись сами */
  gone?: string[]
  hidden?: string[]
  look?: Record<string, PadItemLook>
  wide?: PadGridItem[]
  mid?: PadGridItem[]
  narrow?: string[]
}

export type PadItemDef = {
  id: string
  /** название для лотка «Скрытые» и подсказок */
  title: string
  /** блок по умолчанию: туда элемент встаёт, пока его не переносили, и туда возвращается из «Скрытых» */
  home: string
  size: PadSize
  /** элемент-виджет: заполняет свой блок целиком, переносить и прятать нельзя */
  widget?: boolean
  /** что можно менять: подпись и цвет есть не у всех (ручки, списки) */
  canLabel?: boolean
  canColor?: boolean
}
export type PadBlockDef = {
  id: string
  title: string
  cols: number
  cell: number
  /** место на широком экране; на средней ширине — размер midW×midH, место — плотной укладкой по порядку блоков */
  wide: { x: number; y: number; w: number; h: number }
  mid: { w: number; h: number }
  widget?: boolean
  /** квадратные ячейки: сторона = ширина колонки (или меньше, если блок не вмещает ряды по высоте) */
  square?: boolean
  /** ряды можно растянуть до 1,5× cell, если блок выше содержимого (бегунки и т.п.) */
  stretch?: boolean
}
/** narrow — порядок блоков на узком экране по умолчанию (иначе — порядок чтения широкой раскладки) */
/** migrate — поправка СТАРОГО сохранённого перед показом (страница переделала блоки): на сервер не пишется, пока владелец
 *  сам что-то не изменит; должна быть чистой и ничего не делать с уже новым сохранённым */
export type PadDef = { page: string; blocks: PadBlockDef[]; items: PadItemDef[]; hidden?: string[]; narrow?: string[]; migrate?: (saved: PadSaved) => PadSaved }

export type ResolvedBlock = PadBlock & { widget: boolean; custom: boolean; square?: boolean; stretch?: boolean }
export type ResolvedPad = {
  blocks: ResolvedBlock[]
  gone: string[]
  hidden: string[]
  look: Record<string, PadItemLook>
  wide: PadGridItem[]
  mid: PadGridItem[]
  narrow: string[]
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)))
export const CUSTOM_PREFIX = 'b-'
const isCustomId = (id: string) => id.startsWith(CUSTOM_PREFIX)

/** Плотная укладка «сверху-слева»: каждый блок — в первое место, куда помещается; fixed — уже стоящие */
export function packPad(items: { id: string; w: number; h: number }[], cols: number, fixed: PadGridItem[] = []): PadGridItem[] {
  const busy = new Set<string>()
  const take = (it: PadGridItem) => {
    for (let r = it.y; r < it.y + it.h; r++) for (let c = it.x; c < it.x + it.w; c++) busy.add(`${r}:${c}`)
  }
  fixed.forEach(take)
  const fits = (x: number, y: number, w: number, h: number) => {
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) if (busy.has(`${r}:${c}`)) return false
    return true
  }
  const out: PadGridItem[] = []
  for (const it of items) {
    const w = clamp(it.w, 1, cols)
    const h = clamp(it.h, 1, PAD_MAX_H)
    for (let y = 0; y < PAD_MAX_ROWS; y++) {
      const x = [...Array(cols - w + 1).keys()].find((c) => fits(c, y, w, h))
      if (x !== undefined) {
        const placed = { id: it.id, x, y, w, h }
        take(placed)
        out.push(placed)
        break
      }
    }
  }
  return out
}

/** Место блоков одного варианта: сохранённые (в пределах сетки, без перекрытий) + недостающие — плотной укладкой */
function resolveBp(blocks: ResolvedBlock[], def: PadDef, bp: PadGridBp, saved: PadGridItem[] | undefined): PadGridItem[] {
  const cols = PAD_COLS[bp]
  const ids = new Set(blocks.map((b) => b.id))
  const kept: PadGridItem[] = []
  const overlaps = (a: PadGridItem) => kept.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
  for (const i of saved ?? []) {
    if (!ids.has(i.id) || kept.some((k) => k.id === i.id)) continue
    const w = clamp(i.w, 1, cols)
    const it = { id: i.id, x: clamp(i.x, 0, cols - w), y: clamp(i.y, 0, PAD_MAX_ROWS - 1), w, h: clamp(i.h, 1, PAD_MAX_H) }
    if (!overlaps(it)) kept.push(it)
  }
  const have = new Set(kept.map((i) => i.id))
  const defOf = new Map(def.blocks.map((b) => [b.id, b]))
  const missing = blocks.filter((b) => !have.has(b.id))
  // Широкий экран без сохранённого: места из описания страницы (если блок туда влезает), остальное — укладкой
  if (bp === 'wide' && !saved) {
    for (const b of missing) {
      const d = defOf.get(b.id)
      if (!d) continue
      const it = { id: b.id, ...d.wide }
      if (it.x + it.w <= cols && !overlaps(it)) kept.push(it)
    }
  }
  const placed = new Set(kept.map((i) => i.id))
  const rest = missing
    .filter((b) => !placed.has(b.id))
    .map((b) => {
      const d = defOf.get(b.id)
      const size = d ? (bp === 'wide' ? { w: d.wide.w, h: d.wide.h } : d.mid) : { w: Math.min(4, cols), h: 6 }
      return { id: b.id, ...size }
    })
  return [...kept, ...packPad(rest, cols, kept)]
}

/** Блоки по умолчанию: элементы по «домашнему» блоку в порядке описания, без скрытых по умолчанию */
function defaultBlocks(def: PadDef): ResolvedBlock[] {
  const hidden = new Set(def.hidden ?? [])
  return def.blocks.map((b) => ({
    id: b.id,
    title: b.title,
    cols: b.cols,
    cell: b.cell,
    items: def.items.filter((i) => i.home === b.id && !hidden.has(i.id)).map((i) => i.id),
    widget: Boolean(b.widget),
    custom: false,
    square: Boolean(b.square),
    stretch: Boolean(b.stretch),
  }))
}

/** Итоговая раскладка страницы: описание по умолчанию + сохранённое владельцем */
export function resolvePad(def: PadDef, savedIn: PadSaved | null | undefined): ResolvedPad {
  const saved = savedIn && def.migrate ? def.migrate(savedIn) : savedIn
  const items = new Map(def.items.map((i) => [i.id, i]))
  const defBlocks = new Map(def.blocks.map((b) => [b.id, b]))
  const gone = (saved?.gone ?? []).filter((id) => defBlocks.has(id) && !defBlocks.get(id)?.widget)
  let blocks: ResolvedBlock[]
  if (!saved?.blocks) blocks = defaultBlocks(def).filter((b) => !gone.includes(b.id))
  else {
    blocks = []
    for (const b of saved.blocks) {
      const d = defBlocks.get(b.id)
      if ((!d && !isCustomId(b.id)) || blocks.some((x) => x.id === b.id) || gone.includes(b.id)) continue
      blocks.push({
        id: b.id,
        title: (b.title ?? '').trim().slice(0, 40) || d?.title || 'Блок',
        cols: clamp(b.cols ?? d?.cols ?? 4, BLOCK_COLS.min, BLOCK_COLS.max),
        cell: clamp(b.cell ?? d?.cell ?? 56, BLOCK_CELL.min, BLOCK_CELL.max),
        items: Array.isArray(b.items) ? b.items : [],
        ...(b.fixed === true ? { fixed: true } : {}),
        widget: Boolean(d?.widget),
        custom: !d,
        square: Boolean(d?.square),
        stretch: Boolean(d?.stretch),
      })
    }
    // блоки, которых не было при сохранении (появились позже) — на своё место по умолчанию
    for (const d of defaultBlocks(def)) if (!blocks.some((b) => b.id === d.id) && !gone.includes(d.id)) blocks.push({ ...d, items: [] })
  }
  // Элементы: только известные, каждый один раз; виджеты — строго в своём блоке
  const seen = new Set<string>()
  for (const b of blocks) {
    b.items = b.items.filter((id) => {
      const it = items.get(id)
      if (!it || seen.has(id)) return false
      if (b.widget !== Boolean(it.widget)) return false
      if (it.widget && it.home !== b.id) return false
      seen.add(id)
      return true
    })
  }
  const hiddenSrc = saved?.blocks || saved?.hidden ? (saved?.hidden ?? []) : (def.hidden ?? [])
  const hidden = hiddenSrc.filter((id) => items.has(id) && !seen.has(id) && !items.get(id)?.widget && !hiddenSrc.slice(0, hiddenSrc.indexOf(id)).includes(id))
  hidden.forEach((id) => seen.add(id))
  // Новые и потерявшие блок элементы — в «домашний» блок; если его убрали — в «Скрытые» (вернуть одним касанием)
  for (const it of def.items) {
    if (seen.has(it.id)) continue
    const home = blocks.find((b) => b.id === it.home)
    if (home && home.widget === Boolean(it.widget)) home.items.push(it.id)
    else if (!it.widget) hidden.push(it.id)
  }
  const look: Record<string, PadItemLook> = {}
  for (const [id, l] of Object.entries(saved?.look ?? {})) if (items.has(id)) look[id] = cleanLook(l)
  const order = blocks.map((b) => b.id)
  const narrowSaved = (saved?.narrow ?? []).filter((id, i, a) => order.includes(id) && a.indexOf(id) === i)
  return {
    blocks,
    gone,
    hidden,
    look,
    wide: resolveBp(blocks, def, 'wide', saved?.wide),
    mid: resolveBp(blocks, def, 'mid', saved?.mid),
    narrow: [
      ...narrowSaved,
      ...[...(saved?.narrow ? [] : (def.narrow ?? [])), ...readingOrder(resolveBp(blocks, def, 'wide', saved?.wide))].filter((id, i, a) => order.includes(id) && !narrowSaved.includes(id) && a.indexOf(id) === i),
    ],
  }
}

function cleanLook(l: PadItemLook): PadItemLook {
  const out: PadItemLook = {}
  if (typeof l.label === 'string' && l.label.trim()) out.label = l.label.trim().slice(0, 40)
  if (l.color) out.color = l.color
  if (l.size) out.size = { w: clamp(l.size.w, 0, ITEM_MAX_W), h: clamp(l.size.h, 0, ITEM_MAX_H) }
  return out
}

/** Порядок чтения (узкий экран и доступность): сверху вниз, слева направо */
export const readingOrder = (items: PadGridItem[]) => [...items].sort((a, b) => a.y - b.y || a.x - b.x).map((i) => i.id)

/** Что сохранить: всё целиком (так сохранённое не зависит от будущих изменений раскладки по умолчанию) */
export function toSaved(r: ResolvedPad): PadSaved {
  const look = Object.fromEntries(Object.entries(r.look).filter(([, l]) => Object.keys(l).length > 0))
  return {
    v: 1,
    blocks: r.blocks.map(({ id, title, items, cols, cell, fixed }) => ({ id, title, items: [...items], cols, cell, ...(fixed ? { fixed: true } : {}) })),
    gone: [...r.gone],
    hidden: [...r.hidden],
    look,
    wide: r.wide.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
    mid: r.mid.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
    narrow: [...r.narrow],
  }
}

const copy = (r: ResolvedPad): ResolvedPad => ({
  ...r,
  blocks: r.blocks.map((b) => ({ ...b, items: [...b.items] })),
  gone: [...r.gone],
  hidden: [...r.hidden],
  look: { ...r.look },
  wide: [...r.wide],
  mid: [...r.mid],
  narrow: [...r.narrow],
})
const without = (r: ResolvedPad, id: string) => {
  for (const b of r.blocks) b.items = b.items.filter((x) => x !== id)
  r.hidden = r.hidden.filter((x) => x !== id)
}

/** Где элемент: id блока, 'hidden' или null */
export const whereIs = (r: ResolvedPad, id: string): string | null => (r.hidden.includes(id) ? 'hidden' : (r.blocks.find((b) => b.items.includes(id))?.id ?? null))

/** Перенести элемент в блок to на место index (в конец, если index вне списка). В блок-виджет — нельзя */
export function moveTo(r: ResolvedPad, id: string, to: string, index = Infinity): ResolvedPad {
  const target = r.blocks.find((b) => b.id === to)
  if (!target || target.widget) return r
  const from = r.blocks.find((b) => b.items.includes(id))
  if (from?.widget) return r
  const out = copy(r)
  without(out, id)
  const t = out.blocks.find((b) => b.id === to) as ResolvedBlock
  t.items.splice(Math.max(0, Math.min(index, t.items.length)), 0, id)
  return out
}

/** Место элемента в его блоке: номер (с 0) и сколько всего — для «◀ N из M ▶» редактора кнопки */
export function placeOf(r: ResolvedPad, id: string): { block: string; index: number; total: number } | null {
  const b = r.blocks.find((x) => x.items.includes(id))
  return b ? { block: b.id, index: b.items.indexOf(id), total: b.items.length } : null
}
/** Сдвинуть элемент внутри его блока на dx (−1 — левее, +1 — правее); на краю — без изменений */
export function shiftItem(r: ResolvedPad, id: string, dx: number): ResolvedPad {
  const p = placeOf(r, id)
  if (!p) return r
  const to = p.index + dx
  if (to < 0 || to >= p.total) return r
  return moveTo(r, id, p.block, to)
}

/** Спрятать в лоток «Скрытые» (виджеты не прячутся) */
export function hide(r: ResolvedPad, id: string): ResolvedPad {
  if (r.blocks.some((b) => b.widget && b.items.includes(id))) return r
  const out = copy(r)
  without(out, id)
  out.hidden.push(id)
  return out
}

/** Вернуть из «Скрытых»: в блок to (если задан и существует), иначе в «домашний», иначе в первый обычный */
export function unhide(r: ResolvedPad, def: PadDef, id: string, to?: string): ResolvedPad {
  if (!r.hidden.includes(id)) return r
  const home = def.items.find((i) => i.id === id)?.home
  const target = [to, home].map((x) => r.blocks.find((b) => b.id === x && !b.widget)).find(Boolean) ?? r.blocks.find((b) => !b.widget)
  if (!target) return r
  return moveTo(r, id, target.id)
}

/** Вид элемента: подпись/цвет/размер; пустое значение — вернуть как по умолчанию */
export function setLook(r: ResolvedPad, id: string, patch: PadItemLook | null): ResolvedPad {
  const out = copy(r)
  if (!patch) delete out.look[id]
  else {
    const merged = cleanLook({ ...out.look[id], ...patch })
    if (patch.label === '') delete merged.label
    if (Object.keys(merged).length) out.look[id] = merged
    else delete out.look[id]
  }
  return out
}

/** Новый пустой блок с названием: внизу на каждом варианте ширины */
export function addBlock(r: ResolvedPad, title: string): { pad: ResolvedPad; id: string } {
  const out = copy(r)
  let n = 1
  while (out.blocks.some((b) => b.id === `${CUSTOM_PREFIX}${n}`)) n++
  const id = `${CUSTOM_PREFIX}${n}`
  out.blocks.push({ id, title: title.trim().slice(0, 40) || 'Новый блок', items: [], cols: 4, cell: 56, widget: false, custom: true })
  for (const bp of ['wide', 'mid'] as const) {
    const bottom = out[bp].reduce((m, i) => Math.max(m, i.y + i.h), 0)
    out[bp] = [...out[bp], { id, x: 0, y: bottom, w: Math.min(6, PAD_COLS[bp]), h: 6 }]
  }
  out.narrow = [...out.narrow, id]
  return { pad: out, id }
}

/** Объединить: все элементы блока from переезжают в конец блока to, сам from исчезает */
export function mergeBlocks(r: ResolvedPad, from: string, to: string): ResolvedPad {
  const a = r.blocks.find((b) => b.id === from)
  const b = r.blocks.find((x) => x.id === to)
  if (!a || !b || a === b || a.widget || b.widget) return r
  const out = copy(r)
  const src = out.blocks.find((x) => x.id === from) as ResolvedBlock
  ;(out.blocks.find((x) => x.id === to) as ResolvedBlock).items.push(...src.items)
  return removeBlock(out, from)
}

/** Убрать пустой блок (элементы, если есть, уходят в «Скрытые» — ничего не пропадает) */
export function removeBlock(r: ResolvedPad, id: string): ResolvedPad {
  const blk = r.blocks.find((b) => b.id === id)
  if (!blk || blk.widget) return r
  const out = copy(r)
  out.hidden.push(...blk.items)
  out.blocks = out.blocks.filter((b) => b.id !== id)
  if (!blk.custom) out.gone.push(id)
  out.wide = out.wide.filter((i) => i.id !== id)
  out.mid = out.mid.filter((i) => i.id !== id)
  out.narrow = out.narrow.filter((x) => x !== id)
  return out
}

export function renameBlock(r: ResolvedPad, id: string, title: string): ResolvedPad {
  const out = copy(r)
  const b = out.blocks.find((x) => x.id === id)
  if (b) b.title = title.trim().slice(0, 40) || b.title
  return out
}

/** Сетка элементов блока: число колонок и высота ряда */
export function setShape(r: ResolvedPad, id: string, shape: { cols?: number; cell?: number }): ResolvedPad {
  const out = copy(r)
  const b = out.blocks.find((x) => x.id === id)
  if (!b) return r
  if (shape.cols !== undefined) {
    b.cols = clamp(shape.cols, BLOCK_COLS.min, BLOCK_COLS.max)
    b.fixed = true
  }
  if (shape.cell !== undefined) b.cell = clamp(shape.cell, BLOCK_CELL.min, BLOCK_CELL.max)
  return out
}

/** «Колонки — автоматически»: квадратный блок снова сам подбирает число колонок под свой размер */
export function setAutoCols(r: ResolvedPad, id: string): ResolvedPad {
  const out = copy(r)
  const b = out.blocks.find((x) => x.id === id)
  if (b) delete b.fixed
  return out
}

/** Место блоков одного варианта ширины после перетаскивания/изменения размера */
export function setPlaces(r: ResolvedPad, bp: PadBp, value: PadGridItem[] | string[]): ResolvedPad {
  const out = copy(r)
  if (bp === 'narrow') out.narrow = [...(value as string[])]
  else out[bp] = (value as PadGridItem[]).map(({ id, x, y, w, h }) => ({ id, x, y, w, h }))
  return out
}

/** «Сбросить блок»: его элементы по умолчанию возвращаются в него (из других блоков и «Скрытых»), вид — по умолчанию */
export function resetBlock(r: ResolvedPad, def: PadDef, id: string): ResolvedPad {
  const d = def.blocks.find((b) => b.id === id)
  const blk = r.blocks.find((b) => b.id === id)
  if (!blk) return r
  let out = copy(r)
  if (!d) return out
  const hiddenDef = new Set(def.hidden ?? [])
  const mine = def.items.filter((i) => i.home === id).map((i) => i.id)
  // чужие элементы этого блока — домой (или в «Скрытые», если дома нет)
  for (const x of blk.items.filter((i) => !mine.includes(i))) {
    const home = def.items.find((i) => i.id === x)?.home
    out = home && home !== id && out.blocks.some((b) => b.id === home && !b.widget) ? moveTo(out, x, home) : hide(out, x)
  }
  for (const x of mine) {
    without(out, x)
    delete out.look[x]
  }
  const b = out.blocks.find((x) => x.id === id) as ResolvedBlock
  b.items = [...mine.filter((x) => !hiddenDef.has(x)), ...b.items.filter((x) => !mine.includes(x))]
  out.hidden.push(...mine.filter((x) => hiddenDef.has(x)))
  b.title = d.title
  b.cols = d.cols
  b.cell = d.cell
  delete b.fixed
  return out
}

/** Итоговый размер элемента в ячейках блока (w = 0 — во всю ширину). h = 0 (во всю высоту) остаётся 0 — число рядов
 *  известно только после укладки остальных (packRows), высоту такому элементу ставит сетка блока */
export function itemSpan(size: PadSize, cols: number): { w: number; h: number } {
  const w = size.w === 0 ? cols : Math.min(Math.max(1, size.w), cols)
  if (size.h === 0 && size.w !== 0) return { w, h: 0 }
  return { w, h: Math.min(Math.max(1, size.h), ITEM_MAX_H) }
}

/** Столбцы «во всю высоту» (h = 0): сколько колонок у края блока они занимают; остальным остаётся cols − full.
 *  Если на обычные элементы колонок не остаётся — такие элементы ведут себя как обычные 1 ряд */
export function fullHeightCols(spans: { w: number; h: number }[], cols: number): number {
  const full = spans.filter((s) => s.h === 0).reduce((a, s) => a + Math.max(1, s.w), 0)
  const rest = spans.some((s) => s.h !== 0)
  return full && (!rest || full < cols) ? Math.min(full, cols) : 0
}

/** Предустановка размера, которой соответствует size (или null — «свой») */
export function presetOf(size: PadSize): SizePreset | null {
  for (const [k, v] of Object.entries(SIZE_PRESETS)) if (v.w === size.w && v.h === size.h) return k as SizePreset
  return null
}

/** Сколько рядов займут элементы блока при плотной укладке (grid-auto-flow: row dense) — для подгонки ячейки по высоте */
export function packRows(spansIn: { w: number; h: number }[], cols: number): number {
  const full = fullHeightCols(spansIn, cols)
  // столбцы во всю высоту стоят у края, остальные укладываются в оставшиеся колонки
  const spans = full ? spansIn.filter((s) => s.h !== 0) : spansIn.map((s) => (s.h === 0 ? { ...s, h: 1 } : s))
  if (full) cols -= full
  const busy = new Set<string>()
  let rows = full ? 1 : 0
  for (const sp of spans) {
    const w = Math.min(Math.max(1, sp.w), cols)
    const h = Math.max(1, sp.h)
    for (let y = 0; y < PAD_MAX_ROWS * 4; y++) {
      let x = -1
      for (let c = 0; c + w <= cols && x < 0; c++) {
        let free = true
        for (let r = y; r < y + h && free; r++) for (let k = c; k < c + w && free; k++) if (busy.has(`${r}:${k}`)) free = false
        if (free) x = c
      }
      if (x >= 0) {
        for (let r = y; r < y + h; r++) for (let k = x; k < x + w; k++) busy.add(`${r}:${k}`)
        rows = Math.max(rows, y + h)
        break
      }
    }
  }
  return rows
}

/** Высота ряда страницы, чтобы раскладка заняла ровно avail px по высоте (rows — нижний край блоков) */
export const fitRow = (avail: number, rows: number) => (rows > 0 ? Math.min(64, Math.max(16, Math.floor((avail - (rows - 1) * PAD_GAP) / rows))) : PAD_ROW)

/** Ряды stretch-блока растут до STRETCH_MAX×cell; остаток высоты делится между рядами поровну (align-content) */
export const STRETCH_MAX = 1.5
/** Ячейка сетки элементов блока по доступному месту: square — сторона квадрата, иначе высота ряда (не больше cell,
 *  при stretch — до STRETCH_MAX×cell). box — размер области элементов; null — без подгонки (узкий экран, высота по содержимому) */
export function fitCell(block: { cols: number; cell: number; square?: boolean; stretch?: boolean }, rows: number, box: { w: number; h: number | null } | null): number {
  const colW = box ? (box.w - (block.cols - 1) * ITEM_GAP) / block.cols : block.cell
  const byH = box && box.h != null && rows > 0 ? (box.h - (rows - 1) * ITEM_GAP) / rows : Infinity
  const want = block.square ? colW : block.stretch && box?.h != null ? block.cell * STRETCH_MAX : block.cell
  return Math.max(16, Math.floor(Math.min(want, byH, block.square ? colW : Infinity)))
}

/** Автоподбор квадратных плиток: перебор числа колонок 1..max, для каждого — рядов при плотной укладке и сторона
 *  квадрата, которая помещается и по ширине, и по высоте области элементов; берётся самая крупная плитка (при равной —
 *  меньше пустых клеток, затем меньше колонок). sizes — размеры элементов (w = 0 — во всю ширину). */
export function bestSquare(sizes: PadSize[], box: { w: number; h: number }, max: number = BLOCK_COLS.max): { cols: number; side: number; rows: number; colW: number; rowH: number } {
  const n = sizes.length
  if (!n || box.w <= 0 || box.h <= 0) return { cols: 1, side: 16, rows: 0, colW: 16, rowH: 16 }
  const widest = Math.max(1, ...sizes.map((s) => s.w))
  const area = sizes.reduce((a, s) => a + Math.max(1, s.w) * Math.max(1, s.h), 0) + sizes.filter((s) => s.h === 0).length * 2
  let best = { cols: 1, side: 0, rows: 0, colW: 0, rowH: 0, cover: -1 }
  for (let c = 1; c <= Math.max(1, Math.min(max, Math.max(widest, area))); c++) {
    const spans = sizes.map((s) => itemSpan(s, c))
    const rows = packRows(spans, c)
    const colW = (box.w - (c - 1) * ITEM_GAP) / c
    const rowH = (box.h - (rows - 1) * ITEM_GAP) / rows
    const side = Math.floor(Math.min(colW, rowH))
    // при равной плитке — та раскладка, что занимает больше места блока (3×2 лучше 2×2 с пустой полосой справа)
    const cover = Math.min(1, (c * side) / box.w) * Math.min(1, (rows * side) / box.h)
    if (side > best.side + 1 || (Math.abs(side - best.side) <= 1 && cover > best.cover + 0.01)) best = { cols: c, side, rows, colW, rowH, cover }
  }
  return { cols: best.cols, side: Math.max(16, best.side), rows: best.rows, colW: Math.floor(best.colW), rowH: Math.floor(best.rowH) }
}

/** Насколько квадратная плитка может вытянуться по одной стороне, чтобы занять остаток блока (1 — строго квадрат) */
export const SQUARE_STRETCH = 1.2

/** Плитки соседних блоков страницы выравниваются по самой мелкой, если она мельче этой не больше чем на 15% */
export const SQUARE_SYNC_NEAR = 0.15
/** Сторона плитки блока с учётом соседей: самая мелкая из «близких» (не больше чем на near крупнее этой) */
export function syncedSide(own: number, others: number[], near = SQUARE_SYNC_NEAR): number {
  return Math.min(own, ...others.filter((s) => s >= own / (1 + near)))
}
