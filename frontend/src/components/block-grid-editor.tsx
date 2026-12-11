// Редактор сетки блоков (режим «Изменить»): react-grid-layout. Грузится отдельно (lazy) — вместе со своими стилями.
// Блоки показаны схемой: заголовок-ручка (перетаскивание, крупная — под палец), размер и уголок изменения размера.
// Высота ряда здесь условная: в обычном виде ряды по содержимому. Сохраняется по отпусканию (onDragStop/onResizeStop
// получают уже уплотнённую раскладку). Вариант (широкий/средний/узкий) — по ширине области, как в обычном виде.
import ReactGridLayout, { type Layout, useContainerWidth, verticalCompactor } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import 'react-resizable/css/styles.css'
import { GripVertical, MoveDiagonal2, RotateCcw } from 'lucide-react'
import { BP_TITLES, bpForWidth, GRID_COLS, type GridItem, type GridLayout, type ResolvedGrid, withBp } from '@/lib/block-grid'
import { Button } from '@/components/ui/button'

type Props = {
  blocks: { id: string; title: string }[]
  resolved: ResolvedGrid
  grid: GridLayout | null
  saving: boolean
  canReset: boolean
  onSave: (g: GridLayout) => void
  onReset: () => void
  onDone: () => void
}

export default function BlockGridEditor({ blocks, resolved, grid, saving, canReset, onSave, onReset, onDone }: Props) {
  const { width, containerRef, mounted } = useContainerWidth()
  const bp = bpForWidth(width)
  const narrow = bp === 'narrow'
  const cols = narrow ? 1 : GRID_COLS[bp]
  const title = new Map(blocks.map((b) => [b.id, b.title]))

  const layout: Layout = narrow
    ? resolved.narrow.map((id, y) => ({ i: id, x: 0, y, w: 1, h: 1 }))
    : resolved[bp].map((i) => ({ i: i.id, x: i.x, y: i.y, w: i.w, h: i.h, minW: Math.min(3, cols), maxH: 6 }))

  const commit = (l: Layout) => {
    if (narrow) onSave(withBp(grid, 'narrow', [...l].sort((a, b) => a.y - b.y).map((i) => i.i)))
    else onSave(withBp(grid, bp, l.map((i): GridItem => ({ id: i.i, x: i.x, y: i.y, w: i.w, h: i.h }))))
  }

  return (
    <div>
      <div className='mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-info/50 bg-info/10 px-3 py-2 text-sm'>
        <span className='me-auto min-w-0'>
          Раскладка для: <b>{BP_TITLES[bp]}</b>
          {narrow ? ' — перетащите блок за полоску с названием.' : ` (${cols} колонок) — перетащите блок за полоску с названием, размер — уголок справа внизу.`}{' '}
          <span className='text-muted-foreground'>Сохраняется сразу. Высота рядов здесь условная — в обычном виде по содержимому.</span>
        </span>
        <Button type='button' size='sm' variant='outline' onClick={onReset} disabled={!canReset || saving}>
          <RotateCcw /> Сбросить раскладку
        </Button>
        <Button type='button' size='sm' onClick={onDone}>
          Готово
        </Button>
      </div>
      <div ref={containerRef} className='[&_.react-grid-placeholder]:rounded-xl [&_.react-grid-placeholder]:!bg-info/40'>
        {mounted && (
          <ReactGridLayout
            width={width}
            layout={layout}
            gridConfig={{ cols, rowHeight: narrow ? 56 : 120, margin: [16, 16], containerPadding: [0, 0] }}
            dragConfig={{ enabled: true, handle: '.grid-drag', threshold: 4 }}
            resizeConfig={{
              enabled: !narrow,
              handles: ['se'],
              handleComponent: (axis, ref) => (
                <span
                  ref={ref as React.Ref<HTMLSpanElement>}
                  className={`react-resizable-handle react-resizable-handle-${axis} !right-0 !bottom-0 z-10 !flex !size-11 cursor-se-resize touch-none items-end justify-end !bg-none p-1.5 !opacity-100 !transform-none`}
                  aria-label='Изменить размер'
                >
                  <MoveDiagonal2 className='size-6 text-info' aria-hidden />
                </span>
              ),
            }}
            compactor={verticalCompactor}
            onDragStop={commit}
            onResizeStop={commit}
          >
            {layout.map((i) => (
              <div key={i.i} data-grid-block={i.i} className='flex flex-col overflow-hidden rounded-xl border-2 border-dashed border-info/60 bg-card'>
                <div
                  className='grid-drag flex h-12 shrink-0 cursor-grab touch-none items-center gap-2 bg-info/10 px-3 select-none active:cursor-grabbing'
                  role='button'
                  aria-label={`Перетащить блок «${title.get(i.i) ?? i.i}»`}
                >
                  <GripVertical className='size-6 shrink-0 text-info' aria-hidden />
                  <span className='truncate font-medium'>{title.get(i.i) ?? i.i}</span>
                </div>
                {!narrow && (
                  <div className='px-3 pt-2 text-xs text-muted-foreground'>
                    {i.w} из {cols} колонок · {i.h} {i.h === 1 ? 'ряд' : i.h < 5 ? 'ряда' : 'рядов'}
                  </div>
                )}
              </div>
            ))}
          </ReactGridLayout>
        )}
      </div>
    </div>
  )
}
