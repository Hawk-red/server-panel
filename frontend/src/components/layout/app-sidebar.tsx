import { PanelLeftIcon } from 'lucide-react'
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
import { sidebarData } from './data/sidebar-data'
import { NavGroup } from './nav-group'
import { NavUser } from './nav-user'

export function AppSidebar() {
  const { collapsible, variant } = useLayout()
  return (
    <Sidebar collapsible={collapsible} variant={variant}>
      <SidebarHeader>
        <AppTitle />
        {/* В свёрнутом виде (только значки) строка с названием и кнопкой ☰ обрезается до логотипа — отдельная кнопка
            «Развернуть меню» в самом верху. Шапки на «Пульте» больше нет, поэтому разворачивать меню надо из него самого */}
        <ExpandWhenCollapsed />
      </SidebarHeader>
      <SidebarContent>
        {sidebarData.navGroups.map((props) => (
          <NavGroup key={props.title} {...props} />
        ))}
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
        {/* Оформление (тема, вид меню) — редко нужно, поэтому внизу, под пользователем; на «Пульте» шапки с шестерёнкой нет */}
        <SidebarMenu>
          <SidebarMenuItem>
            <ConfigDrawer sidebar />
          </SidebarMenuItem>
        </SidebarMenu>
        {/* Опасное действие — отдельным пунктом в самом низу, отделено линией и красным цветом */}
        <SidebarSeparator />
        {/* Сверху — лёгкий перезапуск панели (нейтральный), ниже — опасная перезагрузка сервера (красная) */}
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
