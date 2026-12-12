import { useViewMode } from '@/lib/view-mode'

// «Мобильное» меню (выезжающая панель): только настоящий телефон (<640 px, см. resolveView в view-mode.ts) —
// планшет (768-1024px и шире, любая ориентация) теперь всегда показывает постоянное левое меню, как десктоп
export function useIsMobile() {
  return useViewMode().sheet
}
