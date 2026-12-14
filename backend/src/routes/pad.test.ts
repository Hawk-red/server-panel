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
const { layoutRoutes, padProblem, MARANTZ_HIDDEN_MODES } = await import('./layout.js')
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

describe('UNIVERSAL: перевод старой раскладки с блоками «LED лента» и «LED цвет» (2026-12-14)', () => {
  const OLD = {
    v: 1,
    blocks: [
      { id: 'tv', title: 'TV', items: ['tv.uni-6'], cols: 3, cell: 96 },
      { id: 'sw', title: 'Свет', items: ['sw.a', 'sw.b'], cols: 3, cell: 96 },
      { id: 'b-1', title: 'Кино', items: ['rx.in-tv'], cols: 3, cell: 64 },
      { id: 'led', title: 'LED лента', items: ['led.light', 'led.dark'], cols: 3, cell: 96 },
      { id: 'ledc', title: 'LED цвет', items: ['led.colors'], cols: 4, cell: 40 },
    ],
    hidden: ['tv.uni-10', 'led.sens'],
    look: { 'tv.uni-6': { label: 'ТВ', color: 'green' }, 'led.light': { label: 'Лента' } },
    wide: [
      { id: 'tv', x: 0, y: 0, w: 4, h: 10 },
      { id: 'sw', x: 0, y: 10, w: 4, h: 7 },
      { id: 'led', x: 0, y: 17, w: 4, h: 4 },
      { id: 'ledc', x: 4, y: 10, w: 4, h: 11 },
    ],
    narrow: ['tv', 'led', 'ledc'],
  }
  it('при чтении: старое — в резерв, расположение по умолчанию, прочие настройки владельца остаются', async () => {
    setSetting('pad.universal', OLD)
    const r = (await get('universal')).json().pad
    assert.equal(r.wide, undefined)
    assert.equal(r.mid, undefined)
    assert.equal(r.narrow, undefined)
    assert.deepEqual(r.blocks.map((b: { id: string }) => b.id), ['tv', 'sw', 'b-1'])
    assert.deepEqual(r.blocks[1], { id: 'sw', title: 'Свет', items: ['sw.a', 'sw.b'], cols: 4, cell: 96 }, 'подпись и состав блока свои, размеры — новые')
    assert.deepEqual(r.blocks[2], OLD.blocks[2], 'свой блок не тронут')
    assert.deepEqual(r.hidden, ['tv.uni-10'])
    assert.deepEqual(r.look, { 'tv.uni-6': { label: 'ТВ', color: 'green' } })
    assert.deepEqual(getSetting('pad.universal', null), r, 'переведённое сохранено')
    assert.deepEqual(getSetting('pad.universal.bak-20261214', null), OLD, 'исходник в резерве')
    assert.match(audits().at(-1)!.details, /migrate/)
  })
  it('повторно не переводит и резерв не затирает; новое сохранённое не трогает; другие страницы — как есть', async () => {
    const n = audits().length
    const again = (await get('universal')).json().pad
    assert.equal(audits().length, n)
    setSetting('pad.universal', { ...again, blocks: [...again.blocks, { id: 'ledc', title: 'x', items: [], cols: 4, cell: 40 }] })
    await get('universal')
    assert.deepEqual(getSetting('pad.universal.bak-20261214', null), OLD)
    setSetting('pad.media', OLD)
    assert.deepEqual((await get('media')).json().pad, OLD)
  })
})

