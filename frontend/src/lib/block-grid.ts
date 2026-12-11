// Сетка блоков страницы (чистая логика без React). Модель — как на сервере (backend/src/routes/layout.ts, grid.<страница>):
// три варианта по ширине самой области блоков — wide (≥1024 px, 12 колонок), mid (≥672 px, 8 колонок), narrow (одна колонка,
// только порядок). x/w — колонки, y/h — логические ряды: высота ряда — по содержимому (CSS grid, auto rows), поэтому
// раскладка по умолчанию выглядит так же, как прежняя сетка на container queries.
// Пока сетку не сохраняли, она строится из порядка layout.<страница> и размеров блоков по умолчанию.
import { applyOrder } from './layout-order'

export type GridBp = 'wide' | 'mid'
export type Bp = GridBp | 'narrow'
export type GridItem = { id: string; x: number; y: number; w: number; h: number }
export type GridLayout = { v: 1; wide?: GridItem[]; mid?: GridItem[]; narrow?: string[] }
export type ResolvedGrid = { wide: GridItem[]; mid: GridItem[]; narrow: string[] }
/** Размер блока по умолчанию [w, h] для каждого варианта */
export type BlockSize = Record<GridBp, readonly [number, number]>

export const GRID_COLS: Record<GridBp, number> = { wide: 12, mid: 8 }
// Те же пороги, что у Tailwind @2xl (42rem) и @5xl (64rem) — по ним переключается обычный вид
export const BP_MIN: Record<GridBp, number> = { wide: 1024, mid: 672 }
export const GRID_MAX_H = 12
export const BP_TITLES: Record<Bp, string> = { wide: 'широкий экран', mid: 'средняя ширина', narrow: 'узкий экран' }

export const bpForWidth = (px: number): Bp => (px >= BP_MIN.wide ? 'wide' : px >= BP_MIN.mid ? 'mid' : 'narrow')

/**
 * Укладка «как CSS grid-flow-row-dense»: каждый блок — в первое свободное место сверху-слева, куда он помещается.
 * fixed — уже стоящие блоки (сохранённые), их место занято.
 */
export function packDense(items: { id: string; w: number; h: number }[], cols: number, fixed: GridItem[] = []): GridItem[] {
  const busy = new Set<string>()
  const take = (it: GridItem) => {
    for (let r = it.y; r < it.y + it.h; r++) for (let c = it.x; c < it.x + it.w; c++) busy.add(`${r}:${c}`)
  }
  fixed.forEach(take)
  const fits = (x: number, y: number, w: number, h: number) => {
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) if (busy.has(`${r}:${c}`)) return false
    return true
  }
  const out: GridItem[] = []
  for (const it of items) {
    const w = Math.min(Math.max(1, it.w), cols)
    const h = Math.min(Math.max(1, it.h), GRID_MAX_H)
    for (let y = 0; ; y++) {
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

/** Сохранённые блоки одного варианта: только известные, в пределах колонок; недостающие — в свободные места */
function resolveBp(ids: string[], sizes: Record<string, BlockSize>, bp: GridBp, saved: GridItem[] | undefined): GridItem[] {
  const cols = GRID_COLS[bp]
  const known = new Set(ids)
  const kept = (saved ?? [])
    .filter((i) => known.has(i.id))
    .map((i) => {
      const w = Math.min(Math.max(1, i.w), cols)
      return { id: i.id, x: Math.min(Math.max(0, i.x), cols - w), y: Math.max(0, i.y), w, h: Math.min(Math.max(1, i.h), GRID_MAX_H) }
    })
  const have = new Set(kept.map((i) => i.id))
  const missing = ids.filter((id) => !have.has(id)).map((id) => ({ id, w: sizes[id][bp][0], h: sizes[id][bp][1] }))
  return [...kept, ...packDense(missing, cols, kept)]
}

/** Итоговая раскладка: блоки (в порядке по умолчанию) + сохранённый порядок layout.<страница> + сохранённая сетка */
export function resolveGrid(ids: string[], sizes: Record<string, BlockSize>, order: string[], grid: GridLayout | null | undefined): ResolvedGrid {
  const ordered = applyOrder(ids.map((id) => ({ id })), order).map((b) => b.id)
  const narrowSaved = (grid?.narrow ?? []).filter((id) => ids.includes(id))
  return {
    wide: resolveBp(ordered, sizes, 'wide', grid?.wide),
    mid: resolveBp(ordered, sizes, 'mid', grid?.mid),
    narrow: [...narrowSaved, ...ordered.filter((id) => !narrowSaved.includes(id))],
  }
}

/** Порядок чтения (для узкого экрана и доступности): сверху вниз, слева направо */
export const readingOrder = (items: GridItem[]) => [...items].sort((a, b) => a.y - b.y || a.x - b.x).map((i) => i.id)

/** Сохраняемая раскладка: прежняя + изменённый вариант (остальные варианты, которые не трогали, так и остаются «по умолчанию») */
export function withBp(grid: GridLayout | null | undefined, bp: Bp, value: GridItem[] | string[]): GridLayout {
  const base: GridLayout = { v: 1, ...(grid ?? {}) }
  if (bp === 'narrow') return { ...base, narrow: value as string[] }
  return { ...base, [bp]: (value as GridItem[]).map(({ id, x, y, w, h }) => ({ id, x, y, w, h })) }
}

/** CSS-переменные блока для обычного вида: место в каждом варианте и порядок в одной колонке */
export function cellVars(id: string, g: ResolvedGrid): React.CSSProperties {
  const at = (items: GridItem[]) => items.find((i) => i.id === id)
  const wide = at(g.wide)
  const mid = at(g.mid)
  const area = (i: GridItem | undefined) => (i ? `${i.y + 1} / ${i.x + 1} / span ${i.h} / span ${i.w}` : 'auto')
  return { '--cell-wide': area(wide), '--cell-mid': area(mid), '--cell-order': g.narrow.indexOf(id) } as React.CSSProperties
}
