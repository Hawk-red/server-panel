// Лента uac088 (custom_component uac_ble_light): типы ответа сервера для карточки «LED лента»
// на вкладке «Универсальный». Чистые типы и константы, без React — как у universal-pad.ts.
import type { SceneColor, SceneIcon } from './smarthome'

export type LedOnOff = 'on' | 'off' | 'unavailable'

/** Вид (подпись/значок/цвет) трёх плиток карточки — хранится отдельно от команд, см. led.ts в backend */
export type LedTileId = 'led-light' | 'led-dark-scene' | 'led-sensitivity' | 'led-activate'
export type LedTileView = { label: string; icon: SceneIcon; color: SceneColor }
export type LedViewMap = Partial<Record<LedTileId, LedTileView>>

export type LedView = {
  /** false, если токен Home Assistant не задан или чтение упало — все поля ниже тогда пустые */
  available: boolean
  light: { state: LedOnOff }
  darkScene: { state: LedOnOff }
  sensitivity: { current: string | null; options: string[] }
  segments: { value: number | null; min: number; max: number }
  saturation: { value: number | null; min: number; max: number }
  color: { hex: string | null }
  brightness: { value: number | null; min: number; max: number }
}

export type LedCommand =
  | { action: 'light'; value: 'on' | 'off' }
  | { action: 'sensitivity'; value: string }
  | { action: 'segments'; value: number }
  | { action: 'saturation'; value: number }
  | { action: 'dark_scene'; value: 'on' | 'off' }
  | { action: 'color'; value: string }
  | { action: 'brightness'; value: number }
  | { action: 'activate' } // «Light and Shadow Dream»: button.uac_mblight_activate, без value (button.press без параметров)
