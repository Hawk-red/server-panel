// Экран SAMSUNG (lib/samsung-screen.ts) и значки редактора (lib/button-icons.ts)
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { PadSaved } from '@/lib/pad'
import { remoteKeys, SAMSUNG_PAD } from '@/features/simple-remote/remote-pad'
import { SAMSUNG } from '@/features/simple-remote/layouts'
import { BUTTON_ICON, BUTTON_ICON_NAMES } from './button-icons'
import { editorPatch, editorReset } from './button-looks'
import { fitSquares, TV_DPAD, TV_KEYS, TV_OFF, tvLayout, tvPlace, tvPower, tvWithAdded, tvWithHidden, tvWithShift } from './samsung-screen'

const uniq = (p: PadSaved) => {
  const all = [...(p.blocks ?? []).flatMap((b) => b.items), ...(p.hidden ?? [])]
  return new Set(all).size === all.length
}
const ids = (l: { id: string }[]) => l.map((x) => x.id)

describe('SAMSUNG: набор кнопок', () => {
  it('все кнопки прежней вкладки — в наборе, с той же кнопкой пульта (команда из привязок ТВ); стрелки и OK — крестовина', () => {
    const { keys } = remoteKeys(SAMSUNG)
    const ours = new Set(TV_KEYS.map((x) => x.id))
    for (const id of keys.keys()) assert.ok(ours.has(id), `${id} потерялась`)
    for (const x of TV_KEYS) if (keys.has(x.id)) assert.equal(keys.get(x.id)?.id, x.button, x.id)
    // у каждой кнопки экрана есть привязка на сервере (REMOTE_DEFAULTS) — иначе команда не назначена
    const srv = readFileSync(new URL('../../../backend/src/services/tvRemote.ts', import.meta.url), 'utf8')
    const block = srv.slice(srv.indexOf('REMOTE_DEFAULTS'), srv.indexOf('export const REMOTE_BUTTONS'))
    for (const x of TV_KEYS) if (!x.button.startsWith('num-')) assert.ok(new RegExp(`(^|\\s)'?${x.button}'?:`, 'm').test(block), `${x.button}: нет в REMOTE_DEFAULTS`)
    const old = SAMSUNG_PAD.blocks.flatMap((b) => b.keys).filter((id) => id !== 'dpad')
    for (const id of old) assert.ok(ours.has(id), `${id} (прежняя вкладка) потерялась`)
    assert.deepEqual(Object.values(TV_DPAD), ['nav-up', 'nav-down', 'nav-left', 'nav-right', 'enter'])
  })
  it('кнопки макета: на экране по умолчанию в его порядке; Prime, браузер и Ambient не добавлены (на ТВ их нет)', () => {
    const shown = ids(tvLayout(null).groups.keys)
    assert.deepEqual(shown.slice(0, 13), ['tv.power', 'tv.source', 'tv.home', 'tv.return', 'tv.exit', 'tv.menu', 'tv.netflix', 'tv.youtube', 'tv.apps', 'tv.voice', 'tv.hdmi1', 'tv.hdmi2', 'tv.hdmi3'])
    assert.equal(shown.length + 1, 27) // + «Добавить»/«Меню»: 6×5 на iPad
    for (const id of ['tv.prime', 'tv.browser', 'tv.ambient']) assert.ok(!TV_KEYS.some((x) => x.id === id), id)
    for (const id of ['tv.content', 'tv.pause', 'tv.prev', 'tv.next', 'tv.ad']) assert.ok(TV_OFF.has(id), `${id} — в наборе`)
  })
  it('сетка по месту: наибольшая квадратная плитка; основное число колонок при равенстве', () => {
    assert.deepEqual(fitSquares(780, 660, 27, 7, [6, 5, 7, 4, 8, 3], 170), { cols: 6, side: 124 })
    const few = fitSquares(780, 660, 12, 7, [6, 5, 7, 4, 8, 3], 170)!
    assert.ok(few.side > 124 && few.side <= 170 && few.cols < 6, JSON.stringify(few))
    assert.equal(fitSquares(0, 600, 5, 7, [5]), null)
    assert.deepEqual(fitSquares(350, 300, 27, 5, [5, 6, 7]), { cols: 6, side: 54 })
  })
  it('по умолчанию: сетка как в макете (питание первым), плеер ⏪ ⏯ ⏩ ⏹, A B C D; каналов и громкости ТВ на экране нет', () => {
    const l = tvLayout(null)
    assert.equal(l.groups.keys[0].id, 'tv.power')
    assert.deepEqual(ids(l.groups.play), ['tv.rew', 'tv.play', 'tv.ff', 'tv.stop'])
    assert.deepEqual(l.groups.abcd.map((x) => x.text), ['A', 'B', 'C', 'D'])
    for (const id of ['tv.num-1', 'tv.p-up', 'tv.ch-list', 'tv.guide', 'tv.vol-up']) assert.ok(!ids(l.groups.keys).includes(id), id)
    assert.deepEqual(l.hidden, []) // «не на экране по умолчанию» — не «скрытые»
    assert.ok(ids(l.addable).includes('tv.num-1') && l.addable.length === TV_OFF.size)
    for (const x of TV_KEYS) if (x.icon) assert.ok(BUTTON_ICON[x.icon], `${x.id}: значок ${x.icon}`)
  })
})

