import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addBlock,
  hide,
  itemSpan,
  mergeBlocks,
  moveTo,
  packPad,
  padBpForWidth,
  padHeight,
  type PadDef,
  presetOf,
  removeBlock,
  renameBlock,
  resetBlock,
  resolvePad,
  setLook,
  setPlaces,
  setShape,
  toSaved,
  unhide,
  whereIs,
} from './pad.ts'

const DEF: PadDef = {
  page: 'test',
  blocks: [
    { id: 'tv', title: 'TV', cols: 4, cell: 56, wide: { x: 0, y: 0, w: 6, h: 8 }, mid: { w: 8, h: 6 } },
    { id: 'rx', title: 'MARANTZ', cols: 3, cell: 56, wide: { x: 6, y: 0, w: 3, h: 8 }, mid: { w: 4, h: 6 } },
    { id: 'vol', title: 'Громкость', cols: 1, cell: 56, wide: { x: 9, y: 0, w: 3, h: 21 }, mid: { w: 4, h: 12 }, widget: true },
  ],
  items: [
    { id: 'tv.on', title: 'TV ON', home: 'tv', size: { w: 1, h: 1 } },
    { id: 'tv.off', title: 'OFF', home: 'tv', size: { w: 1, h: 1 } },
    { id: 'tv.mute', title: 'MUTE', home: 'tv', size: { w: 1, h: 1 } },
    { id: 'rx.tv', title: 'TV', home: 'rx', size: { w: 2, h: 1 } },
    { id: 'rx.pure', title: 'PURE', home: 'rx', size: { w: 1, h: 1 } },
    { id: 'volume', title: 'Громкость', home: 'vol', size: { w: 1, h: 1 }, widget: true },
  ],
  hidden: ['tv.mute', 'rx.pure'],
}
const ids = (p: ReturnType<typeof resolvePad>) => Object.fromEntries(p.blocks.map((b) => [b.id, b.items]))

describe('pad: раскладка по умолчанию', () => {
  const p = resolvePad(DEF, null)
  it('элементы по домашним блокам, скрытые по умолчанию — в «Скрытых»', () => {
    assert.deepEqual(ids(p), { tv: ['tv.on', 'tv.off'], rx: ['rx.tv'], vol: ['volume'] })
    assert.deepEqual(p.hidden, ['tv.mute', 'rx.pure'])
  })
  it('широкий экран — места из описания; средний — плотной укладкой; узкий — порядок чтения', () => {
    assert.deepEqual(p.wide, [
      { id: 'tv', x: 0, y: 0, w: 6, h: 8 },
      { id: 'rx', x: 6, y: 0, w: 3, h: 8 },
      { id: 'vol', x: 9, y: 0, w: 3, h: 21 },
    ])
    assert.deepEqual(p.mid, [
      { id: 'tv', x: 0, y: 0, w: 8, h: 6 },
      { id: 'rx', x: 0, y: 6, w: 4, h: 6 },
      { id: 'vol', x: 4, y: 6, w: 4, h: 12 },
    ])
    assert.deepEqual(p.narrow, ['tv', 'rx', 'vol'])
  })
  it('высота блока и варианты ширины', () => {
    assert.equal(padHeight(1), 24)
    assert.equal(padHeight(21), 21 * 24 + 20 * 12)
    assert.equal(padBpForWidth(1090), 'wide')
    assert.equal(padBpForWidth(800), 'mid')
    assert.equal(padBpForWidth(390), 'narrow')
  })
})

