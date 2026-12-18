// Название и цвет кнопок пультов — один общий механизм для всех экранов «Пульта» (2026-12-17, первым — UNIVERSAL):
// долгое нажатие на кнопку открывает редактор, выбор хранится на сервере (settings.ts, ключ buttons.look.<страница>),
// поэтому одинаков на всех устройствах. Хранится только то, что владелец поменял: { [id кнопки]: { label?, color?, icon? } };
// команды кнопок здесь не меняются. Цвет — HEX из палитры редактора (BUTTON_LOOK_PALETTE, как в макете владельца),
// значок — имя из BUTTON_ICONS (с 2026-12-18, макет SAMSUNG; фронтенд сопоставляет имена со значками lucide, lib/button-icons.ts).
import type { FastifyInstance } from 'fastify'
import { audit } from '../audit.js'
import { requireAuth } from '../auth.js'
import { getSetting, setSetting } from '../settings.js'

export const BUTTON_LOOK_PALETTE = ['#22c55e', '#16a34a', '#0ea5c6', '#3b5bfd', '#475569', '#9333ea', '#c026d3', '#ef4444', '#f97316', '#eab308'] as const
/** Имена значков редактора — тот же список во фронтенде (lib/button-icons.ts, тест сверяет) */
export const BUTTON_ICONS = [
  'power', 'input', 'eject', 'home', 'back', 'gear', 'menu', 'list', 'info', 'exit', 'grid', 'film', 'video', 'play-circle',
  'globe', 'mic', 'cc', 'lang', 'pic', 'spk', 'mute', 'aspect', 'pad', 'sun', 'moon', 'clock', 'tools', 'book', 'laptop',
  'phone', 'star', 'tv', 'monitor', 'guide', 'hash', 'rew', 'play', 'pause', 'ff', 'stop', 'prev', 'next', 'music', 'bulb',
] as const
export const isButtonIcon = (v: unknown): v is string => typeof v === 'string' && (BUTTON_ICONS as readonly string[]).includes(v)
export type ButtonLook = { label?: string; color?: string; icon?: string }
export type ButtonLooks = Record<string, ButtonLook>

const PAGE_RE = /^[a-z0-9-]{1,30}$/
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,59}$/
export const LABEL_MAX = 24
const MAX_BUTTONS = 200
const keyOf = (page: string) => `buttons.look.${page}`

/** Подпись: без управляющих символов и угловых скобок, 1…24 символа после обрезки пробелов */
export function cleanLabel(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!s || [...s].length > LABEL_MAX || /[\u0000-\u001f<>]/.test(s)) return null
  return s
}
export const isPaletteColor = (v: unknown): v is string => typeof v === 'string' && (BUTTON_LOOK_PALETTE as readonly string[]).includes(v)

/** Сохранённое — только корректные записи (испорченное в базе не ломает экран) */
export function readLooks(page: string): ButtonLooks {
  const raw = getSetting<unknown>(keyOf(page), {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: ButtonLooks = {}
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ID_RE.test(id) || !v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const look: ButtonLook = {}
    const label = cleanLabel(o.label)
    if (label) look.label = label
    if (isPaletteColor(o.color)) look.color = o.color
    if (isButtonIcon(o.icon)) look.icon = o.icon
    if (look.label || look.color || look.icon) out[id] = look
  }
  return out
}

export async function buttonLookRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth)

  app.get<{ Params: { page: string } }>('/api/button-looks/:page', async (req, reply) => {
    if (!PAGE_RE.test(req.params.page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
    return { looks: readLooks(req.params.page), palette: BUTTON_LOOK_PALETTE, icons: BUTTON_ICONS }
  })

  // Одна кнопка: label/color/icon — новое значение, null — вернуть исходное (поле удаляется)
  app.put<{ Params: { page: string; id: string }; Body: { label?: unknown; color?: unknown; icon?: unknown } }>(
    '/api/button-looks/:page/:id',
    { schema: { body: { type: 'object', additionalProperties: false, properties: { label: {}, color: {}, icon: {} } } } },
    async (req, reply) => {
      const { page, id } = req.params
      if (!PAGE_RE.test(page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
      if (!ID_RE.test(id)) return reply.code(400).send({ message: 'некорректный id кнопки' })
      const body = req.body ?? {}
      if (body.label === undefined && body.color === undefined && body.icon === undefined) return reply.code(400).send({ message: 'нечего сохранять' })
      const label = body.label === null || body.label === undefined ? body.label : cleanLabel(body.label)
      if (label === null && body.label !== null) return reply.code(400).send({ message: `Название — от 1 до ${LABEL_MAX} символов`, field: 'label' })
      if (body.color !== undefined && body.color !== null && !isPaletteColor(body.color)) return reply.code(400).send({ message: 'Цвет не из палитры', field: 'color' })
      if (body.icon !== undefined && body.icon !== null && !isButtonIcon(body.icon)) return reply.code(400).send({ message: 'Такого значка нет', field: 'icon' })
      const looks = readLooks(page)
      const next: ButtonLook = { ...looks[id] }
      if (body.label === null) delete next.label
      else if (typeof label === 'string') next.label = label
      if (body.color === null) delete next.color
      else if (typeof body.color === 'string') next.color = body.color
      if (body.icon === null) delete next.icon
      else if (typeof body.icon === 'string') next.icon = body.icon
      if (next.label || next.color || next.icon) looks[id] = next
      else delete looks[id]
      if (Object.keys(looks).length > MAX_BUTTONS) return reply.code(400).send({ message: 'слишком много кнопок' })
      setSetting(keyOf(page), looks)
      audit({ ip: req.clientIp, user: 'admin', action: 'settings.button-look', target: `${page}/${id}`, details: { label: next.label ?? null, color: next.color ?? null, icon: next.icon ?? null }, result: 'ok' })
      return { looks, palette: BUTTON_LOOK_PALETTE, icons: BUTTON_ICONS }
    },
  )
}
