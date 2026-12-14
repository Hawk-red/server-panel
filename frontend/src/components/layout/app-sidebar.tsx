import { cn } from '@/lib/utils'
import { useLayout } from '@/context/layout-provider'
import { ConfigDrawer } from '@/components/config-drawer'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { PanelRestartButton, RebootButton } from '@/features/system/reboot'
import { RevertLastButton } from '@/features/git/revert-last'
import { AppTitle } from './app-title'
import { HomeNav, HomeNavEditButton, HomeNavProvider } from './home-nav'
import { NavUser } from './nav-user'
import { PageEditButton } from './page-tools'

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
        {/* Шапки страниц нет: логотип — переключатель «свернуть/развернуть», вторым — «Изменить раскладку» (↑↓)
            страницы с перетаскиваемыми блоками (на остальных его нет) */}
        <AppTitle />
        <PageEditButton />
      </SidebarHeader>
      {/* Разделы — столбцом по группам (home-nav.tsx); пользователь и оформление — в той же прокрутке,
          опасные действия — в закреплённом подвале ниже */}
      <SidebarContent className='[scrollbar-width:none] group-data-[collapsible=icon]:overflow-y-auto'>
        <HomeNav />
        {/* Пользователь, оформление, «Изменить меню», перезапуск — спокойнее разделов: серые подложки под значками */}
        <SidebarFooter className={cn('mt-auto', CALM, CENTER_IN_RAIL)}>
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
        </SidebarFooter>
      </SidebarContent>
      {/* Опасные действия — закреплённый подвал меню (2026-12-14, по просьбе владельца): всегда видны в левом нижнем углу,
          список разделов прокручивается над ними и не перекрывает; на свёрнутой рейке — только значки с подсказкой */}
      <SidebarFooter className={cn('shrink-0 border-t bg-sidebar', CALM, CENTER_IN_RAIL)} data-sidebar-danger>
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
      </HomeNavProvider>
      <SidebarRail />
    </Sidebar>
  )
}