describe('MARANTZ: перевод старой раскладки с «Другими режимами» и задержкой в «Тонкой настройке» (2026-12-14)', () => {
  const OLD = {
    v: 1,
    blocks: [
      { id: 'inputs', title: 'Мои входы', items: ['in.tv', 'in.mplay'], cols: 2, cell: 48 },
      { id: 'modes', title: 'Режим звука', items: ['ms.movie', 'ms.music'], cols: 4, cell: 42 },
      { id: 'modes2', title: 'Другие режимы', items: ['ms.dolby', 'ms.dts'], cols: 5, cell: 40 },
      { id: 'fine', title: 'Тонкая настройка', items: ['ft.dialog', 'ft.sub', 'ft.delay'], cols: 2, cell: 48 },
      { id: 'sound', title: 'Звук', items: ['snd.dyneq', 'snd.adv'], cols: 2, cell: 52 },
      { id: 'b-1', title: 'Своё', items: ['q.1'], cols: 3, cell: 64 },
    ],
    hidden: ['in.dvd'],
    look: { 'in.tv': { label: 'Телик', color: 'green' }, 'nav.back': { label: 'Назад', size: { w: 2, h: 1 } }, 'ft.delay': { size: { w: 0, h: 1 } } },
    wide: [{ id: 'inputs', x: 0, y: 0, w: 3, h: 11 }, { id: 'modes2', x: 3, y: 6, w: 9, h: 5 }],
  }
  it('при чтении: режимы в одном блоке, задержка в «Звуке», старое — в резерв, подписи владельца остаются', async () => {
    setSetting('pad.marantz', OLD)
    const r = (await get('marantz')).json().pad
    assert.equal(r.wide, undefined)
    assert.deepEqual(r.blocks.map((b: { id: string }) => b.id), ['inputs', 'modes', 'fine', 'sound', 'b-1'])
    assert.deepEqual(r.blocks[0], { id: 'inputs', title: 'Мои входы', items: ['in.tv', 'in.mplay'], cols: 4, cell: 96 })
    assert.deepEqual(r.blocks[1].items, ['ms.movie', 'ms.music', 'ms.dolby', 'ms.dts'])
    assert.deepEqual(r.blocks[2].items, ['ft.dialog', 'ft.sub'])
    assert.deepEqual(r.blocks[3].items, ['snd.dyneq', 'snd.adv', 'ft.delay'])
    assert.deepEqual(r.blocks[4], OLD.blocks[5], 'свой блок не тронут')
    assert.deepEqual(r.hidden, ['in.dvd'])
    assert.deepEqual(r.look, { 'in.tv': { label: 'Телик', color: 'green' }, 'nav.back': { label: 'Назад' } }, 'старые размеры перестроенных кнопок сброшены')
    assert.deepEqual(getSetting('pad.marantz.bak-20261214', null), OLD)
    assert.match(audits().at(-1)!.details, /pad\.marantz\.bak/)
  })
  it('повторно не переводит, резерв не затирает', async () => {
    const n = audits().length
    await get('marantz')
    assert.equal(audits().length, n)
    setSetting('pad.marantz', { ...OLD, blocks: OLD.blocks.slice(0, 2) })
    await get('marantz')
    assert.deepEqual(getSetting('pad.marantz.bak-20261214', null), OLD)
  })
})

