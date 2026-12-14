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

// История за выбранный период (5 мин / 6 / 12 / 24 ч, см. DeyePeriod в lib/deye-chart.ts) — отдельный источник (не HA, см.
// backend/src/routes/deye.ts: /api/deye/history читает ~/deye-monitor напрямую), те же ключи, что в
// DeyeStatus (кроме available). Пустой массив — деye-monitor недоступен или данных пока нет.
// ts — реальные unix-метки (секунды) каждой точки, тот же индекс, что у остальных массивов; нужны для
// шкалы настоящих часов и курсора на графиках (deye-chart.tsx) — точки прорежены, интервал не константа
export type DeyeHistory = Record<keyof Omit<DeyeStatus, 'available'>, number[]> & { ts: number[]; gridVoltage?: number[]; gridFrequency?: number[] }

// Период графиков (6/12/24 ч и живые 5 минут) — lib/deye-chart.ts (DeyePeriod)

// Свет есть / нет (GET /api/deye/grid, 2026-12-14): признак — напряжение сети (откалибровано по истории инвертора),
// интервалы без света за 48 ч, итог за сегодня с полуночи по Киеву
export type DeyeGrid = {
  available: boolean
  on: boolean | null
  since: number | null
  sinceExact: boolean
  voltage: number | null
  frequency: number | null
  outages: [number, number | null][]
  today: { count: number; offSeconds: number }
}
