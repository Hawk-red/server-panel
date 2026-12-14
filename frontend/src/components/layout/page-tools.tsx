// Кнопка «Изменить раскладку» (↑↓) — в боковом меню под логотипом, а режим живёт в странице (Page). Страница
// сообщает сюда свой режим, меню его показывает. Контекст, а не портал: на телефоне меню — шторка, её содержимого
// нет в документе, пока она закрыта, и портал страницы не нашёл бы места.
import { createContext, useContext, useEffect, useState } from 'react'
import { ArrowUpDown, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useSidebar } from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export type PageTools = { editing: boolean; setEditing: (v: boolean) => void }
type Ctx = { tools: PageTools | null; setTools: (t: PageTools | null) => void }
const PageToolsContext = createContext<Ctx | null>(null)

export function PageToolsProvider({ children }: { children: React.ReactNode }) {
  const [tools, setTools] = useState<PageTools | null>(null)
  return <PageToolsContext.Provider value={{ tools, setTools }}>{children}</PageToolsContext.Provider>
}

/** Страница с перетаскиваемыми блоками отдаёт меню свой режим правки (пока открыта) */
export function usePublishPageTools(tools: PageTools | null) {
  const ctx = useContext(PageToolsContext)
  const setTools = ctx?.setTools
  const editing = tools?.editing
  const setEditing = tools?.setEditing
  useEffect(() => {
    if (!setTools) return
    setTools(setEditing ? { editing: !!editing, setEditing } : null)
    return () => setTools(null)
  }, [setTools, editing, setEditing])
}

/** ↑↓ в меню, вторым под логотипом: на рейке — значок 48 px с подсказкой, в развёрнутом — строка с подписью */
export function PageEditButton() {
  const tools = useContext(PageToolsContext)?.tools
  const { state, isMobile, setOpenMobile } = useSidebar()
  if (!tools) return null
  const rail = state === 'collapsed' && !isMobile
  const { editing, setEditing } = tools
  const label = editing ? 'Готово' : 'Изменить раскладку'
  const Icon = editing ? Check : ArrowUpDown
  const button = (
    <button
      type='button'
      aria-pressed={editing}
      aria-label={label}
      data-page-edit
      onClick={() => {
        setEditing(!editing)
        // на телефоне шторка закрывается: правят блоки страницы под ней
        if (isMobile) setOpenMobile(false)
      }}
      className={cn(
        'group/tile flex items-center rounded-xl outline-none select-none focus-visible:ring-2 focus-visible:ring-ring',
        rail ? 'mx-auto justify-center' : 'min-h-[44px] w-full gap-3 px-2 text-sm hover:bg-sidebar-accent/60',
        editing && !rail && 'bg-sidebar-accent font-semibold'
      )}
    >
      <span
        className={cn(
          'grid shrink-0 place-items-center text-muted-foreground transition-[transform,background-color] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover/tile:text-foreground group-active/tile:scale-[0.9] group-active/tile:duration-75',
          rail ? 'size-12 rounded-2xl group-hover/tile:bg-muted' : 'size-8 rounded-[10px] bg-muted',
          editing && 'bg-primary/15 text-primary'
        )}
      >
        <Icon className={rail ? 'size-7' : 'size-5'} strokeWidth={rail ? 1.6 : 1.7} aria-hidden />
      </span>
      {!rail && <span className='min-w-0 flex-1 truncate text-start'>{label}</span>}
    </button>
  )
  if (!rail) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side='right'>{label}</TooltipContent>
    </Tooltip>
  )
}
