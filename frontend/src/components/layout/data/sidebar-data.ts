import {
  Fan,
  Gamepad2,
  Speaker,
  Bluetooth,
  BellRing,
  Bot,
  HardDrive,
  House,
  PackageCheck,
  Cpu,
  DatabaseBackup,
  Globe,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Lightbulb,
  Music,
  Network,
  Wifi,
  ScrollText,
  ShieldCheck,
  ShieldHalf,
  Sparkles,
  Tv,
} from 'lucide-react'
import { MEDIA_TABS, MEDIA_TAB_TITLES, type MediaTab } from '@/lib/media-tabs'
import { type NavLink, type SidebarData } from '../types'
import { DeyeIcon, DockerIcon, QbittorrentIcon, SetTopBoxIcon, VolumeKnobIcon } from '../nav-icons'

// Вкладки «Пульта» (/media-control?tab=…): UNIVERSAL — геймпад (несколько устройств кнопками), TV (Samsung) — телевизор,
// MARANTZ — колонка, UGOOS — ТВ-приставка, VOLUME — ручка громкости, Deye — солнце и батарея, TOWER — вентилятор
export const MEDIA_TAB_ICONS: Record<MediaTab, React.ElementType> = {
  universal: Gamepad2,
  samsung: Tv,
  marantz: Speaker,
  ugoos: SetTopBoxIcon,
  volume: VolumeKnobIcon,
  deye: DeyeIcon,
  tower: Fan,
}
const mediaTabItems: NavLink[] = MEDIA_TABS.map((t) => ({ id: t, title: MEDIA_TAB_TITLES[t], url: '/media-control', search: { tab: t }, icon: MEDIA_TAB_ICONS[t], color: 'text-volume' }))

export const sidebarData: SidebarData = {
  navGroups: [
    {
      title: 'Главное',
      items: [
        { title: 'Обзор', url: '/', icon: LayoutDashboard, color: 'text-brand' },
        { title: 'Система', url: '/system', icon: Cpu, color: 'text-info' },
        { title: 'Диски', url: '/disks', icon: HardDrive, color: 'text-volume' },
        { title: 'Обновления', url: '/updates', icon: PackageCheck, color: 'text-ok' },
        { title: 'Бэкапы', url: '/backups', icon: DatabaseBackup, color: 'text-volume' },
        { title: 'Git', url: '/git', icon: GitBranch, color: 'text-indigo' },
        { title: 'Уведомления', url: '/notifications', icon: BellRing, color: 'text-brand' },
      ],
    },
    // Порядок вкладок — тот же сохранённый /layout/media-tabs, что был у иконок в шапке
    { title: 'Пульт', orderKey: 'media-tabs', items: mediaTabItems },
    {
      title: 'Сервисы',
      items: [
        { title: 'Медиа-серверы', url: '/media', icon: Music, color: 'text-volume' },
        { title: 'Умный дом', url: '/smarthome', icon: Lightbulb, color: 'text-brand', subtitle: 'SmartHome' },
        { title: 'Home Assistant', url: '/homeassistant', icon: House, color: 'text-brand' },
        { title: 'Торренты', url: '/torrents', icon: QbittorrentIcon, color: 'text-ok' },
        { title: 'AdGuard Home', url: '/adguard', icon: ShieldCheck, color: 'text-ok' },
        { title: 'Docker', url: '/docker', icon: DockerIcon, color: 'text-info' },
        { title: 'Локальный AI', url: '/ai', icon: Sparkles, color: 'text-brand' },
        { title: 'Сайты и API', url: '/sites', icon: Globe, color: 'text-indigo' },
        { title: 'Telegram-боты', url: '/telegram', icon: Bot, color: 'text-volume' },
      ],
    },
    {
      title: 'Доступ и сеть',
      items: [
        { title: 'Интернет', url: '/internet', icon: Wifi, color: 'text-info' },
        { title: 'Беспроводные', url: '/wireless', icon: Bluetooth, color: 'text-info' },
        { title: 'SSH и доступ', url: '/access', icon: KeyRound, color: 'text-brand' },
        { title: 'Безопасность', url: '/security', icon: ShieldHalf, color: 'text-ok' },
        { title: 'Сеть и устройства', url: '/network', icon: Network, color: 'text-indigo' },
        { title: 'Журнал действий', url: '/audit', icon: ScrollText, color: 'text-muted-foreground' },
      ],
    },
  ],
}
