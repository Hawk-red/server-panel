// Раскладка вкладок «Пульта» (/api/pad/:page): схема и проверки, сохранение целиком, сброс { v: 1 }, журнал.
// Другие ключи (layout.*, grid.*, universal.remote.*) не трогаются. Отдельная временная база.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-pad-'))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { db } = await import('../db.js')
const { layoutRoutes, padProblem } = await import('./layout.js')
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

const put = (page: string, payload: unknown) => app.inject({ method: 'PUT', url: `/api/pad/${page}`, cookies: { [SESSION_COOKIE]: SID }, payload: payload as object })
const get = (page: string) => app.inject({ method: 'GET', url: `/api/pad/${page}`, cookies: { [SESSION_COOKIE]: SID } })
const audits = () => db.prepare("SELECT target, result, details FROM audit_log WHERE action = 'settings.pad' ORDER BY id").all() as { target: string; result: string; details: string }[]

const PAD = {
  v: 1,
  blocks: [
    { id: 'tv', title: 'TV', items: ['tv.uni-6', 'tv.uni-7'], cols: 4, cell: 56 },
    { id: 'b-1', title: 'Кино', items: ['rx.in-tv'], cols: 3, cell: 64 },
  ],
  gone: ['led'],
  hidden: ['tv.uni-10'],
  look: { 'tv.uni-6': { label: 'ТВ', color: 'green', size: { w: 2, h: 1 } }, 'rx.in-tv': { size: { w: 0, h: 2 } } },
  wide: [
    { id: 'tv', x: 0, y: 0, w: 6, h: 8 },
    { id: 'b-1', x: 6, y: 0, w: 3, h: 21 },
  ],
  mid: [{ id: 'tv', x: 0, y: 0, w: 8, h: 6 }],
  narrow: ['b-1', 'tv'],
}

describe('/api/pad/:page', () => {
  it('без входа — 401, и ничего не пишется', async () => {
    const r = await app.inject({ method: 'PUT', url: '/api/pad/universal', payload: PAD })
    assert.equal(r.statusCode, 401)
    assert.equal(getSetting('pad.universal', 'нет'), 'нет')
  })
  it('пока не сохраняли — null', async () => {
    assert.deepEqual((await get('universal')).json(), { pad: null })
  })
  it('сохраняет целиком и отдаёт как есть; соседние настройки не трогаются; в журнале число блоков и скрытых', async () => {
    setSetting('universal.remote.tv', [{ id: 'uni-6' }])
    setSetting('grid.universal', { v: 1 })
    const r = await put('universal', PAD)
    assert.equal(r.statusCode, 200)
    assert.deepEqual((await get('universal')).json(), { pad: PAD })
    assert.deepEqual(getSetting('universal.remote.tv', []), [{ id: 'uni-6' }])
    assert.deepEqual(getSetting('grid.universal', null), { v: 1 })
    const a = audits().at(-1)!
    assert.equal(a.target, 'universal')
    assert.equal(a.result, 'ok')
    assert.deepEqual(JSON.parse(a.details), { blocks: 2, hidden: 1 })
  })
  it('{ v: 1 } — сброс страницы (null), в журнале reset', async () => {
    assert.equal((await put('universal', { v: 1 })).statusCode, 200)
    assert.deepEqual((await get('universal')).json(), { pad: null })
    assert.deepEqual(JSON.parse(audits().at(-1)!.details), { reset: true })
  })
  it('мусор отклоняется схемой (400)', async () => {
    const blk = PAD.blocks[0]
    for (const bad of [
      { ...PAD, v: 2 },
      { v: 1, blocks: [{ ...blk, cols: 9 }] },
      { v: 1, blocks: [{ ...blk, cell: 10 }] },
      { v: 1, blocks: [{ ...blk, title: '' }] },
      { v: 1, blocks: [{ ...blk, title: 'x'.repeat(41) }] },
      { v: 1, blocks: [{ ...blk, items: ['Bad Id'] }] },
      { v: 1, blocks: [{ ...blk, id: 'Bad' }] },
      { v: 1, look: { 'tv.uni-6': { color: 'pink' } } },
      { v: 1, look: { 'tv.uni-6': { size: { w: 9, h: 1 } } } },
      { v: 1, look: { 'tv.uni-6': { size: { w: 1, h: 7 } } } },
      { v: 1, look: { 'tv.uni-6': { label: '' } } },
      { v: 1, look: { 'BAD KEY': { label: 'x' } } },
      { v: 1, wide: [{ id: 'tv', x: 0, y: 0, w: 4, h: 41 }] },
      { v: 1, wide: [{ id: 'tv', x: 0.5, y: 0, w: 4, h: 1 }] },
      { v: 1, hidden: ['x'.repeat(61)] },
    ])
      assert.equal((await put('universal', bad)).statusCode, 400, JSON.stringify(bad))
    assert.equal((await put('Bad_Page', { v: 1 })).statusCode, 400)
    assert.equal((await get('Bad_Page')).statusCode, 400)
  })
  it('шире сетки, перекрытие, повтор блока или элемента — 400 с объяснением и записью в журнале; сохранённое не меняется', async () => {
    await put('universal', PAD)
    for (const [bad, text] of [
      [{ v: 1, wide: [{ id: 'a', x: 10, y: 0, w: 4, h: 1 }] }, 'шире сетки'],
      [{ v: 1, mid: [{ id: 'a', x: 6, y: 0, w: 4, h: 1 }] }, 'шире сетки'],
      [{ v: 1, wide: [{ id: 'a', x: 0, y: 0, w: 4, h: 6 }, { id: 'b', x: 2, y: 5, w: 4, h: 1 }] }, 'перекрываются'],
      [{ v: 1, blocks: [PAD.blocks[0], PAD.blocks[0]] }, 'повтор блока'],
      [{ v: 1, blocks: [PAD.blocks[0]], hidden: ['tv.uni-6'] }, 'дважды'],
      [{ v: 1, narrow: ['a', 'a'] }, 'повтор'],
    ] as const) {
      const r = await put('universal', bad)
      assert.equal(r.statusCode, 400)
      assert.match(r.json().message, new RegExp(text))
      assert.equal(audits().at(-1)!.result, 'error')
    }
    assert.deepEqual((await get('universal')).json().pad, PAD)
  })
  it('лишние поля сервер отбрасывает (не сохраняет)', async () => {
    assert.equal((await put('universal', { v: 1, hidden: ['a'], look: { a: { label: 'x', onClick: 'x' } }, extra: 1 })).statusCode, 200)
    assert.deepEqual((await get('universal')).json(), { pad: { v: 1, hidden: ['a'], look: { a: { label: 'x' } } } })
  })
  it('padProblem: правильная раскладка — без замечаний', () => {
    assert.equal(padProblem(PAD as never), null)
  })
})
