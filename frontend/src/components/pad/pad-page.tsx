// Вкладка «Пульта» на движке раскладки (lib/pad.ts): блоки на сетке с настоящей высотой рядов, внутри — свои сетки
// элементов. Обычный вид — CSS grid, ровно та же геометрия, что в режиме «Изменить раскладку» (react-grid-layout с
// тем же рядом и зазором), поэтому что видно при правке — то и будет. Редактор со стилями грузится отдельно.
// Хранение — pad.<страница> (GET/PUT /api/pad/:page), сохранение по отпусканию, оптимистично.
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { itemSpan, PAD_COLS, PAD_GAP, PAD_ROW, type PadBp, padBpForWidth, type PadDef, type PadItemDef, type PadSaved, type PadSize, resolvePad, type ResolvedBlock, type ResolvedPad, toSaved } from '@/lib/pad'
import type { SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import { useLayoutEdit } from '@/components/layout/layout-edit'

const Editor = lazy(() => import('./pad-editor'))

export type PadItemCtx = {
  /** размер элемента в ячейках его блока (для виджета — весь блок: 0×0) */
  span: { w: number; h: number }
  label?: string
  color?: SceneColor
  editing: boolean
  narrow: boolean
}
export type PadRender = (item: PadItemDef, ctx: PadItemCtx) => React.ReactNode
/** Доп. действия блока в режиме правки (например «Добавить кнопку» у блоков универсального пульта) */
export type PadBlockAction = { label: string; onSelect: (blockId: string) => void }

export type PadPageProps = {
  def: PadDef
  render: PadRender
  /** заголовок блока вместо его названия (например «Режим звука: Dolby HD») */
  renderTitle?: (block: ResolvedBlock) => React.ReactNode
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

/** Элементы блока: своя сетка cols×cell, плотная укладка */
export function BlockItems({ block, pad, items, render, editing, narrow, wrap }: {
  block: ResolvedBlock
  pad: ResolvedPad
  items: Map<string, PadItemDef>
  render: PadRender
  editing: boolean
  narrow: boolean
  wrap?: (id: string, node: React.ReactNode, span: { w: number; h: number }, index: number) => React.ReactNode
}) {
  return (
    <div
      className='grid min-h-0 gap-2'
      data-block-items={block.id}
      style={{ gridTemplateColumns: `repeat(${block.cols}, minmax(0, 1fr))`, gridAutoRows: `${block.cell}px`, gridAutoFlow: 'row dense' }}
    >
      {block.items.map((id, i) => {
        const it = items.get(id)
        if (!it) return null
        const span = itemSpan(effectiveSize(pad, it), block.cols)
        const look = pad.look[id]
        const node = render(it, { span, label: look?.label, color: look?.color, editing, narrow })
        const style = { gridColumn: `span ${span.w}`, gridRow: `span ${span.h}` }
        return wrap ? (
          <div key={id} style={style} className='min-w-0'>
            {wrap(id, node, span, i)}
          </div>
        ) : (
          <div key={id} style={style} className='min-w-0' data-pad-item={id}>
            {node}
          </div>
        )
      })}
    </div>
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
    <section
      aria-label={block.title}
      data-pad-block={block.id}
      className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden', !widget && 'rounded-2xl border bg-card p-2', className)}
    >
      {!bare && !widget && <h2 className='mb-1.5 shrink-0 truncate px-1 text-xs font-extrabold tracking-wide text-info uppercase'>{renderTitle ? renderTitle(block) : block.title}</h2>}
      {widget ? (
        <div className='min-h-0 flex-1'>{render(widget, { span: { w: 0, h: 0 }, editing: false, narrow })}</div>
      ) : (
        <BlockItems block={block} pad={pad} items={items} render={render} editing={false} narrow={narrow} />
      )}
    </section>
  )
}

export function PadPage({ def, render, renderTitle, blockActions, bareBlocks = [], footer }: PadPageProps) {
  const edit = useLayoutEdit()
  const editing = Boolean(edit?.editing)
  const { saved, save, saving } = usePad(def.page)
  const pad = useMemo(() => resolvePad(def, saved), [def, saved])
  const items = useMemo(() => new Map(def.items.map((i) => [i.id, i])), [def])
  const { ref, bp, width } = useBp()
  const narrow = bp === 'narrow'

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
          render={render}
          renderTitle={renderTitle}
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
      <div className='grid' style={{ gridTemplateColumns: `repeat(${PAD_COLS[bp as 'wide' | 'mid']}, minmax(0, 1fr))`, gridAutoRows: `${PAD_ROW}px`, gap: PAD_GAP }}>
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
    <div ref={ref} data-pad-page={def.page} data-pad-bp={bp}>
      {body}
      {footer}
    </div>
  )
}
