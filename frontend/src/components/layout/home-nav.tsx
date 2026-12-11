// Боковое меню «как экран Домой» iPhone: значки-«приложения» (скруглённый квадрат с градиентом, белый значок),
// часть разделов на виду, остальные — в папке «Ещё». Рейка (свёрнутое меню) — один столбец 44 px с подписью;
// развёрнутое меню и выезжающее на телефоне — сетка по 4 в ряд.
// Правка как на iPhone: долгое нажатие на значок или «Изменить» внизу меню → значки покачиваются, их можно
// перетаскивать (dnd-kit), убирать в «Ещё» (−) и возвращать (+); «Готово» сохраняет (/api/layout/sidebar, общее для всех
// устройств), «Сбросить» — вид по умолчанию. Логика и цвета — lib/home-nav.ts, анимации — styles/index.css (motion-safe).
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Check, LayoutGrid, Minus, Plus, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { encodeNav, moveNav, NAV_LAYOUT_PAGE, type NavSplit, navId, navStyle, resolveNav } from '@/lib/home-nav'
import { isSearchItemActive } from '@/lib/nav-active'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SidebarMenuButton, useSidebar } from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { buzz } from '@/features/receiver/use-hold'
import { sidebarData } from './data/sidebar-data'
import type { NavLink } from './types'

/** Место внизу меню под кнопку «Изменить порядок» страниц без шапки (Page bare переносит её сюда порталом) */
export const PAGE_TOOLS_SLOT = 'sidebar-page-tools'
const LONG_PRESS_MS = 550

type Tile = { id: string; title: string; short: string; url: string; search?: Record<string, string>; icon: React.ElementType; from: string; to: string }

const TILES: Tile[] = sidebarData.navGroups
  .flatMap((g) => g.items as NavLink[])
  .map((l) => {
    const id = navId({ id: (l as { id?: string }).id, url: String(l.url) })
    const s = navStyle(id, l.title)
    return { id, title: l.title, short: s.short, url: String(l.url), search: l.search, icon: l.icon ?? LayoutGrid, from: s.from, to: s.to }
  })
const BY_ID = new Map(TILES.map((t) => [t.id, t]))
const ALL = TILES.map((t) => t.id)

function isActive(t: Tile, href: string) {
  if (t.search) return isSearchItemActive(href, t.url, t.search)
  const path = href.split('?')[0]
  return t.url === '/' ? path === '/' : path === t.url || path.startsWith(`${t.url}/`)
}

/* ---------- состояние меню: сохранённое, черновик правки ---------- */

type Nav = { split: NavSplit; editing: boolean; draft: NavSplit | null; start: () => void; setDraft: (s: NavSplit) => void; done: () => void; reset: () => void }
const NavCtx = createContext<Nav | null>(null)
const useNav = () => useContext(NavCtx)!

