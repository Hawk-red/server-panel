import type { FastifyInstance } from 'fastify'
import { audit } from '../audit.js'
import { requireAuth } from '../auth.js'
import { getSetting, setSetting } from '../settings.js'
import { SCENE_COLORS } from '../services/smarthomeScenes.js'

// Порядок блоков страниц (перетаскивание в интерфейсе). Общий для всех устройств: хранится в настройках панели
// ключом layout.<страница> как список id блоков. Неизвестные id при отображении игнорируются, новые блоки встают в конец.
const PAGE_RE = /^[a-z0-9-]{1,30}$/

// Сетка блоков страницы (режим «Изменить»: перетаскивание и размер). Ключ grid.<страница>, отдельно от layout.<страница>
// (тот остаётся как был и служит исходным порядком, пока сетку не сохраняли). Три варианта по ширине содержимого:
// wide — 12 колонок (iPad ландшафт, десктоп), mid — 8 (iPad портрет, развёрнутое меню), narrow — одна колонка, только порядок.
// x/w — в колонках, y/h — в логических рядах (высота ряда — по содержимому). Пустое значение — сброс к раскладке по умолчанию.
export const GRID_COLS = { wide: 12, mid: 8 } as const
export const GRID_MAX_ROWS = 200
export const GRID_MAX_H = 12
export type GridItem = { id: string; x: number; y: number; w: number; h: number }
export type GridLayout = { v: 1; wide?: GridItem[]; mid?: GridItem[]; narrow?: string[] }

const ID = { type: 'string', pattern: '^[a-z0-9-]{1,40}$' }
const ITEM = {
  type: 'object',
  required: ['id', 'x', 'y', 'w', 'h'],
  additionalProperties: false,
  properties: {
    id: ID,
    x: { type: 'integer', minimum: 0, maximum: 11 },
    y: { type: 'integer', minimum: 0, maximum: GRID_MAX_ROWS - 1 },
    w: { type: 'integer', minimum: 1, maximum: 12 },
    h: { type: 'integer', minimum: 1, maximum: GRID_MAX_H },
  },
}
const ITEMS = { type: 'array', maxItems: 30, items: ITEM }

/** Проверки, которые не выразить схемой: блок в пределах колонок, id не повторяются, блоки не перекрываются */
export function gridProblem(g: GridLayout): string | null {
  for (const bp of ['wide', 'mid'] as const) {
    const items = g[bp]
    if (!items) continue
    if (new Set(items.map((i) => i.id)).size !== items.length) return `${bp}: повтор блока`
    for (const i of items) if (i.x + i.w > GRID_COLS[bp]) return `${bp}: блок ${i.id} шире сетки`
    for (let a = 0; a < items.length; a++)
      for (let b = a + 1; b < items.length; b++) {
        const p = items[a], q = items[b]
        if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) return `${bp}: блоки ${p.id} и ${q.id} перекрываются`
      }
  }
  if (g.narrow && new Set(g.narrow).size !== g.narrow.length) return 'narrow: повтор блока'
  return null
}

export const isEmptyGrid = (g: GridLayout) => !g.wide?.length && !g.mid?.length && !g.narrow?.length

