// Название и цвет кнопок пультов (buttons.look.<страница>): общий механизм, хранится на сервере, мусор — 400.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-btnlook-'))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { db } = await import('../db.js')
const { buttonLookRoutes, cleanLabel } = await import('./buttonLooks.js')
const { SESSION_COOKIE } = await import('../auth.js')
const { getSetting, setSetting } = await import('../settings.js')

const app = Fastify()
await app.register(cookie)
app.decorateRequest('clientIp', '')
app.addHook('onRequest', async (req) => void (req.clientIp = '127.0.0.1'))
await app.register(buttonLookRoutes)
const SID = 'test-session'
const now = Date.now()
db.prepare('INSERT INTO sessions (id_hash, created_at, expires_at, last_seen, ip, user_agent, source, second_factor) VALUES (?,?,?,?,?,?,?,?)').run(
  createHash('sha256').update(SID).digest('hex'), now, now + 3_600_000, now, '127.0.0.1', 't', 'external', 1,
)
after(() => app.close())

const get = (page = 'universal') => app.inject({ method: 'GET', url: `/api/button-looks/${page}`, cookies: { [SESSION_COOKIE]: SID } })
const put = (id: string, payload: unknown, page = 'universal') => app.inject({ method: 'PUT', url: `/api/button-looks/${page}/${id}`, cookies: { [SESSION_COOKIE]: SID }, payload: payload as object })

describe('название и цвет кнопок (buttons.look)', () => {
  it('без входа — 401', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/api/button-looks/universal' })).statusCode, 401)
    assert.equal((await app.inject({ method: 'PUT', url: '/api/button-looks/universal/tv.uni-6', payload: { label: 'x' } })).statusCode, 401)
  })
  it('пусто → сохраняется по одной кнопке, у каждой страницы своё, запись в журнале', async () => {
    assert.deepEqual(JSON.parse((await get()).body).looks, {})
    assert.equal((await put('tv.uni-6', { label: '  TV ON 📺 ', color: '#22c55e' })).statusCode, 200)
    assert.equal((await put('rx.av-power', { color: '#ef4444' })).statusCode, 200)
    const body = JSON.parse((await get()).body)
    assert.deepEqual(body.looks, { 'tv.uni-6': { label: 'TV ON 📺', color: '#22c55e' }, 'rx.av-power': { color: '#ef4444' } })
    assert.equal(body.palette.length, 10)
    assert.deepEqual(JSON.parse((await get('marantz')).body).looks, {})
    const row = db.prepare(`SELECT target FROM audit_log WHERE action = 'settings.button-look' ORDER BY id DESC LIMIT 1`).get() as { target: string }
    assert.equal(row.target, 'universal/rx.av-power')
  })
  it('null — вернуть исходное; обе части сброшены — запись удаляется', async () => {
    assert.equal((await put('tv.uni-6', { label: null })).statusCode, 200)
    assert.deepEqual(JSON.parse((await get()).body).looks['tv.uni-6'], { color: '#22c55e' })
    await put('tv.uni-6', { color: null })
    assert.equal(JSON.parse((await get()).body).looks['tv.uni-6'], undefined)
  })
  it('мусор — 400, сохранённое не меняется', async () => {
    const before = getSetting('buttons.look.universal', {})
    for (const p of [{ color: '#123456' }, { color: 'red' }, { label: '' }, { label: '   ' }, { label: 'x'.repeat(25) }, { label: '<b>' }, { label: 5 }, {}, { foo: 1 }])
      assert.equal((await put('tv.uni-6', p)).statusCode, 400, JSON.stringify(p))
    assert.equal((await put('Bad Id', { label: 'x' })).statusCode, 400)
    assert.equal((await get('Bad_Page')).statusCode, 400)
    assert.deepEqual(getSetting('buttons.look.universal', {}), before)
  })
  it('испорченное в базе не ломает чтение — берутся только корректные записи', async () => {
    setSetting('buttons.look.universal', { 'tv.a': { label: 'OK', color: '#bad' }, 'BAD ID': { label: 'x' }, 'tv.b': 'строка', 'tv.c': { color: '#eab308' } })
    assert.deepEqual(JSON.parse((await get()).body).looks, { 'tv.a': { label: 'OK' }, 'tv.c': { color: '#eab308' } })
    setSetting('buttons.look.universal', [1, 2])
    assert.deepEqual(JSON.parse((await get()).body).looks, {})
  })
  it('значок (с 2026-12-18): имя из списка, null — вернуть исходный; чужое имя — 400; испорченное в базе отбрасывается', async () => {
    assert.equal((await put('tv.power', { icon: 'power', color: '#ef4444' }, 'samsung')).statusCode, 200)
    const g = JSON.parse((await get('samsung')).body)
    assert.deepEqual(g.looks['tv.power'], { color: '#ef4444', icon: 'power' })
    assert.ok(g.icons.includes('pad') && g.icons.length === new Set(g.icons).size)
    for (const p of [{ icon: 'Power' }, { icon: 'skull' }, { icon: 3 }, { icon: '' }]) assert.equal((await put('tv.power', p, 'samsung')).statusCode, 400, JSON.stringify(p))
    assert.equal((await put('tv.power', { icon: null }, 'samsung')).statusCode, 200)
    assert.deepEqual(JSON.parse((await get('samsung')).body).looks['tv.power'], { color: '#ef4444' })
    setSetting('buttons.look.samsung', { 'tv.a': { icon: 'evil' }, 'tv.b': { icon: 'tv' } })
    assert.deepEqual(JSON.parse((await get('samsung')).body).looks, { 'tv.b': { icon: 'tv' } })
  })
  it('cleanLabel: эмодзи считаются символами, а не байтами', () => {
    assert.equal(cleanLabel('🍏'.repeat(24)), '🍏'.repeat(24))
    assert.equal(cleanLabel('🍏'.repeat(25)), null)
  })
})