describe('SAMSUNG: скрыть / добавить / место — правилами движка (кнопка либо в группе, либо в «Скрытых»)', () => {
  it('скрыть — в «Скрытые» (видна в правке), вернуть — в свою группу', () => {
    const hid = tvWithHidden(null, 'tv.exit', true)
    assert.ok(uniq(hid))
    const l = tvLayout(hid)
    assert.ok(!ids(l.groups.keys).includes('tv.exit'))
    assert.deepEqual(ids(l.hidden), ['tv.exit'])
    const back = tvLayout(tvWithHidden(hid, 'tv.exit', false))
    assert.ok(ids(back.groups.keys).includes('tv.exit'))
    // плеер скрыли и вернули — в плеер
    assert.ok(ids(tvLayout(tvWithHidden(tvWithHidden(null, 'tv.stop', true), 'tv.stop', false)).groups.play).includes('tv.stop'))
  })
  it('«+ Добавить»: из набора в конец сетки кнопок', () => {
    const p = tvWithAdded(null, 'tv.num-1')
    assert.ok(uniq(p))
    const l = tvLayout(p)
    assert.equal(l.groups.keys.at(-1)?.id, 'tv.num-1')
    assert.ok(!ids(l.addable).includes('tv.num-1'))
  })
  it('место: ◀ ▶ внутри своей группы, на краю — без изменений', () => {
    assert.deepEqual(tvPlace(null, 'tv.play'), { index: 1, total: 4 })
    const p = tvWithShift(null, 'tv.play', 1)
    assert.ok(uniq(p))
    assert.deepEqual(ids(tvLayout(p).groups.play), ['tv.rew', 'tv.ff', 'tv.play', 'tv.stop'])
    assert.deepEqual(tvWithShift(p, 'tv.rew', -1).blocks, p.blocks)
  })
  it('прежняя раскладка вкладки (блоки top/nav/digits…) — не наша: экран по умолчанию', () => {
    const old: PadSaved = { v: 1, blocks: [{ id: 'top', title: 'Основные', items: ['tv.power'], cols: 3, cell: 64 }] }
    assert.deepEqual(ids(tvLayout(old).groups.keys), ids(tvLayout(null).groups.keys))
  })
})

describe('SAMSUNG: состояние ТВ (табло, ожидание питания)', () => {
  it('через Home Assistant: нет сущности или ошибка — неизвестно (поле скрыто)', () => {
    assert.equal(tvPower({ online: true, paired: true, driver: 'ha' }), 'on')
    assert.equal(tvPower({ online: false, paired: true, driver: 'ha' }), 'off')
    assert.equal(tvPower({ online: false, paired: false, driver: 'ha' }), null)
    assert.equal(tvPower({ online: true, paired: true, driver: 'ha' }, true), null)
    assert.equal(tvPower(undefined), null)
    assert.equal(tvPower({ online: false, paired: false, driver: 'direct' }), 'off')
  })
})

describe('редактор кнопки: значок и «Как было»', () => {
  it('значки — те же имена, что проверяет сервер', () => {
    const src = readFileSync(new URL('../../../backend/src/routes/buttonLooks.ts', import.meta.url), 'utf8')
    const block = src.slice(src.indexOf('export const BUTTON_ICONS'), src.indexOf('] as const', src.indexOf('export const BUTTON_ICONS')))
    const server = [...block.matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
    assert.deepEqual([...server].sort(), [...BUTTON_ICON_NAMES].sort())
  })
  it('значок: выбран исходный — null (своё удаляется); «Как было» — исходные название, цвет, значок', () => {
    const t = { id: 'tv.power', def: { label: 'Питание', color: '#ef4444', icon: 'power' }, current: { label: 'ТВ', color: '#22c55e', icon: 'tv' } }
    assert.deepEqual(editorPatch(t, { label: 'ТВ', color: '#22c55e', icon: 'star' }), { icon: 'star' })
    assert.deepEqual(editorPatch(t, editorReset(t)), { label: null, color: null, icon: null })
    assert.equal(editorPatch(t, { ...t.current }), null)
    // A B C D: исходного значка нет (буква) — выбрали значок, потом «Как было»
    const a = { id: 'tv.color-a', def: { label: 'A', color: '#ef4444' }, current: { label: 'A', color: '#ef4444', icon: 'star' } }
    assert.deepEqual(editorPatch(a, editorReset(a)), { icon: null })
  })
})