// Раскладка вкладок «Пульта» (/api/pad/:page, ключ pad.<страница>): блоки с элементами, лоток «Скрытые», вид элементов
// (подпись, цвет, размер) и место блоков на трёх вариантах ширины. Ряд — настоящей высоты (PAD_ROW во фронтенде),
// поэтому рядов больше, чем у grid.<страница>. Интерфейс шлёт всё целиком по отпусканию; { v: 1 } — сброс страницы.
// Команды элементов здесь не хранятся: только раскладка и вид (команды — в своих настройках, например universal.remote.*).
export const PAD_COLS = { wide: 12, mid: 8 } as const
export const PAD_MAX_H = 40
const PAD_ID = { type: 'string', pattern: '^[a-z0-9][a-z0-9._-]{0,59}$' }
const PAD_PLACE = {
  type: 'object',
  required: ['id', 'x', 'y', 'w', 'h'],
  additionalProperties: false,
  properties: {
    id: ID,
    x: { type: 'integer', minimum: 0, maximum: 11 },
    y: { type: 'integer', minimum: 0, maximum: GRID_MAX_ROWS - 1 },
    w: { type: 'integer', minimum: 1, maximum: 12 },
    h: { type: 'integer', minimum: 1, maximum: PAD_MAX_H },
  },
}
const PAD_PLACES = { type: 'array', maxItems: 40, items: PAD_PLACE }
const PAD_BLOCK = {
  type: 'object',
  required: ['id', 'title', 'items', 'cols', 'cell'],
  additionalProperties: false,
  properties: {
    id: ID,
    title: { type: 'string', minLength: 1, maxLength: 40 },
    items: { type: 'array', maxItems: 80, items: PAD_ID },
    cols: { type: 'integer', minimum: 1, maximum: 8 },
    cell: { type: 'integer', minimum: 28, maximum: 160 },
  },
}
const PAD_LOOK = {
  type: 'object',
  additionalProperties: false,
  properties: {
    label: { type: 'string', minLength: 1, maxLength: 40 },
    color: { type: 'string', enum: [...SCENE_COLORS] },
    size: {
      type: 'object',
      required: ['w', 'h'],
      additionalProperties: false,
      properties: { w: { type: 'integer', minimum: 0, maximum: 8 }, h: { type: 'integer', minimum: 0, maximum: 6 } },
    },
  },
}
export type PadPlace = GridItem
export type PadState = {
  v: 1
  blocks?: { id: string; title: string; items: string[]; cols: number; cell: number }[]
  gone?: string[]
  hidden?: string[]
  look?: Record<string, { label?: string; color?: string; size?: { w: number; h: number } }>
  wide?: PadPlace[]
  mid?: PadPlace[]
  narrow?: string[]
}

/** Вкладка UNIVERSAL до 2026-12-14 хранила два блока LED («LED лента» led с плитками и «LED цвет» ledc). С единым
 *  блоком LED и новой раскладкой (TV и MARANTZ рядом, «Выключатели» полосой, LED под ними) старое расположение не
 *  годится: переводим один раз — расположение и размеры блоков по умолчанию, остальное владельца (скрытые плитки,
 *  подписи, цвета, состав и названия блоков, свои блоки) как было. Старое значение — в резерв UNIVERSAL_PAD_BACKUP. */
export const UNIVERSAL_PAD_BACKUP = 'pad.universal.bak-20261214'
const UNIVERSAL_DEFAULT_GEOMETRY: Record<string, { cols: number; cell: number }> = { tv: { cols: 4, cell: 96 }, rx: { cols: 4, cell: 96 }, sw: { cols: 4, cell: 96 } }
const OLD_LED = new Set(['led', 'ledc'])
const OLD_LED_ITEMS = new Set(['led.sens', 'led.colors', 'led.bri'])
export function migrateUniversalPad(p: PadState): PadState | null {
  // старые элементы, которых нет в новом блоке LED (с 2026-12-14, вторая правка, его кнопки снова элементы движка: led.light, led.mid…)
  const old = !!p.blocks?.some((b) => b.id === 'ledc' || (b.id === 'led' && b.items.some((i) => OLD_LED_ITEMS.has(i))))
  if (!old && !p.wide?.some((g) => g.id === 'ledc') && !p.mid?.some((g) => g.id === 'ledc')) return null
  const out: PadState = { v: 1 }
  if (p.blocks) out.blocks = p.blocks.filter((b) => !OLD_LED.has(b.id)).map((b) => ({ ...b, ...(UNIVERSAL_DEFAULT_GEOMETRY[b.id] ?? {}) }))
  const gone = p.gone?.filter((id) => !OLD_LED.has(id))
  if (gone?.length) out.gone = gone
  const hidden = p.hidden?.filter((id) => !id.startsWith('led.'))
  if (hidden) out.hidden = hidden
  if (p.look) out.look = Object.fromEntries(Object.entries(p.look).filter(([id]) => !id.startsWith('led.')))
  return out
}

/** UNIVERSAL, вторая правка 2026-12-14: LED и «Громкость» были блоками-виджетами (один элемент led.block / volume на весь
 *  блок), теперь их кнопки — элементы движка (двигаются, прячутся, меняют размер), «Выключатели» — квадраты. Сохранённое
 *  с виджетами переводим один раз: места блоков — по умолчанию (новая раскладка без пустот), виджеты убираем из блоков
 *  (новые элементы встанут туда сами), остальное владельца — как было. Старое — в резерв UNIVERSAL_WIDGETS_BACKUP. */