describe('pad: сохранённое', () => {
  it('неизвестные элементы и блоки игнорируются, повторы убираются, новые элементы — в домашний блок', () => {
    const p = resolvePad(DEF, {
      v: 1,
      blocks: [
        { id: 'tv', title: 'TV', items: ['rx.tv', 'gone.item', 'rx.tv'], cols: 4, cell: 56 },
        { id: 'zzz', title: 'чужой', items: ['tv.on'], cols: 2, cell: 56 },
      ],
      hidden: ['tv.mute'],
    })
    assert.deepEqual(ids(p), { tv: ['rx.tv', 'tv.on', 'tv.off'], rx: ['rx.pure'], vol: ['volume'] })
    assert.deepEqual(p.hidden, ['tv.mute'])
  })
  it('виджет нельзя положить в обычный блок и наоборот', () => {
    const p = resolvePad(DEF, { v: 1, blocks: [{ id: 'tv', title: 'TV', items: ['volume', 'tv.on'], cols: 4, cell: 56 }, { id: 'vol', title: 'Г', items: ['tv.off'], cols: 1, cell: 56 }] })
    assert.deepEqual(ids(p).vol, ['volume'])
    assert.ok(!ids(p).tv.includes('volume'))
  })
  it('свой блок (b-N) сохраняется; убранный блок по умолчанию (gone) не возвращается сам', () => {
    const p = resolvePad(DEF, { v: 1, blocks: [{ id: 'b-1', title: 'Кино', items: ['rx.tv'], cols: 2, cell: 64 }, { id: 'tv', title: 'TV', items: [], cols: 4, cell: 56 }], gone: ['rx'] })
    assert.deepEqual(
      p.blocks.map((b) => [b.id, b.custom]),
      [['b-1', true], ['tv', false], ['vol', false]],
    )
    assert.deepEqual(ids(p)['b-1'], ['rx.tv'])
    // элементы убранного блока — в «Скрытых» (rx.pure и так скрыт по умолчанию нет — hidden не сохраняли)
    assert.ok(!p.blocks.some((b) => b.id === 'rx'))
  })
  it('места: перекрытия и выход за сетку исправляются, недостающие блоки — в свободное место', () => {
    const p = resolvePad(DEF, { v: 1, wide: [{ id: 'tv', x: 10, y: 0, w: 6, h: 8 }, { id: 'rx', x: 0, y: 0, w: 3, h: 8 }] })
    assert.deepEqual(p.wide[0], { id: 'tv', x: 6, y: 0, w: 6, h: 8 })
    assert.deepEqual(p.wide[1], { id: 'rx', x: 0, y: 0, w: 3, h: 8 })
    const vol = p.wide.find((i) => i.id === 'vol')!
    assert.ok(vol.y >= 8 || vol.x + vol.w <= 6)
  })
  it('вид: подпись обрезается, размер ограничивается, пустое не сохраняется', () => {
    const p = resolvePad(DEF, { v: 1, look: { 'tv.on': { label: '  ' + 'x'.repeat(50), size: { w: 20, h: 9 } }, nope: { label: 'x' } } })
    assert.equal(p.look['tv.on'].label?.length, 40)
    assert.deepEqual(p.look['tv.on'].size, { w: 8, h: 6 })
    assert.equal(p.look.nope, undefined)
  })
})

