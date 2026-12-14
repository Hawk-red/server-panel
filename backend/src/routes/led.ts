import type { FastifyInstance } from 'fastify'
import { audit } from '../audit.js'
import { requireAuth } from '../auth.js'
import { config } from '../config.js'
import { errText } from '../mask.js'
import { getSetting, setSetting } from '../settings.js'
import { createRateLimiter } from '../services/smarthomeControl.js'
import { HaError, liveLedService, readLedStates, type LedServiceApi } from '../services/haClient.js'
import { SCENE_COLORS, SCENE_ICONS } from '../services/smarthomeScenes.js'

// Лента uac088 (custom_component uac_ble_light): карточка «LED лента» на вкладке «Универсальный».
// Только эти 7 сущностей (LED_ENTITIES в haClient.ts), только сервисы из LED_SERVICES там же.
const ENTITY = {
  light: 'light.uac_led_strip',
  sensitivity: 'select.uac_mblight_sensitivity',
  segments: 'number.uac_mblight_dark_segments_count',
  saturation: 'number.uac_mblight_saturation',
  darkScene: 'switch.uac_mblight_dark_scene_enhancement',
  // Самостоятельная кнопка-момент (не effect лампы — та умеет только Rainbow, см. LED_ENTITIES в haClient.ts) —
  // button.press запускает сцену "Light and Shadow Dream" (MBLight), см. карточку «LED лента» (led-card.tsx)
  activate: 'button.uac_mblight_activate',
} as const

const SENSITIVITY_OPTIONS = ['Low', 'Medium', 'High']

// light.uac_led_strip — обычный HA light-объект: яркость (ATTR_BRIGHTNESS) нормализована ядром HA к 0-255
// независимо от custom_component — тот же диапазон, что светлота в light.turn_on. Цвет храним/передаём как
// #rrggbb (проще для <input type="color"> на фронте), в HA уходит как rgb_color: [r,g,b]
const hexToRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const rgbToHex = (rgb: number[]): string => `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('')}`
const HEX_RE = /^#[0-9a-f]{6}$/i

// Вид (подпись/значок/цвет) трёх плиток карточки — не сами команды: entity_id/сервис остаются как в ENTITY
// выше, редактируется только то, как плитка выглядит. Набор сущностей фиксирован (нет каталога команд, как
// у TV/MARANTZ/Выключателей), поэтому вместо отдельного списка кнопок — тот же общий settings.ts (как у
// layout.ts), ключ led.view: { [id]: {label, icon, color} }. Бегунки «Сегменты»/«Насыщенность» сюда не входят
const LED_VIEW_IDS = ['led-light', 'led-dark-scene', 'led-sensitivity', 'led-activate'] as const

// Вид единого блока «LED» на вкладке UNIVERSAL (2026-12-14): a — «Пульт» (кнопки слева, палитра и бегунки справа),
// b — «Кольцо» (круг оттенков, яркость в центре, как у Philips Hue), c — «Сцены» (крупные цветные плитки и толстые
// полосы-регуляторы, как у Govee). Не цифры: «1 2 3» в блоке уже заняты чувствительностью. null — не выбирали
export const LED_SKINS = ['a', 'b', 'c'] as const
export const LED_SKIN_KEY = 'led.skin'
export function readLedSkin(): string | null {
  const saved = getSetting<string | null>(LED_SKIN_KEY, null)
  return saved !== null && (LED_SKINS as readonly string[]).includes(saved) ? saved : null
}
type LedTileView = { label: string; icon: string; color: string }

export const ledDeps: { api?: LedServiceApi } = {}
// Не больше 5 команд в секунду на ленту — как у остальных выключателей панели
const limiter = createRateLimiter(5, 1000)

type OnOff = 'on' | 'off' | 'unavailable'
type LedView = {
  available: boolean
  light: { state: OnOff }
  darkScene: { state: OnOff }
  sensitivity: { current: string | null; options: string[] }
  segments: { value: number | null; min: number; max: number }
  saturation: { value: number | null; min: number; max: number }
  color: { hex: string | null }
  brightness: { value: number | null; min: number; max: number }
}

const onOff = (state: string | undefined): OnOff => (state === 'on' ? 'on' : state === 'off' ? 'off' : 'unavailable')
const numAttr = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