export const UNIVERSAL_WIDGETS_BACKUP = 'pad.universal.bak-20261214-2'
export function migrateUniversalWidgets(p: PadState): PadState | null {
  const widget = (b: { id: string; items: string[] }) => (b.id === 'led' && b.items.includes('led.block')) || (b.id === 'volume' && b.items.includes('volume'))
  if (!p.blocks?.some(widget)) return null
  const out: PadState = { v: 1 }
  out.blocks = p.blocks.map((b) => ({ ...b, items: b.items.filter((i) => i !== 'led.block' && i !== 'volume'), ...(UNIVERSAL_DEFAULT_GEOMETRY[b.id] ?? {}) }))
  if (p.gone?.length) out.gone = p.gone
  if (p.hidden) out.hidden = p.hidden
  if (p.look) out.look = p.look
  return out
}

/** MARANTZ (2026-12-14): «Другие режимы» слиты с «Режимом звука» в один блок, «Задержка звука» переехала в «Звук», кнопки
 *  у крестовины и режимы — квадратные плитки. Старую сохранённую pad.marantz переводим один раз: режимы из «Других
 *  режимов» — в конец «Режима звука», задержка — в «Звук», места блоков и размеры перестроенных элементов — по умолчанию;
 *  подписи, цвета, состав, свои блоки и скрытое — как было. Старое значение — в резерв MARANTZ_PAD_BACKUP. */
export const MARANTZ_PAD_BACKUP = 'pad.marantz.bak-20261214'
const MARANTZ_DEFAULT_GEOMETRY: Record<string, { cols: number; cell: number }> = {
  inputs: { cols: 4, cell: 96 },
  modes: { cols: 8, cell: 96 },
  nav: { cols: 4, cell: 80 },
  fine: { cols: 2, cell: 48 },
  quick: { cols: 1, cell: 120 },
  sound: { cols: 3, cell: 80 },
}
const MARANTZ_RESIZED = (id: string) => id.startsWith('ms.') || id.startsWith('nav.') || id.startsWith('q.') || id.startsWith('snd.') || id.startsWith('ft.')
export function migrateMarantzPad(p: PadState): PadState | null {
  const old =
    !!p.blocks?.some((b) => b.id === 'modes2' || (b.id !== 'sound' && b.items.includes('ft.delay'))) ||
    !!p.wide?.some((g) => g.id === 'modes2') ||
    !!p.mid?.some((g) => g.id === 'modes2') ||
    !!p.gone?.includes('modes2')
  if (!old) return null
  const out: PadState = { v: 1 }
  if (p.blocks) {
    const extra = p.blocks.find((b) => b.id === 'modes2')?.items ?? []
    let blocks = p.blocks.filter((b) => b.id !== 'modes2').map((b) => ({ ...b, items: b.items.filter((i) => i !== 'ft.delay') }))
    const modes = blocks.find((b) => b.id === 'modes')
    if (modes) modes.items = [...modes.items, ...extra.filter((i) => !modes.items.includes(i))]
    else if (extra.length) blocks = [...blocks, { id: 'modes', title: 'Режим звука', items: extra, cols: 8, cell: 96 }]
    const hadDelay = p.blocks.some((b) => b.items.includes('ft.delay'))
    const sound = blocks.find((b) => b.id === 'sound')
    if (hadDelay && sound) sound.items = [...sound.items, 'ft.delay']
    out.blocks = blocks.map((b) => ({ ...b, ...(MARANTZ_DEFAULT_GEOMETRY[b.id] ?? {}) }))
  }
  const gone = p.gone?.filter((id) => id !== 'modes2')
  if (gone?.length) out.gone = gone
  if (p.hidden) out.hidden = p.hidden
  if (p.look)
    out.look = Object.fromEntries(
      Object.entries(p.look)
        .map(([id, l]) => {
          if (!MARANTZ_RESIZED(id) || !l.size) return [id, l] as const
          const { size: _size, ...rest } = l
          return [id, rest] as const
        })
        .filter(([, l]) => Object.keys(l).length > 0),
    )
  return out
}

