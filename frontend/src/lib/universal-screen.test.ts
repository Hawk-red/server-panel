// Экран UNIVERSAL (lib/universal-screen.ts), название и цвет кнопок (lib/button-looks.ts), «ожидание» (lib/confirm-pending.ts)
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { PadSaved } from '@/lib/pad'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import type { UniButtonView, UniData } from '@/lib/universal-pad'
import { groupOrder, moveGroup, padWithHidden, padWithShift, rxActive, rxExpect, rxLive, soundBoard, uniPlace, uniTiles, uniTileSet, volumeAt, wideRows } from './universal-screen'
import { BUTTON_LOOK_PALETTE, editorPatch, labelOk, resolveLook, sceneHex } from './button-looks'
import { settlePending, withoutKeys } from './confirm-pending'

const v = (id: string, source: UniButtonView['source'], command: string, label: string, resolved: string | null, color: UniButtonView['color'] = 'slate'): UniButtonView => ({ id, source, command, label, icon: 'tv', color, resolved, title: label, available: true })
const DATA: UniData = {
  columns: {
    tv: { buttons: [v('uni-6', 'scene', 'scene.tv_on', 'TV ON', 'scene.tv_on', 'green'), v('uni-7', 'scene', 'scene.o_f_f', 'OFF 2', 'scene.o_f_f', 'red'), v('uni-10', 'tv', 'mute', 'MUTE', 'KEY_MUTE')], defaults: [], isDefault: false },
    receiver: { buttons: [v('av-power', 'receiver', 'power', 'ON / OFF', 'PWTOGGLE', 'green'), v('av-in-tv', 'receiver', 'in-tv', 'TV', 'SITV'), v('av-sm-pure', 'receiver', 'sm-pure', 'PURE DIRECT', 'MSPURE DIRECT', 'cyan')], defaults: [], isDefault: false },
    switches: { buttons: [], defaults: [], isDefault: false },
  },
  catalog: { receiver: [], tv: [], scenes: [], switches: [] } as unknown as UniData['catalog'],
  max: 24,
}
const RX = { power: 'ON', volume: 42, volumeDb: -38, maxVolume: 98, mute: false, input: { code: 'TV', name: 'PS4 & TV' }, inputs: [], mode: 'STEREO' } as unknown as ReceiverFullState

describe('UNIVERSAL: порядок групп', () => {
  it('сохранённый порядок дополняется недостающими, мусор и повторы отбрасываются', () => {
    assert.deepEqual(groupOrder(undefined), ['tv', 'sw', 'mz', 'snd', 'led'])
    assert.deepEqual(groupOrder(['led', 'bad', 'led', 'tv']), ['led', 'tv', 'sw', 'mz', 'snd'])
  })
  it('iPad: TV и Marantz — один ряд на месте первой из них', () => {
    assert.deepEqual(wideRows(groupOrder([])), [['tv', 'mz'], ['sw'], ['snd'], ['led']])
    assert.deepEqual(wideRows(['led', 'mz', 'sw', 'tv', 'snd']), [['led'], ['mz', 'tv'], ['sw'], ['snd']])
  })
  it('▲▼ — сдвиг на одно место, на краю без изменений', () => {
    assert.deepEqual(moveGroup(['tv', 'sw', 'mz', 'snd', 'led'], 'led', -1), ['tv', 'sw', 'mz', 'led', 'snd'])
    assert.deepEqual(moveGroup(['tv', 'sw', 'mz', 'snd', 'led'], 'tv', -1), ['tv', 'sw', 'mz', 'snd', 'led'])
  })
})