export function HomeNavProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient()
  const key = ['layout', NAV_LAYOUT_PAGE]
  const saved = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ order: string[] }>(`/layout/${NAV_LAYOUT_PAGE}`)).data, staleTime: 5 * 60_000 })
  const media = useQuery({ queryKey: ['layout', 'media-tabs'], queryFn: async () => (await api.get<{ order: string[] }>('/layout/media-tabs')).data, staleTime: 5 * 60_000 })
  const mediaOrder = media.data?.order ?? []
  const split = useMemo(() => resolveNav(ALL, saved.data?.order ?? [], mediaOrder), [saved.data, mediaOrder])
  const [draft, setDraft] = useState<NavSplit | null>(null)
  const save = useMutation({
    mutationFn: async (order: string[]) => (await api.put<{ order: string[] }>(`/layout/${NAV_LAYOUT_PAGE}`, { order })).data,
    onMutate: (order) => qc.setQueryData(key, { order }),
    onError: () => {
      toast.error('Меню не сохранилось')
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  const value: Nav = {
    split: draft ?? split,
    editing: draft !== null,
    draft,
    start: () => setDraft((d) => d ?? split),
    setDraft,
    done: () => {
      if (draft) save.mutate(encodeNav(draft, ALL, mediaOrder))
      setDraft(null)
    },
    reset: () => setDraft(resolveNav(ALL, [], mediaOrder)),
  }
  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>
}

/* ---------- значок ---------- */

function Squircle({ t, rail, active }: { t: Tile; rail: boolean; active?: boolean }) {
  const Icon = t.icon
  return (
    <span
      className={cn(
        'relative grid shrink-0 place-items-center rounded-[24%] text-white',
        rail ? 'size-11' : 'size-12',
        'shadow-[0_1px_2px_rgb(0_0_0/0.35),inset_0_1px_0_rgb(255_255_255/0.28)]',
        // нажатие: проседает и пружинит обратно (кривая с перелётом)
        'transition-[transform,box-shadow] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active/tile:scale-[0.92] group-active/tile:duration-75',
        active
          ? 'shadow-[0_0_0_2px_var(--sidebar),0_0_0_4px_var(--glow),0_0_10px_2px_color-mix(in_oklab,var(--glow)_55%,transparent)] motion-safe:animate-[nav-glow_3.2s_ease-in-out_infinite]'
          : 'group-hover/tile:shadow-[0_4px_14px_color-mix(in_oklab,var(--glow)_65%,transparent)]'
      )}
      style={{ backgroundImage: `linear-gradient(150deg, ${t.from}, ${t.to})`, '--glow': t.to } as React.CSSProperties}
    >
      <Icon className='size-6 drop-shadow-[0_1px_1px_rgb(0_0_0/0.3)] transition-transform duration-300 motion-safe:group-hover/tile:-translate-y-0.5' aria-hidden />
    </span>
  )
}

function Label({ children, rail, active }: { children: React.ReactNode; rail: boolean; active?: boolean }) {
  // в развёрнутом меню на десктопе ячейка ~58 px — мельче и плотнее, на телефоне (ячейка шире) — 11 px
  return <span className={cn('block max-w-full truncate text-center leading-tight', rail ? 'px-0.5 text-[10px]' : 'text-[10px] tracking-tight max-md:text-[11px] max-md:tracking-normal', active ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{children}</span>
}

/** Долгое нажатие (палец или мышь), отмена при сдвиге; после срабатывания следующий click гасится */
function useLongPress(cb: () => void) {
  const timer = useRef<number | undefined>(undefined)
  const from = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const clear = () => {
    window.clearTimeout(timer.current)
    from.current = null
  }
  return {
    consume: () => {
      const f = fired.current
      fired.current = false
      return f
    },
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0) return
        fired.current = false
        from.current = { x: e.clientX, y: e.clientY }
        timer.current = window.setTimeout(() => {
          fired.current = true
          buzz()
          cb()
        }, LONG_PRESS_MS)
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (from.current && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 8) clear()
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    },
  }
}

function TileLink({ t, rail, href, onDone }: { t: Tile; rail: boolean; href: string; onDone?: () => void }) {
  const { start } = useNav()
  const { isMobile, setOpenMobile } = useSidebar()
  const lp = useLongPress(() => {
    onDone?.()
    start()
  })
  const active = isActive(t, href)
  const link = (
    <Link
      to={t.url}
      search={t.search as never}
      aria-label={t.title}
      aria-current={active ? 'page' : undefined}
      data-nav-tile={t.id}
      className='group/tile flex w-full flex-col items-center gap-1 rounded-xl py-1 outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring'
      onClick={(e) => {
        if (lp.consume()) return e.preventDefault()
        buzz()
        onDone?.()
        if (isMobile) setOpenMobile(false)
      }}
      {...lp.handlers}
    >
      <Squircle t={t} rail={rail} active={active} />
      <Label rail={rail} active={active}>
        {t.short}
      </Label>
    </Link>
  )
  if (!rail) return link
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side='right'>{t.title}</TooltipContent>
    </Tooltip>
  )
}

/** Папка «Ещё»: мини-значки скрытых разделов, по нажатию — окно с ними; светится, если открыт раздел из папки */
function MoreFolder({ ids, rail, href }: { ids: string[]; rail: boolean; href: string }) {
  const { start } = useNav()
  const [open, setOpen] = useState(false)
  const lp = useLongPress(() => {
    setOpen(false)
    start()
  })
  const tiles = ids.map((id) => BY_ID.get(id)!).filter(Boolean)
  const current = tiles.find((t) => isActive(t, href))
  if (tiles.length === 0) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type='button'
          aria-label={`Ещё: ${tiles.length} разделов${current ? `, открыт «${current.title}»` : ''}`}
          data-nav-more
          className='group/tile flex w-full flex-col items-center gap-1 rounded-xl py-1 outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring'
          onClick={(e) => {
            if (lp.consume()) return e.preventDefault()
            buzz()
          }}
          {...lp.handlers}
        >
          <span
            className={cn(
              'grid shrink-0 grid-cols-3 content-start gap-[2px] rounded-[24%] bg-muted/90 p-[6px] ring-1 ring-border',
              rail ? 'size-11' : 'size-12',
              'transition-[transform,box-shadow] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active/tile:scale-[0.92] group-active/tile:duration-75',
              current && 'shadow-[0_0_0_2px_var(--sidebar),0_0_0_4px_var(--glow),0_0_10px_2px_color-mix(in_oklab,var(--glow)_55%,transparent)] motion-safe:animate-[nav-glow_3.2s_ease-in-out_infinite]'
            )}
            style={{ '--glow': current?.to ?? 'transparent' } as React.CSSProperties}
          >
            {tiles.slice(0, 9).map((t) => (
              <span key={t.id} className='aspect-square rounded-[3px]' style={{ backgroundImage: `linear-gradient(150deg, ${t.from}, ${t.to})` }} />
            ))}
          </span>
          <Label rail={rail} active={Boolean(current)}>
            Ещё
          </Label>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={rail ? 'right' : 'bottom'}
        align='start'
        collisionPadding={8}
        className='max-h-[var(--radix-popover-content-available-height)] w-80 overflow-y-auto rounded-3xl bg-popover/95 p-3 backdrop-blur'
      >
        <div className='mb-2 px-1 text-sm font-semibold'>Ещё</div>
        <div className='grid grid-cols-4 gap-x-1 gap-y-2'>
          {tiles.map((t) => (
            <TileLink key={t.id} t={t} rail={false} href={href} onDone={() => setOpen(false)} />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/* ---------- правка ---------- */

function EditTile({ t, rail, index, badge, onBadge, dragged }: { t: Tile; rail: boolean; index: number; badge: 'remove' | 'add'; onBadge: () => void; dragged: () => boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: t.id })
  const down = useRef<{ x: number; y: number } | null>(null)
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('relative flex cursor-grab touch-none flex-col items-center gap-1 py-1 select-none [-webkit-touch-callout:none] active:cursor-grabbing', isDragging && 'z-20 opacity-90')}
      data-nav-edit={t.id}
      {...attributes}
      {...listeners}
      aria-label={`«${t.title}»: перетащите, чтобы переставить`}
    >
      <span className='relative motion-safe:animate-[nav-wiggle_0.26s_ease-in-out_infinite_alternate]' style={{ animationDelay: `${-((index % 5) * 0.05)}s` }}>
        <Squircle t={t} rail={rail} />
        <button
          type='button'
          // Перетаскивать можно и за «−/+» (касание не останавливается). Само действие — только если касание началось
          // на кружке: браузер «подтягивает» касание под ближайшую кнопку, и нажатие в центр значка приходило сюда
          // (координаты click подменяются, у pointerdown — настоящие) — значок уходил в «Ещё» вместо перетаскивания
          onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const d = down.current
            down.current = null
            if (dragged()) return
            if (e.detail > 0 && d && (d.x < r.left - 4 || d.x > r.right + 4 || d.y < r.top - 4 || d.y > r.bottom + 4)) return
            buzz()
            onBadge()
          }}
          aria-label={badge === 'remove' ? `Убрать «${t.title}» в «Ещё»` : `Вернуть «${t.title}» в меню`}
          className={cn('absolute -start-2 -top-2 z-10 grid size-6 cursor-pointer place-items-center rounded-full text-white shadow ring-2 ring-sidebar', badge === 'remove' ? 'bg-zinc-500' : 'bg-emerald-500')}
        >
          {badge === 'remove' ? <Minus className='size-3.5' strokeWidth={3} /> : <Plus className='size-3.5' strokeWidth={3} />}
        </button>
      </span>
      <Label rail={rail}>{t.short}</Label>
    </div>
  )
}

