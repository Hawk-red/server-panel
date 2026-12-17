// Очиститель воздуха TOWER (Electrolux Pure A9, интеграция electrolux в HA): типы ответа сервера для карточки
// «TOWER» на вкладке «Универсальный». Чистые типы и константы, без React — как у led.ts/deye.ts.
// humidity/temperature — из отдельной неофициальной интеграции wellbeing (не electrolux): официальная
// интеграция их не отдаёт (Bronze quality scale), см. backend/src/routes/tower.ts.

export type TowerField = { value: number | null; unit: string | null }
export type TowerMode = 'manual' | 'auto' | null

export type TowerStatus = {
  /** false, если токен Home Assistant не задан или чтение упало — все поля ниже тогда пустые */
  available: boolean
  /** связь прибора с облаком Electrolux; null — неизвестно */
  online: boolean | null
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
  eco2: TowerField
  /** ресурс фильтра, % */
  filter: TowerField
}

export type TowerCommand = { action: 'power'; value: 'on' | 'off' } | { action: 'mode'; value: 'manual' | 'auto' } | { action: 'speed'; value: number }

/** GET /api/tower/history?metric=…&range=24h|7d|30d — своя история панели (backend/src/services/towerHistory.ts):
 *  не больше 288 точек [начало интервала, среднее] и мин/макс за период */
export type TowerHistory = {
  metric: string
  range: '24h' | '7d' | '30d'
  from: number
  to: number
  step: number
  points: [number, number][]
  min: number | null
  max: number | null
}
/** GET /api/tower/sparklines — шесть показателей за 24 ч, по 30 минут */
export type TowerSparklines = Record<'pm1' | 'pm25' | 'pm10' | 'humidity' | 'temperature' | 'tvoc', number[]>
