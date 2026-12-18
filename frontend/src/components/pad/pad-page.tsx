// Вкладка «Пульта» на движке раскладки (lib/pad.ts): блоки на сетке с настоящей высотой рядов, внутри — свои сетки
// элементов. Обычный вид — CSS grid. Режим «Изменить раскладку» (2026-12-15) — ТОЧНО тот же вид (WYSIWYG): та же высота
// ряда и зазор в react-grid-layout, те же карточки блоков (BlockFrame) и сетки элементов; всё служебное правки — накладки
// (пунктир, ручки, уголки) и плавающая капсула внизу экрана, ничего не сдвигается. Редактор со стилями грузится отдельно.
// Хранение — pad.<страница> (GET/PUT /api/pad/:page), сохранение по отпусканию, оптимистично.
import { createContext, lazy, Suspense, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { bestSquare, fitCell, fullHeightCols, SQUARE_STRETCH, syncedSide, fitRow, ITEM_GAP, itemSpan, packRows, PAD_COLS, PAD_GAP, PAD_ROW, type PadBp, padBpForWidth, type PadDef, type PadItemDef, type PadSaved, type PadSize, resolvePad, type ResolvedBlock, type ResolvedPad, toSaved, placeOf, shiftItem } from '@/lib/pad'
import type { SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import { useLayoutEdit } from '@/components/layout/layout-edit'
import { useFitHeight } from '@/lib/use-fit-height'
import { useButtonLooks } from '@/lib/use-button-looks'
import type { LookTarget } from '@/lib/button-looks'
import { buttonIcon } from '@/lib/button-icons'
import { ButtonLookEditor } from '@/components/button-look-editor'
import { LookPress } from './pad-looks'
import { PadLooksContext, usePadLooks } from './pad-looks-context'

const Editor = lazy(() => import('./pad-editor'))

export type PadItemCtx = {
  /** размер элемента в ячейках его блока (для виджета — весь блок: 0×0) */
  span: { w: number; h: number }
  label?: string
  color?: SceneColor
  editing: boolean
  narrow: boolean
  /** сторона ячейки блока в px (для квадратных плиток — их размер) */
  cell?: number
  /** свой значок владельца (долгое нажатие, /api/button-looks) — вместо значка кнопки */
  icon?: LucideIcon
}
export type PadRender = (item: PadItemDef, ctx: PadItemCtx) => React.ReactNode
/** Доп. действия блока в режиме правки (например «Добавить кнопку» у блоков универсального пульта) */
export type PadBlockAction = { label: string; onSelect: (blockId: string) => void }

export type PadPageProps = {
  def: PadDef
  render: PadRender
  /** заголовок блока вместо его названия (например «Режим звука: Dolby HD») */
  renderTitle?: (block: ResolvedBlock) => React.ReactNode
  /** в правке раскладки — инструменты в шапке блока справа от поля названия (переключатели вида и т.п.);
   *  само название в правке — всегда поле ввода, renderTitle там не используется */
  renderTools?: (block: ResolvedBlock) => React.ReactNode
  blockActions?: (block: ResolvedBlock) => PadBlockAction[]
  /** блоки без строки заголовка в обычном виде (виджеты со своим заголовком) */
  bareBlocks?: string[]
  /** под блоками (ссылки и т.п.) */
  footer?: React.ReactNode
}

export function usePad(page: string) {
  const qc = useQueryClient()
  const key = ['pad', page]
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ pad: PadSaved | null }>(`/pad/${page}`)).data.pad, staleTime: 5 * 60_000 })
  const save = useMutation({
    mutationFn: async (p: PadSaved) => (await api.put<{ pad: PadSaved | null }>(`/pad/${page}`, p)).data.pad,
    onMutate: (p) => qc.setQueryData(key, p.blocks || p.wide || p.mid || p.narrow || p.hidden?.length ? p : null),
    onError: (e) => {
      toast.error(e instanceof Error && e.message ? `Раскладка не сохранилась: ${e.message}` : 'Раскладка не сохранилась')
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  return { saved: q.data ?? null, loaded: q.isSuccess || q.isError, save: save.mutate, saving: save.isPending }
}

/** Ширина области блоков → вариант раскладки (wide/mid/narrow) */
export function useBp() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  return { ref, width, bp: (width ? padBpForWidth(width) : 'wide') as PadBp }
}

export const effectiveSize = (pad: ResolvedPad, item: PadItemDef): PadSize => pad.look[item.id]?.size ?? item.size

/** Размер элемента DOM (clientWidth/Height), обновляется по ResizeObserver */
function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const m = () => setSize((p) => (p && p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }))
    m()
    const ro = new ResizeObserver(m)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, size }
}