function EditList({ ids, rail, badge, onChange, onBadge }: { ids: string[]; rail: boolean; badge: 'remove' | 'add'; onChange: (ids: string[]) => void; onBadge: (id: string) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  // после перетаскивания (даже начатого с «−/+») щелчок по кружку не должен сработать
  const dragging = useRef(false)
  const settle = () => window.setTimeout(() => (dragging.current = false), 0)
  const onDragEnd = (e: DragEndEvent) => {
    settle()
    if (!e.over || e.active.id === e.over.id) return
    onChange(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => (dragging.current = true)} onDragCancel={settle} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={rail ? verticalListSortingStrategy : rectSortingStrategy}>
        <div className={listClass(rail)}>
          {ids.map((id, i) => (
            <EditTile key={id} t={BY_ID.get(id)!} rail={rail} index={i} badge={badge} onBadge={() => onBadge(id)} dragged={() => dragging.current} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )
}

const listClass = (rail: boolean) => (rail ? 'flex flex-col items-stretch gap-0.5 px-1' : 'grid grid-cols-4 gap-x-0.5 gap-y-2 px-1')

/* ---------- меню ---------- */

export function HomeNav() {
  const { split, editing, draft, setDraft, done, reset } = useNav()
  const { state, isMobile } = useSidebar()
  const rail = state === 'collapsed' && !isMobile
  const href = useLocation({ select: (l) => l.href })
  // В правку можно войти и кнопкой внизу меню — меню прокручиваем к началу, чтобы значки и «Готово» были на виду
  const editRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!editing) return
    const scroller = editRef.current?.closest<HTMLElement>('[data-sidebar=content]')
    if (scroller) scroller.scrollTop = 0
  }, [editing])

  if (editing && draft)
    return (
      <div ref={editRef} className='flex flex-col gap-3 py-2' data-nav-editing>
        <div className={cn('sticky top-0 z-30 flex gap-1.5 bg-sidebar/95 px-1 py-1 backdrop-blur', rail ? 'flex-col' : 'items-center')}>
          {!rail && <span className='me-auto ps-1 text-xs text-muted-foreground'>Перетащите значки; − убрать в «Ещё»</span>}
          <button type='button' onClick={reset} className='flex items-center justify-center gap-1 rounded-full bg-muted px-3 py-1.5 text-xs font-medium' aria-label='Сбросить меню к виду по умолчанию'>
            <RotateCcw className='size-3.5' /> {!rail && 'Сбросить'}
          </button>
          <button type='button' onClick={done} className='flex items-center justify-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground'>
            <Check className='size-3.5' /> Готово
          </button>
        </div>
        <EditList ids={draft.visible} rail={rail} badge='remove' onChange={(visible) => setDraft({ ...draft, visible })} onBadge={(id) => setDraft(moveNav(draft, id, 'more'))} />
        <div className={cn('border-t pt-2 text-muted-foreground', rail ? 'text-center text-[10px]' : 'px-2 text-xs')}>{rail ? 'Ещё' : 'В папке «Ещё» — нажмите +, чтобы вернуть в меню'}</div>
        <EditList ids={draft.more} rail={rail} badge='add' onChange={(more) => setDraft({ ...draft, more })} onBadge={(id) => setDraft(moveNav(draft, id, 'visible'))} />
      </div>
    )

  return (
    <nav aria-label='Разделы' className='py-2'>
      <div className={listClass(rail)}>
        {split.visible.map((id) => (
          <TileLink key={id} t={BY_ID.get(id)!} rail={rail} href={href} />
        ))}
        <MoreFolder ids={split.more} rail={rail} href={href} />
      </div>
    </nav>
  )
}

/** «Изменить» внизу меню (спокойный пункт рядом с «Оформлением») */
export function HomeNavEditButton() {
  const { editing, start, done } = useNav()
  return (
    <SidebarMenuButton tooltip={editing ? 'Готово' : 'Изменить меню'} isActive={editing} onClick={editing ? done : start}>
      {editing ? <Check /> : <LayoutGrid />}
      <span>{editing ? 'Готово' : 'Изменить меню'}</span>
    </SidebarMenuButton>
  )
}
