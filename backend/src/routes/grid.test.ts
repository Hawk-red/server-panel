// Сетка блоков страницы (/api/grid/:page): схема и проверки, сохранение, сброс пустым значением, журнал.
// Старый порядок layout.<страница> не трогается. Отдельная временная база.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-grid-'))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { db } = await import('../db.js')
const { layoutRoutes, gridProblem } = await import('./layout.js')
const { SESSION_COOKIE } = await import('../auth.js')
const { getSetting, setSetting } = await import('../settings.js')

const app = Fastify()
await app.register(cookie)
app.decorateRequest('clientIp', '')
app.addHook('onRequest', async (req) => void (req.clientIp = '127.0.0.1'))
await app.register(layoutRoutes)
const SID = 'test-session'
const now = Date.now()
db.prepare('INSERT INTO sessions (id_hash, created_at, expires_at, last_seen, ip, user_agent, source, second_factor) VALUES (?,?,?,?,?,?,?,?)').run(
  createHash('sha256').update(SID).digest('hex'), now, now + 3_600_000, now, '127.0.0.1', 't', 'external', 1,
)
after(() => app.close())

const put = (page: string, payload: unknown) => app.inject({ method: 'PUT', url: `/api/grid/${page}`, cookies: { [SESSION_COOKIE]: SID }, payload: payload as object })
const get = (page: string) => app.inject({ method: 'GET', url: `/api/grid/${page}`, cookies: { [SESSION_COOKIE]: SID } })
const audits = () => db.prepare("SELECT target, result, details FROM audit_log WHERE action = 'settings.grid' ORDER BY id").all() as { target: string; result: string; details: string }[]

const WIDE = [
  { id: 'inputs', x: 0, y: 0, w: 4, h: 2 },
  { id: 'modes', x: 4, y: 0, w: 4, h: 1 },
  { id: 'fine', x: 4, y: 2, w: 8, h: 1 },
]

describe('/api/grid/:page', () => {
  it('без входа — 401, и ничего не пишется', async () => {
    const r = await app.inject({ method: 'PUT', url: '/api/grid/marantz', payload: { v: 1, wide: WIDE } })
    assert.equal(r.statusCode, 401)
    assert.equal(getSetting('grid.marantz', 'нет'), 'нет')
  })
  it('пока не сохраняли — null', async () => {
    assert.deepEqual((await get('marantz')).json(), { grid: null })
  })
  it('сохраняет и отдаёт раскладку, в журнале — число блоков; layout.marantz не трогается', async () => {
    setSetting('layout.marantz', ['nav', 'inputs'])
    const g = { v: 1, wide: WIDE, mid: [{ id: 'inputs', x: 0, y: 0, w: 4, h: 1 }], narrow: ['nav', 'inputs'] }
    const r = await put('marantz', g)
    assert.equal(r.statusCode, 200)
    assert.deepEqual((await get('marantz')).json(), { grid: g })
    assert.deepEqual(getSetting('layout.marantz', []), ['nav', 'inputs'])
    const a = audits().at(-1)!
    assert.equal(a.target, 'marantz')
    assert.equal(a.result, 'ok')
    assert.deepEqual(JSON.parse(a.details), { wide: 3, mid: 1, narrow: 2 })
  })
  it('пустое значение — сброс (null), в журнале reset', async () => {
    const r = await put('marantz', { v: 1 })
    assert.equal(r.statusCode, 200)
    assert.deepEqual((await get('marantz')).json(), { grid: null })
    assert.deepEqual(JSON.parse(audits().at(-1)!.details), { reset: true })
    assert.equal((await put('marantz', { v: 1, wide: [], narrow: [] })).statusCode, 200)
    assert.deepEqual((await get('marantz')).json(), { grid: null })
  })
  it('мусор отклоняется схемой (400): версия, лишние поля, дробные/отрицательные, длинный id, имя страницы', async () => {
    for (const bad of [
      { v: 2, wide: WIDE },
      { v: 1, wide: [{ id: 'a', x: 0.5, y: 0, w: 4, h: 1 }] },
      { v: 1, wide: [{ id: 'a', x: -1, y: 0, w: 4, h: 1 }] },
      { v: 1, wide: [{ id: 'a', x: 0, y: 0, w: 13, h: 1 }] },
      { v: 1, wide: [{ id: 'a', x: 0, y: 0, w: 4, h: 13 }] },
      { v: 1, wide: [{ id: 'A_B', x: 0, y: 0, w: 4, h: 1 }] },
      { v: 1, wide: [{ id: 'a', x: 0, y: 0, w: 4 }] },
      { v: 1, narrow: ['a'.repeat(41)] },
    ])
      assert.equal((await put('marantz', bad)).statusCode, 400, JSON.stringify(bad))
    assert.equal((await put('Bad_Page', { v: 1 })).statusCode, 400)
    assert.equal((await get('Bad_Page')).statusCode, 400)
  })
  it('лишние поля сервер отбрасывает (не сохраняет)', async () => {
    assert.equal((await put('marantz', { v: 1, wide: WIDE, extra: 1 })).statusCode, 200)
    assert.deepEqual((await get('marantz')).json(), { grid: { v: 1, wide: WIDE } })
  })
  it('шире сетки, повтор и перекрытие — 400 с объяснением и записью в журнале, сохранённое не меняется', async () => {
    await put('marantz', { v: 1, wide: WIDE })
    for (const [bad, text] of [
      [{ v: 1, wide: [{ id: 'a', x: 10, y: 0, w: 4, h: 1 }] }, 'шире сетки'],
      [{ v: 1, mid: [{ id: 'a', x: 6, y: 0, w: 4, h: 1 }] }, 'шире сетки'],
      [{ v: 1, wide: [{ id: 'a', x: 0, y: 0, w: 4, h: 1 }, { id: 'a', x: 4, y: 0, w: 4, h: 1 }] }, 'повтор'],
      [{ v: 1, wide: [{ id: 'a', x: 0, y: 0, w: 4, h: 2 }, { id: 'b', x: 2, y: 1, w: 4, h: 1 }] }, 'перекрываются'],
      [{ v: 1, narrow: ['a', 'a'] }, 'повтор'],
    ] as const) {
      const r = await put('marantz', bad)
      assert.equal(r.statusCode, 400)
      assert.match(r.json().message, new RegExp(text))
      assert.equal(audits().at(-1)!.result, 'error')
    }
    assert.deepEqual((await get('marantz')).json().grid.wide, WIDE)
  })
  it('gridProblem: соседние блоки без перекрытия — без замечаний', () => {
    assert.equal(gridProblem({ v: 1, wide: WIDE, mid: [{ id: 'a', x: 0, y: 0, w: 4, h: 1 }, { id: 'b', x: 4, y: 0, w: 4, h: 1 }] }), null)
  })
})