describe('UNIVERSAL: кнопки TV / Marantz из прежней раскладки', () => {
  const pad: PadSaved = {
    v: 1,
    blocks: [
      { id: 'tv', title: 'TV', items: ['tv.uni-7', 'tv.uni-6'], cols: 4, cell: 96 },
      { id: 'rx', title: 'M', items: ['rx.av-sm-pure', 'rx.x-auto', 'rx.av-power'], cols: 4, cell: 96 },
    ],
    hidden: ['tv.uni-10'],
    look: { 'rx.av-sm-pure': { color: 'violet' }, 'tv.uni-6': { label: 'ТВ' } },
  }
  it('порядок владельца, без «Скрытых», новые кнопки набора — в конце; подпись и цвет из прежней правки', () => {
    const tv = uniTiles(DATA, pad, 'tv')
    assert.deepEqual(tv.map((t) => t.id), ['tv.uni-7', 'tv.uni-6'])
    assert.deepEqual(tv[1].def, { label: 'ТВ', color: sceneHex('green') })
    const rx = uniTiles(DATA, pad, 'rx')
    assert.deepEqual(rx.map((t) => t.id), ['rx.av-sm-pure', 'rx.x-auto', 'rx.av-power', 'rx.av-in-tv'])
    assert.equal(rx[0].def.color, sceneHex('violet'))
    assert.equal(rx[1].command, 'MSAUTO')
  })
  it('«скрыть» / «вернуть» / место — правилами движка: кнопка либо в блоке, либо в «Скрытых» (иначе сервер отклонит); подписи владельца не трогаются', () => {
    const uniq = (p: PadSaved) => {
      const all = [...(p.blocks ?? []).flatMap((x) => x.items), ...(p.hidden ?? [])]
      return new Set(all).size === all.length
    }
    assert.deepEqual(uniTileSet(DATA, pad, 'tv').hidden.map((t) => t.id), ['tv.uni-10'])
    const hid = padWithHidden(DATA, pad, 'tv.uni-7', true)
    assert.ok(uniq(hid))
    assert.deepEqual(hid.hidden, ['tv.uni-10', 'tv.uni-7'])
    assert.deepEqual(hid.look, pad.look)
    assert.deepEqual(uniTiles(DATA, hid, 'tv').map((t) => t.id), ['tv.uni-6'])
    assert.deepEqual(uniTiles(DATA, hid, 'rx').map((t) => t.id), uniTiles(DATA, pad, 'rx').map((t) => t.id)) // другой блок — как был
    const back = padWithHidden(DATA, hid, 'tv.uni-10', false)
    assert.ok(uniq(back))
    assert.deepEqual(back.hidden, ['tv.uni-7'])
    assert.deepEqual(uniTiles(DATA, back, 'tv').map((t) => t.id), ['tv.uni-6', 'tv.uni-10'])
    // раскладки ещё не было — сохраняется целиком, со «Скрытыми» по умолчанию
    const fresh = padWithHidden(DATA, null, 'tv.uni-7', true)
    assert.ok(uniq(fresh) && fresh.hidden?.includes('tv.uni-7'))
    // место: ◀ ▶ редактора
    assert.deepEqual(uniPlace(DATA, pad, 'tv.uni-6'), { index: 1, total: 2 })
    const moved = padWithShift(DATA, pad, 'tv.uni-6', -1)
    assert.ok(uniq(moved))
    assert.deepEqual(uniTiles(DATA, moved, 'tv').map((t) => t.id), ['tv.uni-6', 'tv.uni-7'])
    assert.deepEqual(padWithShift(DATA, moved, 'tv.uni-6', -1).blocks, moved.blocks) // на краю — без изменений
  })
  it('без сохранённой раскладки — порядок по умолчанию; без данных — пусто', () => {
    assert.ok(uniTiles(DATA, null, 'tv').length >= 2)
    assert.deepEqual(uniTiles(undefined, pad, 'tv'), [])
  })
  it('«горит» выбранный вход/режим; ожидание: вход и питание (PWTOGGLE — противоположное), режим — нет', () => {
    const [, , power, tvIn] = uniTiles(DATA, pad, 'rx')
    assert.equal(rxActive(tvIn, RX), true)
    assert.equal(rxActive(tvIn, { ...RX, power: 'STANDBY' }), false)
    assert.deepEqual(rxExpect('SITV', RX), { key: 'input', value: 'TV' })
    assert.deepEqual(rxExpect(power.command, RX), { key: 'power', value: 'STANDBY' })
    assert.deepEqual(rxExpect('PWTOGGLE', { ...RX, power: 'STANDBY' }), { key: 'power', value: 'ON' })
    assert.equal(rxExpect('MSMOVIE', RX), null)
    assert.equal(rxLive(RX, 'input'), 'TV')
    assert.equal(rxLive(RX, 'power'), 'ON')
  })
})