async function loadView(): Promise<LedView> {
  const empty: LedView = {
    available: false,
    light: { state: 'unavailable' },
    darkScene: { state: 'unavailable' },
    sensitivity: { current: null, options: SENSITIVITY_OPTIONS },
    segments: { value: null, min: 1, max: 14 },
    saturation: { value: null, min: 0, max: 100 },
    color: { hex: null },
    brightness: { value: null, min: 0, max: 100 },
  }
  if (!config.ha.token) return empty
  try {
    const states = await readLedStates({ url: config.ha.url, token: config.ha.token })
    const byId = new Map(states.map((s) => [s.entityId, s]))
    const light = byId.get(ENTITY.light)
    const sensitivity = byId.get(ENTITY.sensitivity)
    const segments = byId.get(ENTITY.segments)
    const saturation = byId.get(ENTITY.saturation)
    const darkScene = byId.get(ENTITY.darkScene)
    const rgb = Array.isArray(light?.attributes.rgb_color) ? (light.attributes.rgb_color as unknown[]) : null
    const brightness = light?.attributes.brightness
    return {
      available: true,
      light: { state: onOff(light?.state) },
      darkScene: { state: onOff(darkScene?.state) },
      sensitivity: {
        current: sensitivity && sensitivity.state !== 'unavailable' ? sensitivity.state : null,
        options: Array.isArray(sensitivity?.attributes.options) ? (sensitivity.attributes.options as unknown[]).filter((x): x is string => typeof x === 'string') : SENSITIVITY_OPTIONS,
      },
      segments: { value: segments ? numAttr(Number(segments.state), NaN) || null : null, min: numAttr(segments?.attributes.min, 1), max: numAttr(segments?.attributes.max, 14) },
      saturation: { value: saturation ? numAttr(Number(saturation.state), NaN) || null : null, min: numAttr(saturation?.attributes.min, 0), max: numAttr(saturation?.attributes.max, 100) },
      color: { hex: rgb && rgb.length === 3 && rgb.every((x) => typeof x === 'number') ? rgbToHex(rgb as number[]) : null },
      // HA отдаёт ATTR_BRIGHTNESS 0-255 — владельцу неудобно, фронт показывает и крутит 0-100 (%),
      // пересчёт в обе стороны только здесь, фронт о диапазоне 0-255 не знает вовсе. Math.min/max —
      // защита от любого выброса за 0-100 (например, если устройство когда-нибудь отдаст brightness
      // вне 0-255): владелец явно попросил «без исключений», отдаём наружу только валидный процент
      brightness: {
        value: typeof brightness === 'number' && Number.isFinite(brightness) ? Math.min(100, Math.max(0, Math.round((brightness / 255) * 100))) : null,
        min: 0,
        max: 100,
      },
    }
  } catch {
    return empty
  }
}

