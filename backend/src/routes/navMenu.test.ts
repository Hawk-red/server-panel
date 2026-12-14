// Боковое меню по группам (/api/nav-menu): без входа — 401, пока не сохраняли — null, сохранение целиком с
// русскими названиями групп, сброс { v: 2 }, проверки (повторы, мусор), журнал. layout.sidebar не трогается.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-nav-'))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { db } = await import('../db.js')
const { layoutRoutes } = await import('./layout.js')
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

const put = (payload: unknown) => app.inject({ method: 'PUT', url: '/api/nav-menu', cookies: { [SESSION_COOKIE]: SID }, payload: payload as object })
const get = () => app.inject({ method: 'GET', url: '/api/nav-menu', cookies: { [SESSION_COOKIE]: SID } })
const audits = () => db.prepare("SELECT result, details FROM audit_log WHERE action = 'settings.nav' ORDER BY id").all() as { result: string; details: string }[]

const MENU = {
  v: 2,
  groups: [
    { id: 'pult', title: 'Пульт', items: ['tab-universal', 'tab-marantz'] },
    { id: 'g-1', title: 'Моё «любимое»', items: ['docker'] },
  ],
  hidden: ['git'],
}

describe('/api/nav-menu', () => {
  it('без входа — 401, ничего не пишется', async () => {
    assert.equal((await app.inject({ method: 'PUT', url: '/api/nav-menu', payload: MENU })).statusCode, 401)
    assert.equal((await app.inject({ method: 'GET', url: '/api/nav-menu' })).statusCode, 401)
    assert.equal(getSetting('nav.menu', 'нет'), 'нет')
  })
  it('пока не сохраняли — null', async () => {
    assert.deepEqual((await get()).json(), { menu: null })
  })
  it('сохраняется целиком, с русскими названиями групп; layout.sidebar не трогается', async () => {
    setSetting('layout.sidebar', ['docker', 'more', 'git'])
    const r = await put(MENU)
    assert.equal(r.statusCode, 200)
    assert.deepEqual((await get()).json(), { menu: MENU })
    assert.deepEqual(getSetting('layout.sidebar', []), ['docker', 'more', 'git'])
    assert.deepEqual(JSON.parse(audits().at(-1)!.details), { groups: 2, hidden: 1 })
  })
  it('сброс: без групп — { v: 2 } (вид по умолчанию, не null)', async () => {
    assert.equal((await put({ v: 2, groups: [], hidden: ['git'] })).statusCode, 200)
    assert.deepEqual((await get()).json(), { menu: { v: 2 } })
  })
  it('мусор отклоняется 400 и не сохраняется', async () => {
    await put(MENU)
    const bad = [
      { v: 1 },
      { v: 2, groups: [{ id: 'A B', title: 'x', items: [] }] },
      { v: 2, groups: [{ id: 'a', title: '', items: [] }] },
      { v: 2, groups: [{ id: 'a', title: '<b>', items: [] }] },
      { v: 2, groups: [{ id: 'a', title: 'x'.repeat(41), items: [] }] },
      { v: 2, groups: [{ id: 'a', title: 'x', items: ['../x'] }] },
      { v: 2, groups: [{ id: 'a', title: 'x', items: [] }, { id: 'a', title: 'y', items: [] }] },
      { v: 2, groups: [{ id: 'a', title: 'x', items: ['docker'] }], hidden: ['docker'] },
    ]
    for (const b of bad) assert.equal((await put(b)).statusCode, 400, JSON.stringify(b))
    assert.deepEqual((await get()).json(), { menu: MENU })
    assert.equal(audits().at(-1)!.result, 'error')
  })
})