/** MARANTZ, третья правка 2026-12-14: в «Меню» нет строки статуса с питанием (nav.status), «Режим звука» по умолчанию —
 *  восемь режимов владельца, остальные режимы NR1604 (MARANTZ_HIDDEN_MODES) — в «Скрытых», «Быстрый выбор» компактный.
 *  Сохранённое до этого (в нём ещё есть nav.status; или только места блоков без состава) переводим один раз: nav.status
 *  убираем, режимы из списка, стоящие в «Режиме звука», — в «Скрытые» (поставленные владельцем в другие блоки — где были),
 *  места блоков и размеры элементов «Меню» и «Быстрого выбора» — по умолчанию; подписи, цвета, названия, свои блоки и
 *  скрытое — как было. Старое — в резерв MARANTZ_PAD_BACKUP_3. */
export const MARANTZ_PAD_BACKUP_3 = 'pad.marantz.bak-20261214-2'
/** id элементов-режимов, скрытых по умолчанию (как HIDDEN_MODES в frontend/src/lib/receiver-modes.ts; сверяет тест) */
export const MARANTZ_HIDDEN_MODES = [
  'ms.movie', 'ms.music', 'ms.game',
  'ms.dolby-pl2-c', 'ms.dolby-pl2-m', 'ms.dolby-pl2-g', 'ms.dolby-pl2x-c', 'ms.dolby-pl2x-m', 'ms.dolby-pl2x-g', 'ms.dolby-pl2z-h',
  'ms.dts-neo-6-c', 'ms.dts-neo-6-m', 'ms.multi-ch-in',
]
export function migrateMarantzPad3(p: PadState): PadState | null {
  const status = !!p.blocks?.some((b) => b.items.includes('nav.status')) || !!p.hidden?.includes('nav.status')
  if (!status && (p.blocks || (!p.wide && !p.mid))) return null
  const out: PadState = { v: 1 }
  const elsewhere = new Set((p.blocks ?? []).filter((b) => b.id !== 'modes').flatMap((b) => b.items))
  const toHide = MARANTZ_HIDDEN_MODES.filter((id) => !elsewhere.has(id))
  if (p.blocks)
    out.blocks = p.blocks.map((b) => ({
      ...b,
      items: b.items.filter((i) => i !== 'nav.status' && !(b.id === 'modes' && toHide.includes(i))),
      ...(b.id === 'quick' ? { cell: 72 } : {}),
    }))
  if (p.gone?.length) out.gone = p.gone
  if (p.blocks || p.hidden) {
    const hidden = (p.hidden ?? []).filter((id) => id !== 'nav.status')
    out.hidden = [...hidden, ...toHide.filter((id) => !hidden.includes(id))]
  }
  if (p.look)
    out.look = Object.fromEntries(
      Object.entries(p.look)
        .filter(([id]) => id !== 'nav.status')
        .map(([id, l]) => {
          if (!(id.startsWith('nav.') || id.startsWith('q.')) || !l.size) return [id, l] as const
          const { size: _size, ...rest } = l
          return [id, rest] as const
        })
        .filter(([, l]) => Object.keys(l).length > 0),
    )
  return out
}

/** Разовые переводы сохранённого при чтении (по порядку), у каждого свой резерв */
const PAD_MIGRATIONS: Record<string, { run: (p: PadState) => PadState | null; backup: string }[]> = {
  universal: [
    { run: migrateUniversalPad, backup: UNIVERSAL_PAD_BACKUP },
    { run: migrateUniversalWidgets, backup: UNIVERSAL_WIDGETS_BACKUP },
  ],
  marantz: [
    { run: migrateMarantzPad, backup: MARANTZ_PAD_BACKUP },
    { run: migrateMarantzPad3, backup: MARANTZ_PAD_BACKUP_3 },
  ],
}

/** Проверки сверх схемы: блоки в пределах сетки и без перекрытий, блок и элемент встречаются один раз */
export function padProblem(p: PadState): string | null {
  for (const bp of ['wide', 'mid'] as const) {
    const items = p[bp]
    if (!items) continue
    if (new Set(items.map((i) => i.id)).size !== items.length) return `${bp}: повтор блока`
    for (const i of items) if (i.x + i.w > PAD_COLS[bp]) return `${bp}: блок ${i.id} шире сетки`
    for (let a = 0; a < items.length; a++)
      for (let b = a + 1; b < items.length; b++) {
        const x = items[a], y = items[b]
        if (x.x < y.x + y.w && y.x < x.x + x.w && x.y < y.y + y.h && y.y < x.y + x.h) return `${bp}: блоки ${x.id} и ${y.id} перекрываются`
      }
  }
  if (p.blocks && new Set(p.blocks.map((b) => b.id)).size !== p.blocks.length) return 'повтор блока'
  const all = [...(p.blocks ?? []).flatMap((b) => b.items), ...(p.hidden ?? [])]
  if (new Set(all).size !== all.length) return 'элемент встречается дважды'
  if (Object.keys(p.look ?? {}).length > 200) return 'слишком много элементов'
  if (p.narrow && new Set(p.narrow).size !== p.narrow.length) return 'narrow: повтор блока'
  return null
}
export const isEmptyPad = (p: PadState) => !p.blocks && !p.hidden?.length && !Object.keys(p.look ?? {}).length && !p.wide?.length && !p.mid?.length && !p.narrow?.length && !p.gone?.length

