import { Server } from 'lucide-react'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'

/** Логотип «Mac Mini» вверху меню — он же переключатель «свернуть/развернуть меню» (шапки с кнопкой больше нет;
 *  горячая клавиша Cmd/Ctrl+B — в ui/sidebar.tsx). На телефоне закрывает шторку. Обзор — пункт в меню. */
export function AppTitle() {
  const { state, isMobile, toggleSidebar } = useSidebar()
  const label = isMobile ? 'Закрыть меню' : state === 'collapsed' ? 'Развернуть меню' : 'Свернуть меню'
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          size='lg'
          tooltip={`${label} (Ctrl/⌘+B)`}
          aria-label={label}
          aria-expanded={isMobile || state === 'expanded'}
          data-sidebar-toggle
          onClick={toggleSidebar}
          className='gap-2 py-0 hover:bg-sidebar-accent/60 group-data-[collapsible=icon]:size-12! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-2xl group-data-[collapsible=icon]:p-0!'
        >
          <span className='flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground group-data-[collapsible=icon]:size-10 group-data-[collapsible=icon]:rounded-xl'>
            <Server className='size-4 group-data-[collapsible=icon]:size-5' />
          </span>
          <span className='grid flex-1 text-start text-sm leading-tight group-data-[collapsible=icon]:hidden'>
            <span className='truncate font-bold'>Mac Mini</span>
            <span className='truncate text-xs'>Панель сервера</span>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
