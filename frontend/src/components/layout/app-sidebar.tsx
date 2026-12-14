import { PanelLeftIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLayout } from '@/context/layout-provider'
import { ConfigDrawer } from '@/components/config-drawer'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from '@/components/ui/sidebar'
import { PanelRestartButton, RebootButton } from '@/features/system/reboot'
import { RevertLastButton } from '@/features/git/revert-last'
import { AppTitle } from './app-title'
import { HomeNav, HomeNavEditButton, HomeNavProvider, PAGE_TOOLS_SLOT } from './home-nav'
import { NavUser } from './nav-user'

// Свёрнутое меню (рейка 4.5rem): пункты по центру
const CENTER_IN_RAIL = 'group-data-[collapsible=icon]:[&_[data-sidebar=menu-item]]:flex group-data-[collapsible=icon]:[&_[data-sidebar=menu-item]]:justify-center'
// Значок пункта — в серой скруглённой подложке; на рейке кнопка 40 px
const CALM = cn(
  'gap-1 [&_[data-sidebar=menu-button]>svg]:box-content [&_[data-sidebar=menu-button]>svg]:size-4 [&_[data-sidebar=menu-button]>svg]:rounded-[9px] [&_[data-sidebar=menu-button]>svg]:bg-muted [&_[data-sidebar=menu-button]>svg]:p-1.5',
  'group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]]:size-10! group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]]:p-0! group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]]:justify-center group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]]:rounded-xl',
  // на рейке — только значок: подписи и стрелка пользователя иначе торчали обрывками справа от значка
  'group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]]:overflow-hidden group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]>span]:hidden group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]>div:not(:first-child)]:hidden group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]>svg:not(:first-child)]:hidden'
)

export function AppSidebar() {
  const { collapsible, variant } = useLayout()
  return (
    <Sidebar collapsible={collapsible} variant={variant}>
      <HomeNavProvider>
      <SidebarHeader className={CENTER_IN_RAIL}>
        <AppTitle />
        {/* В свёрнутом виде (только значки) строка с названием и кнопкой ☰ обрезается до логотипа — отдельная кнопка
            «Развернуть меню» в самом верху. Шапки на «Пульте» больше нет, поэтому разворачивать меню надо из него самого */}
        <ExpandWhenCollapsed />
      </SidebarHeader>
      {/* Разделы — столбцом по группам (home-nav.tsx); пункты внизу — в той же прокрутке: на iPad список выше
          экрана, а отдельно закреплённый низ отнимал бы место у разделов */}
      <SidebarContent className='[scrollbar-width:none] group-data-[collapsible=icon]:overflow-y-auto'>
        <HomeNav />
        {/* Пользователь, оформление, «Изменить меню», перезапуск — спокойнее разделов: серые подложки под значками */}
        <SidebarFooter className={cn('mt-auto', CALM, CENTER_IN_RAIL)}>
          <SidebarMenu>
            {/* «Изменить порядок» блоков страницы без шапки (Пульт) — переносится сюда порталом из Page */}
            <SidebarMenuItem id={PAGE_TOOLS_SLOT} className='empty:hidden' />
          </SidebarMenu>
          <NavUser />
          <SidebarMenu>
            <SidebarMenuItem>
              <ConfigDrawer sidebar />
            </SidebarMenuItem>
            {/* в правке пункта нет («Готово» — одна, вверху меню) */}
            <SidebarMenuItem className='empty:hidden'>
              <HomeNavEditButton />
            </SidebarMenuItem>
          </SidebarMenu>
          {/* Опасные действия — ниже, отделены линией: перезапуск панели, перезагрузка сервера (красная), откат */}
          <SidebarSeparator />
          <SidebarMenu>
            <SidebarMenuItem>
              <PanelRestartButton />
            </SidebarMenuItem>
            <SidebarMenuItem>
              <RebootButton />
            </SidebarMenuItem>
            <SidebarMenuItem>
              <RevertLastButton />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </SidebarContent>
      </HomeNavProvider>
      <SidebarRail />
    </Sidebar>
  )
}

function ExpandWhenCollapsed() {
  const { toggleSidebar } = useSidebar()
  return (
    <SidebarMenu className='hidden group-data-[collapsible=icon]:flex'>
      <SidebarMenuItem>
        <SidebarMenuButton tooltip='Развернуть меню' aria-label='Развернуть меню' onClick={toggleSidebar}>
          <PanelLeftIcon />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