describe('MARANTZ: перевод сохранённого до третьей правки (без статуса в «Меню», редкие режимы — в «Скрытые»)', () => {
  const OLD = {
    v: 1,
    blocks: [
      { id: 'inputs', title: 'Входы', items: ['in.tv'], cols: 4, cell: 96 },
      { id: 'modes', title: 'Режимы', items: ['ms.movie', 'ms.stereo', 'ms.dolby-pl2-c', 'ms.direct'], cols: 8, cell: 96 },
      { id: 'nav', title: 'Меню', items: ['nav.status', 'nav.pad', 'nav.back'], cols: 4, cell: 80 },
      { id: 'quick', title: 'Быстрый выбор', items: ['q.1', 'ms.game'], cols: 1, cell: 120 },
    ],
    hidden: ['in.dvd', 'ms.music'],
    look: { 'ms.stereo': { label: 'Стерео', color: 'green' }, 'nav.status': { label: 'x' }, 'q.1': { label: 'Кино', size: { w: 1, h: 2 } } },
    wide: [{ id: 'inputs', x: 0, y: 0, w: 4, h: 8 }],
  }
  it('при чтении: без nav.status, редкие режимы из «Режима звука» — в «Скрытые», поставленные в другие блоки — на месте; резерв -2', async () => {
    setSetting('pad.marantz', OLD)
    const r = (await get('marantz')).json().pad
    assert.equal(r.wide, undefined)
    assert.deepEqual(r.blocks[1], { id: 'modes', title: 'Режимы', items: ['ms.stereo', 'ms.direct'], cols: 8, cell: 96 })
    assert.deepEqual(r.blocks[2].items, ['nav.pad', 'nav.back'])
    assert.deepEqual(r.blocks[3], { id: 'quick', title: 'Быстрый выбор', items: ['q.1', 'ms.game'], cols: 1, cell: 72 })
    assert.deepEqual(r.hidden.slice(0, 3), ['in.dvd', 'ms.music', 'ms.movie'])
    assert.ok(!r.hidden.includes('ms.game') && r.hidden.includes('ms.multi-ch-in') && new Set(r.hidden).size === r.hidden.length)
    assert.deepEqual(r.look, { 'ms.stereo': { label: 'Стерео', color: 'green' }, 'q.1': { label: 'Кино' } })
    assert.deepEqual(getSetting('pad.marantz.bak-20261214-2', null), OLD)
    const n = audits().length
    await get('marantz')
    assert.equal(audits().length, n, 'повторно не переводит')
  })
  it('сохранённое без состава (только места блоков) — места по умолчанию; новое — не трогается', async () => {
    setSetting('pad.marantz.bak-20261214-2', null)
    setSetting('pad.marantz', { v: 1, wide: [{ id: 'quick', x: 8, y: 8, w: 4, h: 13 }], look: { 'in.tv': { label: 'ТВ' } } })
    const r = (await get('marantz')).json().pad
    assert.deepEqual(r, { v: 1, look: { 'in.tv': { label: 'ТВ' } } })
    const fresh = { v: 1, blocks: [{ id: 'modes', title: 'Режим звука', items: ['ms.movie'], cols: 8, cell: 96 }], wide: [{ id: 'modes', x: 0, y: 0, w: 8, h: 8 }] }
    setSetting('pad.marantz', fresh)
    assert.deepEqual((await get('marantz')).json().pad, fresh, 'владелец вернул Movie после перевода — остаётся')
  })
  it('список скрытых режимов совпадает с интерфейсом (HIDDEN_MODES в receiver-modes.ts)', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('../../../frontend/src/lib/receiver-modes.ts', import.meta.url), 'utf8')
    const big = [...src.slice(src.indexOf('BIG_MODES'), src.indexOf('export type ModeEntry')).matchAll(/cmd: '([^']+)'/g)].map((m) => m[1])
    const all = [...src.slice(src.indexOf('ALL_MODES')).matchAll(/cmd: '([^']+)'/g)].map((m) => m[1])
    const slug = (c: string) => 'ms.' + c.slice(2).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    assert.deepEqual([...MARANTZ_HIDDEN_MODES].sort(), all.filter((c) => !big.includes(c)).map(slug).sort())
  })
})

describe('UNIVERSAL: перевод сохранённого с блоками-виджетами LED и «Громкость» (2026-12-14, вторая правка)', () => {
  const OLD = {
    v: 1,
    blocks: [
      { id: 'tv', title: 'Телик', items: ['tv.uni-6'], cols: 3, cell: 96 },
      { id: 'sw', title: 'Свет', items: ['sw.a'], cols: 4, cell: 64 },
      { id: 'led', title: 'LED', items: ['led.block'], cols: 1, cell: 48 },
      { id: 'volume', title: 'Громкость', items: ['volume'], cols: 1, cell: 48 },
    ],
    hidden: ['tv.uni-10'],
    look: { 'tv.uni-6': { label: 'ТВ' } },
    wide: [{ id: 'tv', x: 0, y: 0, w: 4, h: 6 }, { id: 'sw', x: 0, y: 6, w: 8, h: 4 }, { id: 'led', x: 0, y: 10, w: 8, h: 11 }, { id: 'volume', x: 8, y: 0, w: 4, h: 21 }],
    narrow: ['tv', 'led'],
  }
  it('места блоков — по умолчанию, виджеты убраны из блоков, остальное владельца как было; старое — в резерв', async () => {
    setSetting('pad.universal', OLD)
    const r = (await get('universal')).json().pad
    assert.equal(r.wide, undefined)
    assert.equal(r.narrow, undefined)
    assert.deepEqual(r.blocks.find((b: { id: string }) => b.id === 'led').items, [])
    assert.deepEqual(r.blocks.find((b: { id: string }) => b.id === 'volume').items, [])
    assert.deepEqual(r.blocks[0], { id: 'tv', title: 'Телик', items: ['tv.uni-6'], cols: 4, cell: 96 })
    assert.deepEqual(r.hidden, ['tv.uni-10'])
    assert.deepEqual(r.look, OLD.look)
    assert.deepEqual(getSetting('pad.universal.bak-20261214-2', null), OLD)
    const n = audits().length
    await get('universal')
    assert.equal(audits().length, n, 'второй раз не переводит')
  })
})
