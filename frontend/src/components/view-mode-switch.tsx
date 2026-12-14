// Выбор вида (Авто / Телефон / Планшет) и переход в ТВ-версию — раздел «Вид» в «Оформлении» (config-drawer.tsx).
// Раньше — ряд кнопок в шапке страницы; шапку убрали (2026-12-14). Режим хранится на устройстве (lib/view-mode.ts),
// «Авто» выбирает вид по ширине экрана.
import { Link, useLocation } from '@tanstack/react-router'
import { Monitor, Smartphone, Tablet, Tv } from 'lucide-react'
import { cn } from '@/lib/utils'
import { type ViewMode, useViewMode } from '@/lib/view-mode'
import { isTvSection } from '@/features/tv/sections'
import { sidebarData } from '@/components/layout/data/sidebar-data'

const OPTIONS: { mode: ViewMode; label: string; icon: React.ElementType }[] = [
  { mode: 'auto', label: 'Авто', icon: Monitor },
  { mode: 'phone', label: 'Телефон', icon: Smartphone },
  { mode: 'tablet', label: 'Планшет', icon: Tablet },
]

/** ТВ-версия текущего раздела: своя (/tv/<раздел>), у остальных — общий /tv */
function useTvLink(): { to: string; params?: Record<string, string> } {
  const { pathname } = useLocation()
  for (const g of sidebarData.navGroups)
    for (const item of g.items) {
      const url = String(item.url ?? '')
      if (!url || url === '/' || !(pathname === url || pathname.startsWith(url + '/'))) continue
      const slug = url.replace(/^\//, '')
      if (isTvSection(slug)) return { to: '/tv/$section', params: { section: slug } }
    }
  return { to: '/tv' }
}

export function ViewModeConfig({ onNavigate }: { onNavigate?: () => void }) {
  const { mode, setMode, view } = useViewMode()
  const tv = useTvLink()
  const now = view === 'phone' ? 'телефон' : view === 'tablet' ? 'планшет' : 'компьютер'
  return (
    <div data-view-config>
      <div className='mb-2 text-sm font-semibold text-muted-foreground'>Вид</div>
      <div className='grid grid-cols-4 gap-2' role='radiogroup' aria-label='Вид страниц'>
        {OPTIONS.map((o) => (
          <button
            key={o.mode}
            type='button'
            role='radio'
            aria-checked={mode === o.mode}
            onClick={() => setMode(o.mode)}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg border py-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring',
              mode === o.mode ? 'border-primary bg-primary/10 text-foreground' : 'text-muted-foreground hover:bg-muted'
            )}
          >
            <o.icon className='size-5' aria-hidden />
            {o.label}
          </button>
        ))}
        <Link
          to={tv.to}
          params={tv.params as never}
          onClick={onNavigate}
          className='flex flex-col items-center gap-1 rounded-lg border py-2 text-xs text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring'
        >
          <Tv className='size-5' aria-hidden />
          ТВ
        </Link>
      </div>
      <p className='mt-1.5 text-xs text-muted-foreground'>
        {mode === 'auto' ? `Авто — по ширине экрана, сейчас ${now}.` : 'Выбрано вручную на этом устройстве.'} ТВ — отдельная версия для телевизора.
      </p>
    </div>
  )
}