describe('pad: действия', () => {
  const p0 = resolvePad(DEF, null)
  it('перенос в другой блок на место; в блок-виджет — нельзя; виджет не переносится', () => {
    const p = moveTo(p0, 'tv.on', 'rx', 0)
    assert.deepEqual(ids(p), { tv: ['tv.off'], rx: ['tv.on', 'rx.tv'], vol: ['volume'] })
    assert.equal(moveTo(p0, 'tv.on', 'vol'), p0)
    assert.equal(moveTo(p0, 'volume', 'tv'), p0)
    assert.deepEqual(ids(p0).tv, ['tv.on', 'tv.off'], 'исходная раскладка не меняется')
  })
  it('скрыть и вернуть: возвращается в домашний блок (или в указанный); виджет не прячется', () => {
    const p = hide(p0, 'tv.on')
    assert.equal(whereIs(p, 'tv.on'), 'hidden')
    assert.equal(whereIs(unhide(p, DEF, 'tv.on'), 'tv.on'), 'tv')
    assert.equal(whereIs(unhide(p, DEF, 'rx.pure', 'tv'), 'rx.pure'), 'tv')
    assert.equal(hide(p0, 'volume'), p0)
  })
  it('вид: слияние, пустая подпись — по умолчанию, null — всё по умолчанию', () => {
    let p = setLook(p0, 'tv.on', { label: 'ТВ', color: 'green' })
    p = setLook(p, 'tv.on', { size: { w: 2, h: 2 } })
    assert.deepEqual(p.look['tv.on'], { label: 'ТВ', color: 'green', size: { w: 2, h: 2 } })
    p = setLook(p, 'tv.on', { label: '' })
    assert.deepEqual(p.look['tv.on'], { color: 'green', size: { w: 2, h: 2 } })
    assert.equal(setLook(p, 'tv.on', null).look['tv.on'], undefined)
  })
  it('новый блок внизу на каждом варианте; объединение переносит элементы и убирает блок; убрать — элементы в «Скрытые»', () => {
    const { pad, id } = addBlock(p0, 'Кино')
    assert.equal(id, 'b-1')
    assert.ok(pad.wide.find((i) => i.id === 'b-1')!.y >= 21)
    assert.ok(pad.narrow.at(-1) === 'b-1')
    const m = mergeBlocks(moveTo(pad, 'rx.tv', 'b-1'), 'b-1', 'tv')
    assert.deepEqual(ids(m).tv, ['tv.on', 'tv.off', 'rx.tv'])
    assert.ok(!m.blocks.some((b) => b.id === 'b-1'))
    const r = removeBlock(p0, 'rx')
    assert.ok(r.hidden.includes('rx.tv'))
    assert.deepEqual(r.gone, ['rx'])
    assert.equal(removeBlock(p0, 'vol'), p0)
    assert.equal(mergeBlocks(p0, 'tv', 'vol'), p0)
  })
  it('переименовать, сетка блока в пределах', () => {
    assert.equal(renameBlock(p0, 'tv', '  Сцены ').blocks[0].title, 'Сцены')
    const s = setShape(p0, 'tv', { cols: 20, cell: 5 })
    assert.equal(s.blocks[0].cols, 8)
    assert.equal(s.blocks[0].cell, 28)
  })
  it('сбросить блок: свои элементы возвращаются (из других блоков и «Скрытых»), чужие — домой, вид по умолчанию', () => {
    let p = moveTo(p0, 'tv.on', 'rx')
    p = moveTo(p, 'rx.tv', 'tv')
    p = setLook(p, 'tv.off', { label: 'x' })
    p = renameBlock(p, 'tv', 'Другое')
    const r = resetBlock(p, DEF, 'tv')
    assert.deepEqual(ids(r).tv, ['tv.on', 'tv.off'])
    assert.ok(ids(r).rx.includes('rx.tv'))
    assert.equal(r.look['tv.off'], undefined)
    assert.equal(r.blocks[0].title, 'TV')
    assert.ok(r.hidden.includes('tv.mute'))
  })
  it('сохранение целиком и обратно — та же раскладка', () => {
    let p = moveTo(p0, 'tv.on', 'rx', 1)
    p = setPlaces(p, 'wide', [{ id: 'tv', x: 0, y: 0, w: 4, h: 6 }, { id: 'rx', x: 4, y: 0, w: 5, h: 6 }, { id: 'vol', x: 9, y: 0, w: 3, h: 15 }])
    p = setPlaces(p, 'narrow', ['vol', 'rx', 'tv'])
    const back = resolvePad(DEF, toSaved(p))
    assert.deepEqual(toSaved(back), toSaved(p))
  })
  it('размер элемента: во всю ширину, ограничение колонками; предустановки', () => {
    assert.deepEqual(itemSpan({ w: 0, h: 1 }, 3), { w: 3, h: 1 })
    assert.deepEqual(itemSpan({ w: 5, h: 9 }, 3), { w: 3, h: 6 })
    assert.equal(presetOf({ w: 2, h: 2 }), 'L')
    assert.equal(presetOf({ w: 3, h: 1 }), null)
  })
  it('плотная укладка не перекрывает стоящие блоки', () => {
    const out = packPad([{ id: 'a', w: 6, h: 2 }], 12, [{ id: 'x', x: 0, y: 0, w: 8, h: 1 }])
    assert.deepEqual(out, [{ id: 'a', x: 0, y: 1, w: 6, h: 2 }])
  })
})

