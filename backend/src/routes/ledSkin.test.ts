// Вид единого блока «LED» (led.skin, 2026-12-14): a/b/c сохраняются, мусор — 400, испорченное сохранённое — null.
// Лента не трогается: маршруты вида не обращаются к Home Assistant.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-ledskin-'))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { db } = await import('../db.js')
const { ledRoutes } = await import('./led.js')
const { SESSION_COOKIE } = await import('../auth.js')
const { getSetting, setSetting } = await import('../settings.js')

const app = Fastify()
await app.register(cookie)
app.decorateRequest('clientIp', '')
app.addHook('onRequest', async (req) => void (req.clientIp = '127.0.0.1'))
await app.register(ledRoutes)
const SID = 'test-session'
const now = Date.now()
db.prepare('INSERT INTO sessions (id_hash, created_at, expires_at, last_seen, ip, user_agent, source, second_factor) VALUES (?,?,?,?,?,?,?,?)').run(
  createHash('sha256').update(SID).digest('hex'), now, now + 3_600_000, now, '127.0.0.1', 't', 'external', 1,
)
after(() => app.close())

describe('вид блока «LED» (led.skin)', () => {
  const get = () => app.inject({ method: 'GET', url: '/api/led/remote/skin', cookies: { [SESSION_COOKIE]: SID } })
  const put = (skin: unknown) => app.inject({ method: 'PUT', url: '/api/led/remote/skin', cookies: { [SESSION_COOKIE]: SID }, payload: { skin } })
  it('без входа — 401', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/api/led/remote/skin' })).statusCode, 401)
    assert.equal((await app.inject({ method: 'PUT', url: '/api/led/remote/skin', payload: { skin: 'a' } })).statusCode, 401)
  })
  it('не выбирали — null; a/b/c сохраняются (общий для всех устройств), запись в журнале', async () => {
    assert.deepEqual(JSON.parse((await get()).body), { skin: null, skins: ['a', 'b', 'c'] })
    for (const s of ['a', 'c', 'b']) assert.equal((await put(s)).statusCode, 200, s)
    assert.equal(JSON.parse((await get()).body).skin, 'b')
    assert.equal(getSetting('led.skin', null), 'b')
    const row = db.prepare(`SELECT target FROM audit_log WHERE action = 'led.skin' ORDER BY id DESC LIMIT 1`).get() as { target: string }
    assert.equal(row.target, 'b')
  })
  it('мусор — 400 (в том числе цифры: они заняты чувствительностью), настройка не меняется; испорченное — null', async () => {
    for (const v of ['1', '2', 'd', '', 2, null, {}]) assert.equal((await put(v)).statusCode, 400, JSON.stringify(v))
    assert.equal(JSON.parse((await get()).body).skin, 'b')
    setSetting('led.skin', 'neon')
    assert.equal(JSON.parse((await get()).body).skin, null)
  })
})
