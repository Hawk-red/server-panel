import type { FastifyInstance } from 'fastify'
import { audit } from '../audit.js'
import { requireAuth } from '../auth.js'
import { getSetting, setSetting } from '../settings.js'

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
}