describe('UNIVERSAL: табло и громкость', () => {
  it('только то, что ресивер сообщает: вход, режим, громкость; mute и standby — полоски стоят', () => {
    assert.deepEqual(soundBoard(RX, false), { src: 'PS4 & TV', mode: 'STEREO', level: '−38,0 dB', playing: true })
    assert.deepEqual(soundBoard({ ...RX, mute: true }, false), { src: 'PS4 & TV', mode: 'STEREO', level: 'MUTE', playing: false })
    assert.deepEqual(soundBoard({ ...RX, power: 'STANDBY' }, false), { src: null, mode: 'STANDBY', level: null, playing: false })
    assert.equal(soundBoard(undefined, true).mode, 'НЕТ СВЯЗИ')
    assert.equal(soundBoard({ ...RX, input: null, volume: null }, false).src, null)
  })
  it('доля полосы → громкость с шагом 0,5 в пределах 0…потолок', () => {
    assert.equal(volumeAt(0.5, 98), 49)
    assert.equal(volumeAt(0.301, 98), 29.5)
    assert.equal(volumeAt(-1, 98), 0)
    assert.equal(volumeAt(2, 98), 98)
  })
})

describe('Название и цвет кнопки (общий механизм)', () => {
  it('сохранённое поверх исходного; совпадает с исходным — null (сервер удалит)', () => {
    const def = { label: 'TV ON', color: '#16a34a' }
    assert.deepEqual(resolveLook({ a: { color: '#eab308' } }, 'a', def), { label: 'TV ON', color: '#eab308' })
    assert.deepEqual(resolveLook(undefined, 'a', def), def)
    const t = { id: 'a', def, current: def }
    assert.equal(editorPatch(t, { label: ' TV ON ', color: '#16a34a' }), null) // ничего не поменяли — не отправляем
    assert.deepEqual(editorPatch(t, { label: 'ТВ', color: '#ef4444' }), { label: 'ТВ', color: '#ef4444' })
    // своё уже сохранено, вернули исходное — null (сервер удалит)
    assert.deepEqual(editorPatch({ id: 'a', def, current: { label: 'ТВ', color: '#ef4444' } }, { label: 'TV ON', color: '#16a34a' }), { label: null, color: null })
    // пульты: исходный цвет неизвестен, цвет не выбран — только подпись
    assert.deepEqual(editorPatch({ id: 'k', def: { label: 'OK' }, current: { label: 'OK' } }, { label: 'Ввод' }), { label: 'Ввод' })
    assert.deepEqual(editorPatch({ id: 'k', def: { label: null }, current: { label: 'Ввод' } }, { label: 'Ввод', color: '#eab308' }), { color: '#eab308' })
  })
  it('подпись: 1…24 символа (эмодзи — символ), без < > и управляющих; палитра — 10 цветов макета', () => {
    assert.equal(labelOk('PS4 Pro ⚽'), true)
    assert.equal(labelOk('  '), false)
    assert.equal(labelOk('a<b'), false)
    assert.equal(labelOk('a\tb'), false)
    assert.equal(labelOk('🍏'.repeat(24)), true)
    assert.equal(labelOk('x'.repeat(25)), false)
    assert.equal(BUTTON_LOOK_PALETTE.length, 10)
  })
})

describe('«Ожидание…» до подтверждения прибором', () => {
  it('совпало с живым значением — подтверждено, срок вышел — просрочено, иначе ждём', () => {
    const map = { a: { expected: 'on', until: 100 }, b: { expected: 'off', until: 100 }, c: { expected: 'on', until: 50 } }
    const live = (k: string) => ({ a: 'on', b: 'on', c: 'off' })[k]
    assert.deepEqual(settlePending(map, live, 60), { confirmed: ['a'], expired: ['c'] })
    assert.deepEqual(Object.keys(withoutKeys(map, ['a', 'c'])), ['b'])
    assert.equal(withoutKeys(map, []), map)
  })
})
