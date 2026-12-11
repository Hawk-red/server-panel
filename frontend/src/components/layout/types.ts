import { type LinkProps } from '@tanstack/react-router'

type BaseNavItem = {
  title: string
  /** подпись под названием (например, модель устройства) */
  subtitle?: string
  badge?: string
  icon?: React.ElementType
  /** цвет иконки раздела (класс text-*) — один на сайдбар и заголовок страницы */
  color?: string
}

type NavLink = BaseNavItem & {
  url: LinkProps['to'] | (string & {})
  /** параметры адреса (вкладки «Пульта»: /media-control?tab=…); активность пункта — по ним */
  search?: Record<string, string>
  /** ключ пункта для сохранённого порядка (NavGroup.orderKey) */
  id?: string
  items?: never
}

type NavCollapsible = BaseNavItem & {
  items: (BaseNavItem & { url: LinkProps['to'] | (string & {}) })[]
  url?: never
}

type NavItem = NavCollapsible | NavLink

type NavGroup = {
  title: string
  items: NavItem[]
  /** порядок пунктов из /layout/<orderKey> (как у SortableBlocks); пункты без id — в конце */
  orderKey?: string
}

type SidebarData = {
  navGroups: NavGroup[]
}

export type { SidebarData, NavGroup, NavItem, NavCollapsible, NavLink }