// Боковое меню по группам (/api/nav-menu, ключ nav.menu): группы с названием и порядком разделов, скрытые разделы
// (папка «Ещё»). Названия групп — любым текстом (поэтому не layout.sidebar, там только латинские id). Пока не
// сохраняли — null: интерфейс переносит прежний layout.sidebar (рейка/«Ещё»); { v: 2 } без групп — вид по умолчанию.
export const NAV_MAX_GROUPS = 12
export type NavMenu = { v: 2; groups?: { id: string; title: string; items: string[] }[]; hidden?: string[] }
const NAV_GROUP = {
  type: 'object',
  required: ['id', 'title', 'items'],
  additionalProperties: false,
  properties: {
    id: ID,
    title: { type: 'string', minLength: 1, maxLength: 40, pattern: '^[^\\u0000-\\u001f<>]+$' },
    items: { type: 'array', maxItems: 60, items: ID },
  },
}
export function navProblem(m: NavMenu): string | null {
  const groups = m.groups ?? []
  if (new Set(groups.map((g) => g.id)).size !== groups.length) return 'повтор группы'
  const all = [...groups.flatMap((g) => g.items), ...(m.hidden ?? [])]
  if (new Set(all).size !== all.length) return 'раздел встречается дважды'
  if (all.length > 60) return 'слишком много разделов'
  return null
}