// ---------- Квадратные плитки: автоподбор и один размер на странице ----------
// Квадратный блок без ручного числа колонок (block.fixed) сам подбирает колонки под свою ширину и высоту (bestSquare).
// Блоки страницы, где все плитки 1×1, сообщают свою сторону; плитки выравниваются по самой мелкой из них, если она
// отличается от своей не больше чем на SQUARE_SYNC_NEAR (иначе блок с заметно более крупными плитками остался бы с
// пустой полосой), — так соседние блоки не выглядят вразнобой, а пустот нет (syncedSide, SQUARE_SYNC_NEAR в lib/pad.ts).
type SquareSync = { report: (id: string, side: number | null) => void; sides: Record<string, number> }
const SquareSyncCtx = createContext<SquareSync | null>(null)
export function SquareSyncProvider({ children }: { children: React.ReactNode }) {
  const [sides, setSides] = useState<Record<string, number>>({})
  const report = useCallback((id: string, side: number | null) => {
    setSides((m) => {
      if (side === null) {
        if (!(id in m)) return m
        const { [id]: _drop, ...rest } = m
        return rest
      }
      return m[id] === side ? m : { ...m, [id]: side }
    })
  }, [])
  const value = useMemo(() => ({ report, sides }), [report, sides])
  return <SquareSyncCtx.Provider value={value}>{children}</SquareSyncCtx.Provider>
}

/** Элементы блока: своя сетка cols×cell, плотная укладка. fit — у блока фиксированная высота (сетка страницы, режим
 *  правки): ячейка уменьшается, чтобы все ряды поместились, и ничего не обрезалось; квадратный блок — сторона = колонке */