describe('pad: подгонка под экран', () => {
  it('packRows — ряды плотной укладки (как grid dense)', async () => {
    const { packRows } = await import('./pad.ts')
    assert.equal(packRows([], 3), 0)
    assert.equal(packRows(Array(7).fill({ w: 1, h: 1 }), 3), 3)
    assert.equal(packRows([{ w: 3, h: 1 }, { w: 1, h: 1 }, { w: 2, h: 2 }], 3), 3)
    assert.equal(packRows([{ w: 9, h: 1 }], 3), 1, 'шире блока — во всю ширину')
  })
  it('столбец во всю высоту (h = 0): занимает колонку у края, остальные укладываются рядом', async () => {
    const { packRows, itemSpan, fullHeightCols, bestSquare, setLook, resolvePad, presetOf } = await import('./pad.ts')
    assert.deepEqual(itemSpan({ w: 1, h: 0 }, 4), { w: 1, h: 0 })
    assert.equal(presetOf({ w: 1, h: 0 }), 'COL')
    const sq = Array(9).fill({ w: 1, h: 1 })
    assert.equal(fullHeightCols([...sq, { w: 1, h: 0 }], 4), 1)
    assert.equal(packRows([...sq, { w: 1, h: 0 }], 4), 3, '9 квадратов в 3 колонки + столбец = 3 ряда')
    assert.equal(packRows([{ w: 1, h: 0 }], 4), 1, 'один столбец — один ряд')
    assert.equal(packRows([{ w: 1, h: 1 }, { w: 1, h: 0 }], 1), 2, 'колонок не хватает — как обычный элемент')
    const b = bestSquare([...Array(18).fill({ w: 1, h: 1 }), { w: 1, h: 0 }], { w: 800, h: 340 })
    assert.ok(b.cols >= 6 && b.side >= 90, `крупные квадраты рядом с фейдером: ${JSON.stringify(b)}`)
    // высота 0 сохраняется в виде элемента
    const r = setLook(resolvePad({ page: 'x', blocks: [{ id: 'a', title: 'A', cols: 4, cell: 48, wide: { x: 0, y: 0, w: 4, h: 4 }, mid: { w: 4, h: 4 } }], items: [{ id: 'f', title: 'F', home: 'a', size: { w: 1, h: 1 } }] }, null), 'f', { size: { w: 1, h: 0 } })
    assert.deepEqual(r.look.f, { size: { w: 1, h: 0 } })
  })
  it('fitRow — вся высота окна делится на ряды с зазором', async () => {
    const { fitRow, PAD_GAP } = await import('./pad.ts')
    const r = fitRow(786, 21)
    assert.ok(21 * r + 20 * PAD_GAP <= 786 && 21 * (r + 1) + 20 * PAD_GAP > 786)
    assert.equal(fitRow(100000, 21), 64, 'не больше 64')
    assert.equal(fitRow(100, 21), 16, 'не меньше 16')
  })
  it('fitCell — квадрат по колонке, меньше, если ряды не помещаются по высоте; обычный ряд не больше cell', async () => {
    const { fitCell, ITEM_GAP } = await import('./pad.ts')
    const sq = { cols: 3, cell: 96, square: true }
    const colW = Math.floor((327 - 2 * ITEM_GAP) / 3)
    assert.equal(fitCell(sq, 3, { w: 327, h: 2000 }), colW)
    assert.equal(fitCell(sq, 3, { w: 327, h: 3 * 80 + 2 * ITEM_GAP }), 80)
    assert.equal(fitCell(sq, 3, { w: 327, h: null }), colW, 'узкий экран — по ширине')
    assert.equal(fitCell({ cols: 4, cell: 40 }, 5, { w: 300, h: 1000 }), 40)
    assert.equal(fitCell({ cols: 4, cell: 40, stretch: true }, 5, { w: 300, h: 1000 }), 60)
    assert.equal(fitCell({ cols: 4, cell: 40 }, 5, { w: 300, h: 5 * 30 + 4 * ITEM_GAP }), 30, 'не обрезается — ряд ниже')
  })
  it('bestSquare — число колонок под блок: самая крупная плитка, при равной — больше занятого места', async () => {
    const { bestSquare, ITEM_GAP } = await import('./pad.ts')
    const one = { w: 1, h: 1 }
    // 7 плиток в узком высоком блоке — 3 колонки; в широком низком — 4 (две строки)
    assert.equal(bestSquare(Array(7).fill(one), { w: 329, h: 330 }).cols, 3)
    const wide = bestSquare(Array(7).fill(one), { w: 418, h: 292 })
    assert.equal(wide.cols, 4)
    assert.equal(wide.side, Math.floor((418 - 3 * ITEM_GAP) / 4))
    // 4 плитки: при равной стороне 3×2 лучше 2×2 с пустой полосой справа
    assert.equal(bestSquare(Array(4).fill(one), { w: 329, h: 216 }).cols, 3)
    // всё помещается: сторона × ряды не выходят за высоту, колонки — за ширину
    for (const box of [{ w: 329, h: 120 }, { w: 600, h: 900 }, { w: 200, h: 200 }]) {
      const r = bestSquare(Array(9).fill(one), box)
      assert.ok(r.cols * r.side + (r.cols - 1) * ITEM_GAP <= box.w && r.rows * r.side + (r.rows - 1) * ITEM_GAP <= box.h, JSON.stringify({ box, r }))
    }
    // крупный элемент (крестовина 3×3) не теряется
    assert.ok(bestSquare([{ w: 3, h: 3 }, one, one], { w: 400, h: 400 }).rows >= 3)
  })
  it('syncedSide — плитки соседних блоков выравниваются по мелкой, только если разница не больше 15%', async () => {
    const { syncedSide } = await import('./pad.ts')
    assert.equal(syncedSide(103, [98, 100]), 98)
    assert.equal(syncedSide(133, [98]), 133, 'заметно крупнее — свой размер, без пустой полосы')
    assert.equal(syncedSide(98, [133]), 98)
    assert.equal(syncedSide(100, []), 100)
  })
  it('ручное число колонок (fixed) сохраняется и важнее автоподбора; «автоматически» — снимает', async () => {
    const { resolvePad, setShape, setAutoCols, toSaved, resetBlock } = await import('./pad.ts')
    const def = { page: 't', blocks: [{ id: 'a', title: 'A', cols: 3, cell: 96, square: true, wide: { x: 0, y: 0, w: 4, h: 6 }, mid: { w: 4, h: 6 } }], items: [{ id: 'x', title: 'X', home: 'a', size: { w: 1, h: 1 } }] }
    const r0 = resolvePad(def, null)
    assert.equal(r0.blocks[0].fixed, undefined)
    // старое сохранённое (cols без fixed) — автоподбор
    assert.equal(resolvePad(def, { v: 1, blocks: [{ id: 'a', title: 'A', items: ['x'], cols: 4, cell: 96 }] }).blocks[0].fixed, undefined)
    const r1 = setShape(r0, 'a', { cols: 5 })
    assert.equal(r1.blocks[0].fixed, true)
    const back = resolvePad(def, toSaved(r1))
    assert.equal(back.blocks[0].fixed, true)
    assert.equal(back.blocks[0].cols, 5)
    assert.equal(setAutoCols(back, 'a').blocks[0].fixed, undefined)
    assert.equal(toSaved(setAutoCols(back, 'a')).blocks?.[0].fixed, undefined)
    assert.equal(resetBlock(back, def, 'a').blocks[0].fixed, undefined)
  })
  it('PadDef.narrow — порядок блоков на телефоне по умолчанию; сохранённый важнее', async () => {
    const { resolvePad } = await import('./pad.ts')
    const def = {
      page: 't',
      blocks: [
        { id: 'a', title: 'A', cols: 1, cell: 48, wide: { x: 0, y: 0, w: 6, h: 2 }, mid: { w: 4, h: 2 } },
        { id: 'b', title: 'B', cols: 1, cell: 48, wide: { x: 6, y: 0, w: 6, h: 2 }, mid: { w: 4, h: 2 } },
        { id: 'c', title: 'C', cols: 1, cell: 48, wide: { x: 0, y: 2, w: 6, h: 2 }, mid: { w: 4, h: 2 } },
      ],
      items: [],
      narrow: ['c', 'a'],
    }
    assert.deepEqual(resolvePad(def, null).narrow, ['c', 'a', 'b'])
    assert.deepEqual(resolvePad(def, { v: 1, narrow: ['b', 'a', 'c'] }).narrow, ['b', 'a', 'c'])
  })
})
