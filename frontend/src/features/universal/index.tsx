// Вкладка «Универсальный»: с 2026-12-17 — фиксированный экран по макету владельца (universal-screen.tsx), как TOWER и Deye.
// Прежняя вкладка на движке раскладки «Пульта» — в истории git (коммиты до 2026-12-17); её модули (universal-layout,
// led-pad, volume-pad) остаются: из них берутся состав и порядок кнопок, а LED и громкость используются на других вкладках.
import { UniversalScreen } from './universal-screen'

export function UniversalTab() {
  return <UniversalScreen />
}