export function BlockItems({ block, pad, items, render, editing, narrow, wrap, fit = !narrow }: {
  block: ResolvedBlock
  pad: ResolvedPad
  items: Map<string, PadItemDef>
  render: PadRender
  editing: boolean
  narrow: boolean
  wrap?: (id: string, node: React.ReactNode, span: { w: number; h: number }, index: number) => React.ReactNode
  fit?: boolean
}) {
  const btnLooks = usePadLooks()
  const { ref, size } = useBox<HTMLDivElement>()
  const sync = useContext(SquareSyncCtx)
  const sizes = block.items.flatMap((id) => {
    const it = items.get(id)
    return it ? [{ id, it, size: effectiveSize(pad, it) }] : []
  })
  // автоподбор: квадратный блок, число колонок не выставлено вручную, высота блока задана сеткой страницы
  const best = block.square && !block.fixed && fit && size && size.w > 0 && size.h > 0 && sizes.length ? bestSquare(sizes.map((x) => x.size), size) : null
  const nCols = best ? best.cols : block.cols
  const list = sizes.map((x) => ({ ...x, span: itemSpan(x.size, nCols) }))
  const rows = packRows(list.map((x) => x.span), nCols)
  // столбцы во всю высоту (h = 0): у левого края — если элемент в первой половине списка, иначе у правого;
  // место задано явно (ряд и колонка), остальные элементы обтекают их плотной укладкой
  const fullCols = fullHeightCols(list.map((x) => x.span), nCols)
  const fullAt = new Map<string, number>()
  if (fullCols) {
    let left = 1
    let right = nCols + 1
    list.forEach((x, i) => {
      if (x.span.h !== 0) return
      if (i < list.length / 2) {
        fullAt.set(x.id, left)
        left += x.span.w
      } else {
        right -= x.span.w
        fullAt.set(x.id, right)
      }
    })
  }
  const uniform = best && sizes.every((x) => x.size.w === 1 && x.size.h === 1) ? best.side : null
  const report = sync?.report
  useLayoutEffect(() => {
    report?.(block.id, uniform)
  }, [report, block.id, uniform])
  useLayoutEffect(() => () => report?.(block.id, null), [report, block.id])
  const others = sync ? Object.entries(sync.sides).filter(([id]) => id !== block.id).map(([, s]) => s) : []
  const cell = best ? (uniform !== null ? syncedSide(best.side, others) : best.side) : fitCell({ ...block, cols: nCols }, rows, size ? { w: size.w, h: fit ? size.h : null } : null)
  // остаток блока — растянуть плитку по одной стороне (не больше SQUARE_STRETCH), чтобы не было пустой полосы
  const cellW = best ? Math.max(cell, Math.min(best.colW, Math.floor(cell * SQUARE_STRETCH))) : cell
  const cellH = best ? Math.max(cell, Math.min(best.rowH, Math.floor(cell * SQUARE_STRETCH))) : cell
  const cols = block.square && size ? `repeat(${nCols}, ${cellW}px)` : `repeat(${nCols}, minmax(0, 1fr))`
  // тонкие ряды (бегунки, палитра) — остаток высоты поровну между рядами, без дыры внизу
  const spread = block.stretch && fit && !block.square
  return (
    <div ref={ref} className={cn('min-h-0 min-w-0', fit && 'flex-1')} data-cell={cell} data-cols={nCols} data-auto={best ? '' : undefined}>
      <div
        className={cn('grid', spread && 'h-full')}
        data-block-items={block.id}
        style={{ gridTemplateColumns: cols, gridAutoRows: `${cellH}px`, gridAutoFlow: 'row dense', gap: ITEM_GAP, alignContent: spread ? 'space-evenly' : undefined }}
      >
        {list.map(({ id, it, span: sp }, i) => {
          const look = pad.look[id]
          const col = fullAt.get(id)
          const span = sp.h === 0 ? { w: sp.w, h: col ? Math.max(1, rows) : 1 } : sp
          // своё название с долгого нажатия (/api/button-looks) — поверх подписи из правки раскладки
          const own = !editing && btnLooks && !(it.canLabel === false && it.canColor === false) ? btnLooks.looks?.[id] : undefined
          const node = render(it, { span, label: own?.label ?? look?.label, color: look?.color, editing, narrow, cell, icon: buttonIcon(own?.icon) ?? undefined })
          const style = col ? { gridColumn: `${col} / span ${span.w}`, gridRow: `1 / span ${span.h}` } : { gridColumn: `span ${span.w}`, gridRow: `span ${span.h}` }
          return wrap ? (
            <div key={id} style={style} className='min-w-0' data-pad-item={id}>
              {wrap(id, node, span, i)}
            </div>
          ) : btnLooks && !editing && !(it.canLabel === false && it.canColor === false) ? (
            <LookPress key={id} id={id} defLabel={look?.label ?? it.title} style={style} className='min-w-0' data-pad-item={id}>
              {node}
            </LookPress>
          ) : (
            <div key={id} style={style} className='min-w-0' data-pad-item={id}>
              {node}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Рамка блока — одна и та же в обычном виде и в правке (WYSIWYG): карточка, строка заголовка (если блок не «голый»),
 *  тело. В правке title — накладка поверх строки заголовка той же высоты; overlay — накладки на весь блок. */
export function BlockFrame({ block, widget, bare, heading, titleOverlay, overlay, className, children, ...rest }: {
  block: ResolvedBlock
  widget: boolean
  bare?: boolean
  heading: React.ReactNode
  titleOverlay?: React.ReactNode
  overlay?: React.ReactNode
  className?: string
  children: React.ReactNode
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <section
      aria-label={block.title}
      data-pad-block={block.id}
      className={cn('relative flex min-h-0 min-w-0 flex-col', !overlay && 'overflow-hidden', !widget && 'rounded-2xl border bg-card p-2', className)}
      {...rest}
    >
      {!bare && !widget && (
        <h2 className='relative mb-1.5 shrink-0 truncate px-1 text-xs font-extrabold tracking-wide text-info uppercase'>
          <span className={cn(titleOverlay ? 'invisible' : undefined)}>{heading}</span>
          {titleOverlay}
        </h2>
      )}
      <div className={cn('flex min-h-0 flex-1 flex-col', overlay && 'overflow-hidden')}>{children}</div>
      {overlay}
    </section>
  )
}

/** Блок в обычном виде: заголовок и элементы (или виджет на весь блок) */
export function BlockView({ block, pad, items, render, renderTitle, bare, narrow, className }: {
  block: ResolvedBlock
  pad: ResolvedPad
  items: Map<string, PadItemDef>
  render: PadRender
  renderTitle?: PadPageProps['renderTitle']
  bare?: boolean
  narrow: boolean
  className?: string
}) {
  const widget = block.widget ? items.get(block.items[0] ?? '') : undefined
  return (
    <BlockFrame block={block} widget={!!widget} bare={bare} heading={renderTitle ? renderTitle(block) : block.title} className={className}>
      {widget ? (
        <div className='min-h-0 flex-1'>{render(widget, { span: { w: 0, h: 0 }, editing: false, narrow })}</div>
      ) : (
        <BlockItems block={block} pad={pad} items={items} render={render} editing={false} narrow={narrow} />
      )}
    </BlockFrame>
  )
}

export function PadPage({ def, render, renderTitle, renderTools, blockActions, bareBlocks = [], footer }: PadPageProps) {
  const edit = useLayoutEdit()
  const editing = Boolean(edit?.editing)
  const { saved, save, saving } = usePad(def.page)
  const pad = useMemo(() => resolvePad(def, saved), [def, saved])
  const btn = useButtonLooks(def.page)
  const [lookTarget, setLookTarget] = useState<LookTarget | null>(null)
  const padLooks = useMemo(
    () => ({
      looks: btn.looks,
      open: setLookTarget,
      place: (id: string) => {
        const p = placeOf(pad, id)
        return p ? { index: p.index, total: p.total } : undefined
      },
    }),
    [btn.looks, pad],
  )
  const items = useMemo(() => new Map(def.items.map((i) => [i.id, i])), [def])
  const { ref, bp, width } = useBp()
  const narrow = bp === 'narrow'
  // Высота ряда — по реально видимой высоте окна (приложение с экрана «Домой», браузер, поворот): раскладка
  // занимает ровно экран, без пустоты внизу и без прокрутки; подвал страницы (если есть) вычитается
  const fitH = useFitHeight(ref)
  const { ref: footRef, size: footSize } = useBox<HTMLDivElement>()
  const gridPlaces = narrow ? [] : pad[bp as 'wide' | 'mid']
  const rowsTotal = gridPlaces.reduce((m, p) => Math.max(m, p.y + p.h), 0)
  const rowPx = fitH && !narrow ? fitRow(fitH - (footer ? (footSize?.h ?? 0) + PAD_GAP : 0), rowsTotal) : PAD_ROW

  let body: React.ReactNode
  if (editing && edit && width)
    body = (
      <Suspense fallback={<Loader2 className='mx-auto my-10 size-6 animate-spin text-muted-foreground' aria-label='Загрузка редактора' />}>
        <Editor
          def={def}
          pad={pad}
          items={items}
          bp={bp}
          width={width}
          rowPx={rowPx}
          render={render}
          renderTitle={renderTitle}
          renderTools={renderTools}
          bareBlocks={bareBlocks}
          blockActions={blockActions}
          saving={saving}
          onSave={(p: ResolvedPad | null) => save(p ? toSaved(p) : { v: 1 })}
          onDone={() => edit.setEditing(false)}
        />
      </Suspense>
    )
  else if (narrow)
    body = (
      <div className='flex flex-col gap-3'>
        {pad.narrow.map((id) => {
          const b = pad.blocks.find((x) => x.id === id)
          return b ? <BlockView key={id} block={b} pad={pad} items={items} render={render} renderTitle={renderTitle} bare={bareBlocks.includes(id)} narrow /> : null
        })}
      </div>
    )
  else {
    const places = pad[bp as 'wide' | 'mid']
    body = (
      <div className='grid' style={{ gridTemplateColumns: `repeat(${PAD_COLS[bp as 'wide' | 'mid']}, minmax(0, 1fr))`, gridAutoRows: `${rowPx}px`, gap: PAD_GAP }}>
        {places.map((p) => {
          const b = pad.blocks.find((x) => x.id === p.id)
          if (!b) return null
          return (
            <div key={p.id} className='flex min-h-0 min-w-0' style={{ gridArea: `${p.y + 1} / ${p.x + 1} / span ${p.h} / span ${p.w}` }}>
              <BlockView block={b} pad={pad} items={items} render={render} renderTitle={renderTitle} bare={bareBlocks.includes(b.id)} narrow={false} className='flex-1' />
            </div>
          )
        })}
      </div>
    )
  }
  return (
    <div ref={ref} data-pad-page={def.page} data-pad-bp={bp} data-pad-row={rowPx}>
      <PadLooksContext.Provider value={padLooks}>
        <SquareSyncProvider key={`${bp}:${editing}`}>{body}</SquareSyncProvider>
      </PadLooksContext.Provider>
      <ButtonLookEditor target={lookTarget} onClose={() => setLookTarget(null)} onSave={(id, patch) => btn.save({ id, ...patch })} onMove={(id, dx) => save(toSaved(shiftItem(pad, id, dx)))} />
      {footer && (
        <div ref={footRef} className='mt-3'>
          {footer}
        </div>
      )}
    </div>
  )
}