export async function ledRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth)

  app.get('/api/led/remote', async () => loadView())

  app.post<{ Body: { action?: unknown; value?: unknown } }>(
    '/api/led/remote/command',
    {
      schema: {
        body: {
          type: 'object',
          required: ['action'],
          additionalProperties: false,
          properties: {
            action: { type: 'string', enum: ['light', 'sensitivity', 'segments', 'saturation', 'dark_scene', 'color', 'brightness', 'activate'] },
            // brightness приходит в процентах (0-100), а не в сырой шкале HA (0-255) — см. ниже
            value: { type: ['string', 'number'], nullable: true },
          },
        },
      },
    },
    async (req, reply) => {
      const { action, value } = req.body
      const target = typeof action === 'string' ? action : 'unknown'
      const deny = (code: number, message: string, result: 'denied' | 'error' = 'denied') => {
        audit({ ip: req.clientIp, user: 'admin', action: 'led.command', target, details: { value, reason: message }, result })
        return reply.code(code).send({ message })
      }
      if (!config.ha.token) return deny(409, 'Токен Home Assistant не задан', 'error')
      if (!limiter.take()) return deny(429, 'Слишком часто: не больше 5 команд в секунду', 'error')

      let call: { domain: string; service: string; entityId: string; data?: Record<string, unknown> }
      if (action === 'light' && (value === 'on' || value === 'off')) call = { domain: 'light', service: `turn_${value}`, entityId: ENTITY.light }
      else if (action === 'sensitivity' && typeof value === 'string' && SENSITIVITY_OPTIONS.includes(value)) call = { domain: 'select', service: 'select_option', entityId: ENTITY.sensitivity, data: { option: value } }
      else if (action === 'segments' && typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 14) call = { domain: 'number', service: 'set_value', entityId: ENTITY.segments, data: { value } }
      else if (action === 'saturation' && typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100) call = { domain: 'number', service: 'set_value', entityId: ENTITY.saturation, data: { value } }
      else if (action === 'dark_scene' && (value === 'on' || value === 'off')) call = { domain: 'switch', service: `turn_${value}`, entityId: ENTITY.darkScene }
      else if (action === 'color' && typeof value === 'string' && HEX_RE.test(value)) call = { domain: 'light', service: 'turn_on', entityId: ENTITY.light, data: { rgb_color: hexToRgb(value) } }
      else if (action === 'brightness' && typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100)
        call = { domain: 'light', service: 'turn_on', entityId: ENTITY.light, data: { brightness: Math.round((value / 100) * 255) } }
      else if (action === 'activate') call = { domain: 'button', service: 'press', entityId: ENTITY.activate }
      else return deny(400, 'Недопустимое значение для этого действия')

      try {
        await (ledDeps.api ?? liveLedService)({ url: config.ha.url, token: config.ha.token, ...call })
        audit({ ip: req.clientIp, user: 'admin', action: 'led.command', target, details: { value, entity: call.entityId }, result: 'ok' })
        return await loadView()
      } catch (e) {
        const message = errText(e).split('\n')[0] || 'Ошибка Home Assistant'
        audit({ ip: req.clientIp, user: 'admin', action: 'led.command', target, details: { value, entity: call.entityId, error: message }, result: 'error' })
        return reply.code(e instanceof HaError && e.status === 'unavailable' ? 503 : 502).send({ message })
      }
    }
  )

  app.get('/api/led/remote/skin', async () => ({ skin: readLedSkin(), skins: LED_SKINS }))
  app.put<{ Body: { skin?: unknown } }>('/api/led/remote/skin', async (req, reply) => {
    const skin = req.body?.skin
    if (typeof skin !== 'string' || !(LED_SKINS as readonly string[]).includes(skin)) return reply.code(400).send({ message: 'Неизвестный вид блока LED', code: 'bad' })
    setSetting(LED_SKIN_KEY, skin)
    audit({ ip: req.clientIp, user: 'admin', action: 'led.skin', target: skin, result: 'ok' })
    return { skin, skins: LED_SKINS }
  })

  app.get('/api/led/remote/view', async () => getSetting<Record<string, LedTileView>>('led.view', {}))

  app.put<{ Params: { id: string }; Body: { label?: unknown; icon?: unknown; color?: unknown } }>(
    '/api/led/remote/view/:id',
    {
      schema: {
        body: {
          type: 'object',
          required: ['label', 'icon', 'color'],
          additionalProperties: false,
          properties: { label: { type: 'string' }, icon: { type: 'string' }, color: { type: 'string' } },
        },
      },
    },
    async (req, reply) => {
      const { id } = req.params
      if (!(LED_VIEW_IDS as readonly string[]).includes(id)) return reply.code(400).send({ message: 'Неизвестная плитка' })
      const label = typeof req.body.label === 'string' ? req.body.label.trim() : ''
      if (label.length < 1 || label.length > 40) return reply.code(400).send({ message: 'Подпись: от 1 до 40 символов' })
      const icon = req.body.icon
      if (typeof icon !== 'string' || !(SCENE_ICONS as readonly string[]).includes(icon)) return reply.code(400).send({ message: 'Неизвестный значок' })
      const color = req.body.color
      if (typeof color !== 'string' || !(SCENE_COLORS as readonly string[]).includes(color)) return reply.code(400).send({ message: 'Неизвестный цвет' })
      const view = getSetting<Record<string, LedTileView>>('led.view', {})
      view[id] = { label, icon, color }
      setSetting('led.view', view)
      audit({ ip: req.clientIp, user: 'admin', action: 'led.view', target: id, details: { label, icon, color }, result: 'ok' })
      return view
    }
  )
}
