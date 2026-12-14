// Боковое меню по группам (Пульт, Медиа, Сервер, Сеть, Безопасность и доступ, Прочее): развёрнутое и выезжающее на
// телефоне — один столбец строк «цветной контурный значок + название» (≥ 44 px под палец), у каждой группы заголовок со
// стрелкой ▸/▾, свёрнутость запоминается на устройстве (localStorage), группа с открытым разделом раскрывается сама.
// Свёрнутое (рейка) — один столбец значков с подсказкой, между группами тонкая черта, скрытые — в папке «Ещё».
// Правка («Изменить меню» внизу или долгое нажатие на раздел) — тот же список: ⋮⋮ — перетащить (внутри группы и в
// другую, за ⋮⋮ заголовка — всю группу; dnd-kit, касание с небольшой задержкой, чтобы не путать с прокруткой), глаз —
// показывать в меню; название группы правится прямо в заголовке. Скрытые — группа «Ещё» внизу. «Готово» сохраняет
// (/api/nav-menu, общее для всех устройств), «Сбросить» — вид по умолчанию. Логика — lib/home-nav.ts.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import {
  type CollisionDetection,
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ChevronRight, Eye, EyeOff, GripVertical, LayoutGrid, MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import {
  type Collapsed,
  containerOf,
  defaultMenu,
  encodeMenu,
  HIDDEN,
  HIDDEN_TITLE,
  isCollapsed,
  type Menu,
  moveGroup,
  moveTo,
  NAV_COLLAPSED_KEY,
  NAV_GROUP_TITLE_MAX,
  NAV_LAYOUT_PAGE,
  navId,
  navStyle,
  parseCollapsed,
  renameGroup,
  resolveMenu,
  setShown,
  type StoredMenu,
} from '@/lib/home-nav'
import { isSearchItemActive } from '@/lib/nav-active'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SidebarMenuButton, useSidebar } from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { buzz } from '@/features/receiver/use-hold'
import { sidebarData } from './data/sidebar-data'
import type { NavLink } from './types'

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
const ink = (t: Tile) => ({ '--ink-l': t.to, '--ink-d': t.from }) as React.CSSProperties

/* ---------- состояние меню: сохранённое, черновик правки, свёрнутые группы ---------- */

type Nav = {
  menu: Menu
  editing: boolean
  draft: Menu | null
  start: () => void
  setDraft: (m: Menu) => void
  done: () => void
  reset: () => void
  collapsed: Collapsed
  setCollapsed: (id: string, v: boolean) => void
}
const NavCtx = createContext<Nav | null>(null)
const useNav = () => useContext(NavCtx)!

function readCollapsed(): Collapsed {
  try {
    return parseCollapsed(window.localStorage.getItem(NAV_COLLAPSED_KEY))
  } catch {
    return {}
  }
}

