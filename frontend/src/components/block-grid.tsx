// Блоки страницы на сетке (вкладка Marantz и далее): обычный вид — CSS grid, где место каждого блока задано моделью
// (lib/block-grid.ts) через переменные и container queries; высота рядов — по содержимому, как раньше.
// Режим «Изменить» (пункт в группе «Пульт» меню / строка на телефоне) — редактор на react-grid-layout: он со стилями
// грузится отдельным файлом только при входе в режим. Сохранение — по отпусканию блока (PUT /api/grid/<страница>).
import { lazy, Suspense, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { type BlockSize, cellVars, type GridLayout, resolveGrid } from '@/lib/block-grid'
import { cn } from '@/lib/utils'
import { useLayoutEdit } from '@/components/layout/layout-edit'
import type { Block } from '@/components/sortable-blocks'

const Editor = lazy(() => import('./block-grid-editor'))

export function useBlockGrid(page: string) {
  const qc = useQueryClient()
  const gridKey = ['grid', page]
  const orderKey = ['layout', page]
  const grid = useQuery({ queryKey: gridKey, queryFn: async () => (await api.get<{ grid: GridLayout | null }>(`/grid/${page}`)).data.grid, staleTime: 5 * 60_000 })
  const order = useQuery({ queryKey: orderKey, queryFn: async () => (await api.get<{ order: string[] }>(`/layout/${page}`)).data, staleTime: 5 * 60_000 })
  const save = useMutation({
    mutationFn: async (g: GridLayout) => (await api.put<{ grid: GridLayout | null }>(`/grid/${page}`, g)).data.grid,
    onMutate: (g) => qc.setQueryData(gridKey, g.wide || g.mid || g.narrow ? g : null),
    onError: (e) => {
      toast.error(e instanceof Error && e.message ? `Раскладка не сохранилась: ${e.message}` : 'Раскладка не сохранилась')
      void qc.invalidateQueries({ queryKey: gridKey })
    },
  })
  // «Сбросить раскладку» — и сетка, и прежний порядок layout.<страница> (из него строится раскладка по умолчанию)
  const reset = useMutation({
    mutationFn: async () => {
      await api.put(`/grid/${page}`, { v: 1 })
      await api.put(`/layout/${page}`, { order: [] })
    },
    onMutate: () => {
      qc.setQueryData(gridKey, null)
      qc.setQueryData(orderKey, { order: [] })
    },
    onError: () => {
      toast.error('Раскладка не сбросилась')
      void qc.invalidateQueries({ queryKey: gridKey })
      void qc.invalidateQueries({ queryKey: orderKey })
    },
  })
  return { grid: grid.data ?? null, order: order.data?.order ?? [], save: save.mutate, reset: () => reset.mutate(), saving: save.isPending || reset.isPending }
}

/** page — ключ раскладки (grid.<page>, layout.<page>); sizes — размеры блоков по умолчанию для широкого и среднего экрана */
export function BlockGrid({ page, blocks, sizes }: { page: string; blocks: Block[]; sizes: Record<string, BlockSize> }) {
  const edit = useLayoutEdit()
  const editing = Boolean(edit?.editing)
  const { grid, order, save, reset, saving } = useBlockGrid(page)
  const ids = blocks.map((b) => b.id)
  const key = ids.join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- ids меняются вместе с key
  const resolved = useMemo(() => resolveGrid(ids, sizes, order, grid), [key, sizes, order, grid])

  if (editing && edit)
    return (
      <Suspense fallback={<Loader2 className='mx-auto my-10 size-6 animate-spin text-muted-foreground' aria-label='Загрузка редактора' />}>
        <Editor
          blocks={blocks.map(({ id, title }) => ({ id, title }))}
          resolved={resolved}
          grid={grid}
          saving={saving}
          onSave={save}
          onReset={reset}
          canReset={Boolean(grid) || order.length > 0}
          onDone={() => edit.setEditing(false)}
        />
      </Suspense>
    )

  return (
    <div className='@container'>
      <div className='grid grid-cols-1 gap-4 @2xl:grid-cols-8 @5xl:grid-cols-12'>
        {blocks.map((b) => (
          <div
            key={b.id}
            data-block={b.id}
            style={cellVars(b.id, resolved)}
            className={cn('min-w-0 [order:var(--cell-order)] @2xl:[order:0] @2xl:[grid-area:var(--cell-mid)] @5xl:[grid-area:var(--cell-wide)] [&>*]:h-full', b.className)}
          >
            {b.node}
          </div>
        ))}
      </div>
    </div>
  )
}
