// Очиститель воздуха TOWER (Electrolux Pure A9, интеграция electrolux в HA): типы ответа сервера для карточки
// «TOWER» на вкладке «Универсальный». Чистые типы и константы, без React — как у led.ts/deye.ts.
// humidity/temperature — из отдельной неофициальной интеграции wellbeing (не electrolux): официальная
// интеграция их не отдаёт (Bronze quality scale), см. backend/src/routes/tower.ts.

export type TowerField = { value: number | null; unit: string | null }
export type TowerMode = 'manual' | 'auto' | null

export type TowerStatus = {
  /** false, если токен Home Assistant не задан или чтение упало — все поля ниже тогда пустые */
  available: boolean
  on: boolean
  mode: TowerMode
  /** 1..speedSteps — уже пересчитано backend из HA percentage (0-100), фронт о сырой шкале не знает */
  speed: number | null
  speedSteps: number
  pm1: TowerField
  pm25: TowerField
  pm10: TowerField
  tvoc: TowerField
  humidity: TowerField
  temperature: TowerField
}

export type TowerCommand = { action: 'power'; value: 'on' | 'off' } | { action: 'mode'; value: 'manual' | 'auto' } | { action: 'speed'; value: number }

/** История температуры/влажности за несколько часов (HA Recorder, см. GET /api/tower/history в
 *  backend/src/routes/tower.ts) — только для мини-графика (Sparkline) в SensorCell, не для текущих значений */
export type TowerHistoryPoint = { ts: number; value: number }
export type TowerHistory = { temperature: TowerHistoryPoint[]; humidity: TowerHistoryPoint[] }
