import { Page } from '@/components/layout/page'
import { MarantzTab } from '@/features/receiver/marantz-tab'
import { VolumeTab } from '@/features/receiver/volume-tab'
import { SamsungTab } from '@/features/tv-remote/samsung-tab'
import { UgoosTab } from '@/features/ugoos'
import { UniversalTab } from '@/features/universal'
import { DeyeTab } from '@/features/universal/deye-tab'
import { TowerTab } from '@/features/universal/tower-tab'
import { parseMediaTab, type MediaTab } from '@/lib/media-tabs'
import { RECEIVER_LAYOUT_PAGE } from '@/lib/receiver-layout'
import { UNIVERSAL_SCREEN_PAGE } from '@/lib/universal-screen'

// Порядок блоков, который меняется кнопкой «Изменить порядок» (она в группе «Пульт» бокового меню): у UNIVERSAL — карточки
// пультов (их список хранится под media-hub-left, см. universal/index.tsx), у MARANTZ — блоки ресивера (/layout/marantz)
const LAYOUT_PAGE: Partial<Record<MediaTab, string>> = { universal: UNIVERSAL_SCREEN_PAGE, marantz: RECEIVER_LAYOUT_PAGE, samsung: 'samsung', ugoos: 'ugoos', volume: 'volume' }

const TABS: Record<MediaTab, () => React.ReactNode> = {
  universal: () => <UniversalTab />,
  samsung: () => <SamsungTab />,
  marantz: () => <MarantzTab />,
  ugoos: () => <UgoosTab />,
  volume: () => <VolumeTab />,
  deye: () => <DeyeTab />,
  tower: () => <TowerTab />,
}

/** Страница «Пульт»: универсальный пульт, пульт ТВ, ресивер, UGOOS, регулятор громкости. Шапки нет — вкладки
 *  переключаются группой «Пульт» в боковом меню (?tab=…), оформление и перезапуск — внизу меню */
export function MediaHubPage({ tab: raw }: { tab?: string }) {
  const tab = parseMediaTab(raw)
  const Tab = TABS[tab]
  return (
    <Page bare layoutPage={LAYOUT_PAGE[tab]}>
      <Tab key={tab} />
    </Page>
  )
}