export function HomeNavProvider({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient()
  const key = ['nav-menu']
  const stored = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ menu: StoredMenu | null }>('/nav-menu')).data, staleTime: 5 * 60_000 })
  // прежнее меню (рейка/«Ещё») — только для переноса, пока новое не сохраняли
  const old = useQuery({
    queryKey: ['layout', NAV_LAYOUT_PAGE],
    queryFn: async () => (await api.get<{ order: string[] }>(`/layout/${NAV_LAYOUT_PAGE}`)).data,
    staleTime: 5 * 60_000,
    enabled: stored.data?.menu === null,
  })
  const media = useQuery({ queryKey: ['layout', 'media-tabs'], queryFn: async () => (await api.get<{ order: string[] }>('/layout/media-tabs')).data, staleTime: 5 * 60_000 })
  const mediaOrder = useMemo(() => media.data?.order ?? [], [media.data])
  const menu = useMemo(() => resolveMenu(ALL, stored.data?.menu, old.data?.order ?? [], mediaOrder), [stored.data, old.data, mediaOrder])
  const [draft, setDraft] = useState<Menu | null>(null)
  const [collapsed, setCollapsedState] = useState<Collapsed>(readCollapsed)
  const save = useMutation({
    mutationFn: async (m: StoredMenu) => (await api.put<{ menu: StoredMenu }>('/nav-menu', m)).data,
    onMutate: (m) => qc.setQueryData(key, { menu: m.groups?.length ? m : { v: 2 } }),
    onError: () => {
      toast.error('Меню не сохранилось')
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  const value: Nav = {
    menu: draft ?? menu,
    editing: draft !== null,
    draft,
    start: () => setDraft((d) => d ?? menu),
    setDraft,
    done: () => {
      if (draft) save.mutate(encodeMenu(draft, ALL, mediaOrder))
      setDraft(null)
    },
    reset: () => setDraft(defaultMenu(ALL, mediaOrder)),
    collapsed,
    setCollapsed: (id, v) =>
      setCollapsedState((c) => {
        const next = { ...c, [id]: v }
        try {
          window.localStorage.setItem(NAV_COLLAPSED_KEY, JSON.stringify(next))
        } catch {
          /* приватный режим — просто не запомнится */
        }
        return next
      }),
  }
  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>
}

/* ---------- значок и строка ---------- */

/** Значок раздела для рейки: контур цветом раздела; открытый раздел — лёгкая подложка и свечение того же цвета */
function Glyph({ t, active }: { t: Tile; active?: boolean }) {
  const Icon = t.icon
  return (
    <span
      className={cn(
        'relative grid size-12 shrink-0 place-items-center rounded-2xl text-[var(--ink-l)] dark:text-[var(--ink-d)]',
        // нажатие: проседает и пружинит обратно (кривая с перелётом)
        'transition-[transform,background-color,box-shadow] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active/tile:scale-[0.9] group-active/tile:duration-75',
        active
          ? 'bg-[color-mix(in_oklab,currentColor_15%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,currentColor_35%,transparent),0_0_14px_color-mix(in_oklab,currentColor_30%,transparent)]'
          : 'group-hover/tile:bg-[color-mix(in_oklab,currentColor_9%,transparent)]'
      )}
      style={ink(t)}
    >
      <Icon className='size-7 transition-transform duration-300 motion-safe:group-hover/tile:-translate-y-0.5' strokeWidth={1.6} aria-hidden />
    </span>
  )
}

/** Значок в строке списка: тот же контур цветом раздела, поменьше */
function RowGlyph({ t, active, small }: { t: Tile; active?: boolean; small?: boolean }) {
  const Icon = t.icon
  return (
    <span
      className={cn(
        small ? 'size-7 rounded-[9px]' : 'size-8 rounded-[10px]',
        'grid shrink-0 place-items-center text-[var(--ink-l)] transition-[transform,background-color] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active/tile:scale-[0.9] group-active/tile:duration-75 dark:text-[var(--ink-d)]',
        active ? 'bg-[color-mix(in_oklab,currentColor_16%,transparent)]' : 'bg-[color-mix(in_oklab,currentColor_8%,transparent)]'
      )}
      style={ink(t)}
    >
      <Icon className={small ? 'size-[18px]' : 'size-5'} strokeWidth={1.7} aria-hidden />
    </span>
  )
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

/** Раздел: на рейке — значок с подсказкой, в списке — строка «значок + название» */
function NavItem({ t, rail, href, onDone }: { t: Tile; rail: boolean; href: string; onDone?: () => void }) {
  const { start } = useNav()
  const { isMobile, setOpenMobile, setOpen } = useSidebar()
  const lp = useLongPress(() => {
    onDone?.()
    if (rail) setOpen(true)
    start()
  })
  const active = isActive(t, href)
  const link = (
    <Link
      to={t.url}
      search={t.search as never}
      aria-label={rail ? t.title : undefined}
      aria-current={active ? 'page' : undefined}
      data-nav-tile={t.id}
      className={cn(
        'group/tile flex w-full items-center rounded-xl outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring',
        rail ? 'justify-center' : 'min-h-[44px] gap-3 px-2 text-sm',
        !rail && (active ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground' : 'text-sidebar-foreground/90 hover:bg-sidebar-accent/60')
      )}
      onClick={(e) => {
        if (lp.consume()) return e.preventDefault()
        buzz()
        onDone?.()
        if (isMobile) setOpenMobile(false)
      }}
      {...lp.handlers}
    >
      {rail ? (
        <Glyph t={t} active={active} />
      ) : (
        <>
          <RowGlyph t={t} active={active} />
          <span className='min-w-0 flex-1 truncate'>{t.title}</span>
        </>
      )}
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

/** Заголовок группы: название и стрелка; нажатие сворачивает/разворачивает. Свёрнутая с открытым разделом — точка */
// Заголовки групп меню (Пульт, Сервер, Сеть…): ЗАГЛАВНЫМИ (только отображение — CSS uppercase, название хранится как
// есть), жирные, акцентным цветом панели — тем же, что заголовки блоков на страницах (text-info: читается и в тёмной,
// и в светлой теме), с отступом сверху — группы видно с первого взгляда. В обычном виде и в правке меню — одинаково.
const GROUP_TITLE = 'text-xs font-extrabold tracking-wider text-info uppercase'

function GroupHeader({ id, title, count, hasActive }: { id: string; title: string; count: number; hasActive: boolean }) {
  const { collapsed, setCollapsed } = useNav()
  const shut = isCollapsed(collapsed, id)
  return (
    <button
      type='button'
      aria-expanded={!shut}
      data-nav-group={id}
      onClick={() => setCollapsed(id, !shut)}
      data-nav-group-title
      className={cn('mt-2 flex min-h-[44px] w-full items-center gap-1.5 rounded-xl px-2 text-start outline-none select-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring', GROUP_TITLE)}
    >
      <ChevronRight className={cn('size-4 shrink-0 transition-transform duration-200', !shut && 'rotate-90')} aria-hidden />
      <span className='min-w-0 flex-1 truncate'>{title}</span>
      {shut && (
        <span className='flex items-center gap-1.5 text-xs font-normal tracking-normal text-muted-foreground tabular-nums'>
          {hasActive && <span className='size-1.5 rounded-full bg-primary' aria-label='здесь открытый раздел' />}
          {count}
        </span>
      )}
    </button>
  )
}

/** Папка «Ещё» на рейке: мини-значки скрытых разделов, по нажатию — список; светится, если открыт раздел из папки */
function MoreFolder({ ids, href }: { ids: string[]; href: string }) {
  const { start } = useNav()
  const { setOpen } = useSidebar()
  const [open, setOpenPop] = useState(false)
  const lp = useLongPress(() => {
    setOpenPop(false)
    setOpen(true)
    start()
  })
  const tiles = ids.map((id) => BY_ID.get(id)!).filter(Boolean)
  const current = tiles.find((t) => isActive(t, href))
  if (tiles.length === 0) return null
  return (
    <Popover open={open} onOpenChange={setOpenPop}>
      <PopoverTrigger asChild>
        <button
          type='button'
          aria-label={`Ещё: ${tiles.length} разделов${current ? `, открыт «${current.title}»` : ''}`}
          data-nav-more
          title='Ещё'
          className='group/tile flex w-full justify-center rounded-xl outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring'
          onClick={(e) => {
            if (lp.consume()) return e.preventDefault()
            buzz()
          }}
          {...lp.handlers}
        >
          <span
            className={cn(
              'grid size-12 shrink-0 place-items-center rounded-2xl border border-dashed border-border text-muted-foreground',
              'transition-[transform,background-color] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active/tile:scale-[0.9] group-active/tile:duration-75',
              current && 'border-solid bg-muted text-foreground'
            )}
          >
            <MoreHorizontal className='size-6' strokeWidth={1.8} aria-hidden />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent side='right' align='end' collisionPadding={8} className='max-h-[var(--radix-popover-content-available-height)] w-64 overflow-y-auto rounded-2xl p-1.5'>
        <div className='px-2 pt-1 pb-1.5 text-[13px] font-semibold text-muted-foreground'>{HIDDEN_TITLE}</div>
        {tiles.map((t) => (
          <NavItem key={t.id} t={t} rail={false} href={href} onDone={() => setOpenPop(false)} />
        ))}
      </PopoverContent>
    </Popover>
  )
}

/* ---------- правка ---------- */

const GROUP = 'g:'
const HIDDEN_DROP = 'c:hidden'
const grip = 'grid h-[44px] w-5 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground/70 active:cursor-grabbing'

function EditRow({ t, hidden, onToggle }: { t: Tile; hidden: boolean; onToggle: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: t.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('flex min-h-[44px] items-center gap-1 rounded-xl bg-sidebar', isDragging && 'relative z-20 shadow-lg ring-1 ring-border')}
      data-nav-edit={t.id}
    >
      <button type='button' ref={setActivatorNodeRef} className={grip} aria-label={`Перетащить «${t.title}»`} {...attributes} {...listeners}>
        <GripVertical className='size-4' aria-hidden />
      </button>
      <span className={cn('flex min-w-0 flex-1 items-center gap-2', hidden && 'opacity-55')}>
        <RowGlyph t={t} small />
        <span className='min-w-0 flex-1 truncate text-[13px]'>{t.title}</span>
      </span>
      <button
        type='button'
        onClick={() => {
          buzz()
          onToggle()
        }}
        aria-pressed={!hidden}
        aria-label={hidden ? `Показывать «${t.title}» в меню` : `Скрыть «${t.title}» в «Ещё»`}
        data-nav-eye={t.id}
        className={cn('grid h-[44px] w-9 shrink-0 place-items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring', hidden ? 'text-muted-foreground/60' : 'text-primary')}
      >
        {hidden ? <EyeOff className='size-[18px]' aria-hidden /> : <Eye className='size-[18px]' aria-hidden />}
      </button>
    </div>
  )
}

/** Группа в правке: ⋮⋮ заголовка — переставить группу, название правится на месте, стрелка — свернуть */
function EditGroup({ id, title, items, onRename }: { id: string; title: string; items: string[]; onRename: (t: string) => void }) {
  const { collapsed, setCollapsed, menu, setDraft } = useNav()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: GROUP + id })
  const shut = isCollapsed(collapsed, id)
  // пока поле в фокусе — свой текст, иначе название из меню (после «Сбросить» сразу видно новое)
  const [text, setText] = useState<string | null>(null)
  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('rounded-2xl', isDragging && 'relative z-30 bg-sidebar shadow-lg ring-1 ring-border')}
      data-nav-edit-group={id}
    >
      <div className='mt-2 flex min-h-[44px] items-center gap-1'>
        <button type='button' ref={setActivatorNodeRef} className={grip} aria-label={`Переставить группу «${title}»`} {...attributes} {...listeners}>
          <GripVertical className='size-4' aria-hidden />
        </button>
        <button type='button' aria-expanded={!shut} aria-label={shut ? `Развернуть «${title}»` : `Свернуть «${title}»`} onClick={() => setCollapsed(id, !shut)} data-nav-group={id} className='grid h-[44px] w-5 shrink-0 place-items-center text-muted-foreground'>
          <ChevronRight className={cn('size-4 transition-transform duration-200', !shut && 'rotate-90')} aria-hidden />
        </button>
        <input
          value={text ?? title}
          maxLength={NAV_GROUP_TITLE_MAX}
          aria-label='Название группы'
          data-nav-title={id}
          onFocus={() => setText(title)}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (text !== null) onRename(text)
            setText(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className={cn('h-9 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1.5 outline-none hover:border-border focus:border-ring focus:bg-background', GROUP_TITLE)}
        />
        {shut && <span className='pe-3 text-xs text-muted-foreground tabular-nums'>{items.length}</span>}
      </div>
      {!shut && (
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
          <div className='flex min-h-6 flex-col'>
            {items.map((x) => (
              <EditRow key={x} t={BY_ID.get(x)!} hidden={false} onToggle={() => setDraft(setShown(menu, x, false))} />
            ))}
            {items.length === 0 && <div className='px-8 py-2 text-xs text-muted-foreground'>Пусто — перетащите сюда раздел</div>}
          </div>
        </SortableContext>
      )}
    </section>
  )
}

function EditHidden({ items }: { items: string[] }) {
  const { collapsed, setCollapsed, menu, setDraft } = useNav()
  const { setNodeRef, isOver } = useDroppable({ id: HIDDEN_DROP })
  const shut = isCollapsed(collapsed, HIDDEN)
  return (
    <section ref={setNodeRef} className={cn('mt-1 rounded-2xl border-t pt-1', isOver && 'bg-sidebar-accent/50')} data-nav-edit-group={HIDDEN}>
      <button type='button' aria-expanded={!shut} onClick={() => setCollapsed(HIDDEN, !shut)} data-nav-group={HIDDEN} data-nav-group-title className={cn('mt-2 flex min-h-[44px] w-full items-center gap-1 text-start', GROUP_TITLE)}>
        <span className='w-5' />
        <span className='grid w-5 place-items-center'>
          <ChevronRight className={cn('size-4 transition-transform duration-200', !shut && 'rotate-90')} aria-hidden />
        </span>
        <span className='flex-1 px-1.5'>{HIDDEN_TITLE} — скрытые</span>
        <span className='pe-3 text-xs font-normal tracking-normal text-muted-foreground tabular-nums'>{items.length}</span>
      </button>
      {!shut && (
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
          <div className='flex min-h-6 flex-col'>
            {items.map((x) => (
              <EditRow key={x} t={BY_ID.get(x)!} hidden onToggle={() => setDraft(setShown(menu, x, true))} />
            ))}
            {items.length === 0 && <div className='px-8 py-2 text-xs text-muted-foreground'>Скрытых нет — глаз в строке убирает сюда</div>}
          </div>
        </SortableContext>
      )}
    </section>
  )
}

/** Куда целится перетаскивание: группа — группа под пальцем; раздел — строка под пальцем, иначе группа/«Ещё» под пальцем */
const collide: CollisionDetection = (args) => {
  const groups = args.droppableContainers.filter((c) => String(c.id).startsWith(GROUP))
  // группа: та, над которой палец (центр развёрнутой перетаскиваемой группы далеко под пальцем)
  if (String(args.active.id).startsWith(GROUP)) {
    const hit = pointerWithin({ ...args, droppableContainers: groups })
    return hit.length ? hit : closestCenter({ ...args, droppableContainers: groups })
  }
  const rows = args.droppableContainers.filter((c) => !String(c.id).startsWith(GROUP) && c.id !== HIDDEN_DROP)
  const row = pointerWithin({ ...args, droppableContainers: rows })
  if (row.length) return row
  const box = pointerWithin({ ...args, droppableContainers: [...groups, ...args.droppableContainers.filter((c) => c.id === HIDDEN_DROP)] })
  if (box.length) return box
  return closestCenter({ ...args, droppableContainers: rows })
}

function EditMenu() {
  const { menu, setDraft, done, reset } = useNav()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // палец: короткое удержание ⋮⋮ (150 мс), чтобы движение не путалось с прокруткой меню
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const [dragGroup, setDragGroup] = useState(false)
  const target = (overId: string): string | undefined => (overId === HIDDEN_DROP ? HIDDEN : overId.startsWith(GROUP) ? overId.slice(GROUP.length) : containerOf(menu, overId))
  const onDragStart = (e: DragStartEvent) => {
    buzz()
    setDragGroup(String(e.active.id).startsWith(GROUP))
  }
  // раздел над другой группой — сразу переносим туда (строки раздвигаются под ним)
  const onDragOver = (e: DragOverEvent) => {
    const a = String(e.active.id)
    if (a.startsWith(GROUP) || !e.over) return
    const o = String(e.over.id)
    const to = target(o)
    const from = containerOf(menu, a)
    if (!to || to === from) return
    const list = to === HIDDEN ? menu.hidden : menu.groups.find((g) => g.id === to)!.items
    const i = list.indexOf(o)
    setDraft(moveTo(menu, a, to, i >= 0 ? i : list.length))
  }
  const onDragEnd = (e: DragEndEvent) => {
    setDragGroup(false)
    const a = String(e.active.id)
    if (!e.over) return
    const o = String(e.over.id)
    if (a.startsWith(GROUP)) {
      const ids = menu.groups.map((g) => GROUP + g.id)
      return setDraft(moveGroup(menu, ids.indexOf(a), ids.indexOf(o)))
    }
    const to = target(o)
    if (!to || a === o) return
    const list = to === HIDDEN ? menu.hidden : menu.groups.find((g) => g.id === to)!.items
    const i = list.indexOf(o)
    setDraft(moveTo(menu, a, to, i >= 0 ? i : list.length))
  }
  return (
    <div className='flex flex-col' data-nav-editing>
      {/* одна строка: подсказка, «Сбросить», «Готово» — помещается в ширину меню (16rem) */}
      <div className='sticky top-0 z-40 flex items-center gap-1.5 bg-sidebar/95 px-1 py-1.5 backdrop-blur' data-nav-toolbar>
        <span className='me-auto min-w-0 ps-1 text-[11px] leading-tight whitespace-nowrap text-muted-foreground'>Тяните за ⋮⋮</span>
        <button type='button' onClick={reset} className='h-9 shrink-0 rounded-full bg-muted px-2.5 text-xs font-medium' aria-label='Сбросить меню к виду по умолчанию' data-nav-reset>
          Сбросить
        </button>
        <button type='button' onClick={done} className='h-9 shrink-0 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground' data-nav-done>
          Готово
        </button>
      </div>
      <DndContext sensors={sensors} collisionDetection={collide} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setDragGroup(false)}>
        <SortableContext items={menu.groups.map((g) => GROUP + g.id)} strategy={verticalListSortingStrategy}>
          <div className={cn('flex flex-col gap-0.5', dragGroup && '[&_[data-nav-edit]]:pointer-events-none')}>
            {menu.groups.map((g) => (
              <EditGroup key={g.id} id={g.id} title={g.title} items={g.items} onRename={(t) => setDraft(renameGroup(menu, g.id, t))} />
            ))}
          </div>
        </SortableContext>
        <EditHidden items={menu.hidden} />
      </DndContext>
    </div>
  )
}

/* ---------- меню ---------- */

export function HomeNav() {
  const { menu, editing, collapsed, setCollapsed } = useNav()
  const { state, isMobile, setOpen } = useSidebar()
  const rail = state === 'collapsed' && !isMobile
  const href = useLocation({ select: (l) => l.href })
  const navRef = useRef<HTMLDivElement>(null)

  // Правку на рейке не делаем — меню разворачивается; вход в правку прокручивает меню к началу (кнопка — внизу)
  useEffect(() => {
    if (!editing) return
    if (rail) setOpen(true)
    const scroller = navRef.current?.closest<HTMLElement>('[data-sidebar=content]')
    if (scroller) scroller.scrollTop = 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  // Открыли раздел из свёрнутой группы — группа раскрывается (свернуть обратно можно, до следующего перехода)
  const activeGroup = useMemo(() => {
    const t = TILES.find((x) => isActive(x, href))
    return t ? containerOf(menu, t.id) : undefined
  }, [href, menu])
  useEffect(() => {
    if (activeGroup && isCollapsed(collapsed, activeGroup)) setCollapsed(activeGroup, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [href, activeGroup])

  if (editing && !rail)
    return (
      <div ref={navRef} className='px-1 pb-2'>
        <EditMenu />
      </div>
    )

  const groups = menu.groups.filter((g) => g.items.length > 0)
  if (rail)
    return (
      <nav ref={navRef} aria-label='Разделы' className='flex flex-col items-stretch gap-0.5 px-1 py-2'>
        {groups.map((g, i) => (
          <div key={g.id} className='flex flex-col gap-0.5' data-nav-rail-group={g.id}>
            {i > 0 && <div className='mx-auto my-1 h-px w-8 bg-border' aria-hidden />}
            {g.items.map((id) => (
              <NavItem key={id} t={BY_ID.get(id)!} rail href={href} />
            ))}
          </div>
        ))}
        {menu.hidden.length > 0 && (
          <>
            <div className='mx-auto my-1 h-px w-8 bg-border' aria-hidden />
            <MoreFolder ids={menu.hidden} href={href} />
          </>
        )}
      </nav>
    )

  const section = (id: string, title: string, items: string[]) => {
    const shut = isCollapsed(collapsed, id)
    return (
      <section key={id} data-nav-section={id}>
        <GroupHeader id={id} title={title} count={items.length} hasActive={items.some((x) => isActive(BY_ID.get(x)!, href))} />
        {!shut && (
          <div className='flex flex-col gap-0.5 pb-1'>
            {items.map((x) => (
              <NavItem key={x} t={BY_ID.get(x)!} rail={false} href={href} />
            ))}
          </div>
        )}
      </section>
    )
  }
  return (
    <nav ref={navRef} aria-label='Разделы' className='flex flex-col px-2 py-1'>
      {groups.map((g) => section(g.id, g.title, g.items))}
      {menu.hidden.length > 0 && <div className='mt-1 border-t pt-1'>{section(HIDDEN, HIDDEN_TITLE, menu.hidden)}</div>}
    </nav>
  )
}

/** «Изменить меню» внизу (спокойный пункт рядом с «Оформлением»); в правке его нет — «Готово» одна, вверху меню */
export function HomeNavEditButton() {
  const { editing, start } = useNav()
  const { state, isMobile, setOpen } = useSidebar()
  if (editing) return null
  return (
    <SidebarMenuButton
      tooltip='Изменить меню'
      onClick={() => {
        if (state === 'collapsed' && !isMobile) setOpen(true)
        start()
      }}
    >
      <LayoutGrid />
      <span>Изменить меню</span>
    </SidebarMenuButton>
  )
}