export async function layoutRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth)

  app.get<{ Params: { page: string } }>('/api/layout/:page', async (req, reply) => {
    if (!PAGE_RE.test(req.params.page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
    return { order: getSetting<string[]>(`layout.${req.params.page}`, []) }
  })

  // Пустой список — сброс к порядку по умолчанию
  app.put<{ Params: { page: string }; Body: { order: string[] } }>(
    '/api/layout/:page',
    {
      schema: {
        body: {
          type: 'object',
          required: ['order'],
          properties: { order: { type: 'array', maxItems: 60, items: { type: 'string', pattern: '^[a-z0-9-]{1,40}$' } } },
          additionalProperties: false,
        },
      },
    },
    async (req, reply) => {
      if (!PAGE_RE.test(req.params.page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
      setSetting(`layout.${req.params.page}`, req.body.order)
      audit({ ip: req.clientIp, user: 'admin', action: 'settings.layout', target: req.params.page, details: { blocks: req.body.order.length }, result: 'ok' })
      return { order: req.body.order }
    }
  )

  app.get<{ Params: { page: string } }>('/api/grid/:page', async (req, reply) => {
    if (!PAGE_RE.test(req.params.page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
    return { grid: getSetting<GridLayout | null>(`grid.${req.params.page}`, null) }
  })

  // Сохраняется целиком (интерфейс шлёт всю раскладку по отпусканию блока); без wide/mid/narrow — сброс
  app.put<{ Params: { page: string }; Body: GridLayout }>(
    '/api/grid/:page',
    {
      schema: {
        body: {
          type: 'object',
          required: ['v'],
          additionalProperties: false,
          properties: { v: { const: 1 }, wide: ITEMS, mid: ITEMS, narrow: { type: 'array', maxItems: 30, items: ID } },
        },
      },
    },
    async (req, reply) => {
      const page = req.params.page
      if (!PAGE_RE.test(page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
      const problem = gridProblem(req.body)
      if (problem) {
        audit({ ip: req.clientIp, user: 'admin', action: 'settings.grid', target: page, details: { problem }, result: 'error' })
        return reply.code(400).send({ message: `Раскладка не сохранена: ${problem}` })
      }
      const grid: GridLayout | null = isEmptyGrid(req.body) ? null : req.body
      setSetting(`grid.${page}`, grid)
      audit({
        ip: req.clientIp,
        user: 'admin',
        action: 'settings.grid',
        target: page,
        details: grid ? { wide: grid.wide?.length ?? 0, mid: grid.mid?.length ?? 0, narrow: grid.narrow?.length ?? 0 } : { reset: true },
        result: 'ok',
      })
      return { grid }
    }
  )

  app.get<{ Params: { page: string } }>('/api/pad/:page', async (req, reply) => {
    if (!PAGE_RE.test(req.params.page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
    const pad = getSetting<PadState | null>(`pad.${req.params.page}`, null)
    const migs = PAD_MIGRATIONS[req.params.page] ?? []
    let cur = pad
    for (const mig of cur ? migs : []) {
      const next = mig.run(cur as PadState)
      if (!next) continue
      // резерв — только первый раз (повторный перевод не затирает исходник владельца)
      if (getSetting<PadState | null>(mig.backup, null) === null) setSetting(mig.backup, cur)
      setSetting(`pad.${req.params.page}`, next)
      audit({ ip: req.clientIp, user: 'admin', action: 'settings.pad', target: req.params.page, details: { migrate: '2026-12-14', backup: mig.backup }, result: 'ok' })
      cur = next
    }
    return { pad: cur }
  })

  app.put<{ Params: { page: string }; Body: PadState }>(
    '/api/pad/:page',
    {
      bodyLimit: 128 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['v'],
          additionalProperties: false,
          properties: {
            v: { const: 1 },
            blocks: { type: 'array', maxItems: 40, items: PAD_BLOCK },
            gone: { type: 'array', maxItems: 40, items: ID },
            hidden: { type: 'array', maxItems: 200, items: PAD_ID },
            look: { type: 'object', propertyNames: PAD_ID, additionalProperties: PAD_LOOK },
            wide: PAD_PLACES,
            mid: PAD_PLACES,
            narrow: { type: 'array', maxItems: 40, items: ID },
          },
        },
      },
    },
    async (req, reply) => {
      const page = req.params.page
      if (!PAGE_RE.test(page)) return reply.code(400).send({ message: 'некорректное имя страницы' })
      const problem = padProblem(req.body)
      if (problem) {
        audit({ ip: req.clientIp, user: 'admin', action: 'settings.pad', target: page, details: { problem }, result: 'error' })
        return reply.code(400).send({ message: `Раскладка не сохранена: ${problem}` })
      }
      const pad: PadState | null = isEmptyPad(req.body) ? null : req.body
      setSetting(`pad.${page}`, pad)
      audit({
        ip: req.clientIp,
        user: 'admin',
        action: 'settings.pad',
        target: page,
        details: pad ? { blocks: pad.blocks?.length ?? 0, hidden: pad.hidden?.length ?? 0 } : { reset: true },
        result: 'ok',
      })
      return { pad }
    }
  )

  app.get('/api/nav-menu', async () => ({ menu: getSetting<NavMenu | null>('nav.menu', null) }))

  app.put<{ Body: NavMenu }>(
    '/api/nav-menu',
    {
      bodyLimit: 32 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['v'],
          additionalProperties: false,
          properties: {
            v: { const: 2 },
            groups: { type: 'array', maxItems: NAV_MAX_GROUPS, items: NAV_GROUP },
            hidden: { type: 'array', maxItems: 60, items: ID },
          },
        },
      },
    },
    async (req, reply) => {
      const problem = navProblem(req.body)
      if (problem) {
        audit({ ip: req.clientIp, user: 'admin', action: 'settings.nav', target: 'sidebar', details: { problem }, result: 'error' })
        return reply.code(400).send({ message: `Меню не сохранено: ${problem}` })
      }
      // { v: 2 } без групп — вид по умолчанию (и прежний layout.sidebar больше не переносится)
      const menu: NavMenu = req.body.groups?.length ? { v: 2, groups: req.body.groups, hidden: req.body.hidden ?? [] } : { v: 2 }
      setSetting('nav.menu', menu)
      audit({ ip: req.clientIp, user: 'admin', action: 'settings.nav', target: 'sidebar', details: { groups: menu.groups?.length ?? 0, hidden: menu.hidden?.length ?? 0 }, result: 'ok' })
      return { menu }
    }
  )
}
