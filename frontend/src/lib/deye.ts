// Инвертор Deye SUN-6K (11 REST-сенсоров HA, см. backend/src/routes/deye.ts): типы ответа сервера для
// карточки «Deye Sun 6K» на вкладке «Универсальный». Только чтение показаний — команд записи здесь нет.
import type { SceneColor, SceneIcon } from './smarthome'

export type DeyeField = { value: number | null; unit: string | null }

// Вид (подпись/значок/цвет) каждой из 8 плиток — хранится отдельно от показаний (ключ deye.view в
// settings.ts на сервере, как led.view); набор плиток фиксирован (это не каталог команд, как у TV/MARANTZ).
// pvPower в DeyeStatus ниже не входит сюда — солнечных панелей физически нет, плитку убрали, сам показатель
// в ответе /deye/status оставлен (не критично, см. backend/src/routes/deye.ts)
export type DeyeTileId =
  | 'deye-grid-power'
  | 'deye-battery-power'
  | 'deye-battery-soc'
  | 'deye-battery-voltage'
  | 'deye-battery-current'
  | 'deye-battery-temperature'
  | 'deye-load-power'
  | 'deye-daily-charge'
  | 'deye-daily-discharge'
export type DeyeTileView = { label: string; icon: SceneIcon; color: SceneColor }
export type DeyeViewMap = Partial<Record<DeyeTileId, DeyeTileView>>

export type DeyeStatus = {
  /** false, если токен Home Assistant не задан или чтение упало — все поля ниже тогда пустые */
  available: boolean
  pvPower: DeyeField
  batteryPower: DeyeField
  batterySoc: DeyeField
  batteryVoltage: DeyeField
  batteryTemperature: DeyeField
  loadPower: DeyeField
  loadFrequency: DeyeField
  dailyBatteryCharge: DeyeField
  dailyBatteryDischarge: DeyeField
  gridPower: DeyeField
  batteryCurrent: DeyeField
}

// История за выбранный период (6/12/24 ч, см. DEYE_HISTORY_HOURS ниже) — отдельный источник (не HA, см.
// backend/src/routes/deye.ts: /api/deye/history читает ~/deye-monitor напрямую), те же ключи, что в
// DeyeStatus (кроме available). Пустой массив — деye-monitor недоступен или данных пока нет.
// ts — реальные unix-метки (секунды) каждой точки, тот же индекс, что у остальных массивов; нужны для
// подписей времени на GridFrequencyChart (deye-card.tsx) — точки прорежены неравномерно по времени, точный
// интервал не константа
export type DeyeHistory = Record<keyof Omit<DeyeStatus, 'available'>, number[]> & { ts: number[] }

// Период графиков карточки — те же три значения, что принимает backend (DEYE_HISTORY_HOURS в routes/deye.ts)
export const DEYE_HISTORY_HOURS = [6, 12, 24] as const
export type DeyeHistoryHours = (typeof DEYE_HISTORY_HOURS)[number]
