// Сетка блоков: укладка по умолчанию повторяет прежнюю сетку Marantz (container queries), сохранённое применяется
// с защитой от мусора, новые блоки встают в свободные места, сохранение меняет только тронутый вариант.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { bpForWidth, cellVars, packDense, readingOrder, resolveGrid, withBp, type GridItem } from './block-grid.ts'
import { RECEIVER_GRID_BLOCKS, RECEIVER_GRID_SIZES } from './receiver-layout.ts'

const ids = RECEIVER_GRID_BLOCKS.map((b) => b.id)
const pos = (items: GridItem[]) => Object.fromEntries(items.map((i) => [i.id, [i.x, i.y, i.w, i.h]]))

describe('сетка блоков: по умолчанию', () => {
  const g = resolveGrid(ids, RECEIVER_GRID_SIZES, [], null)
  it('широкий экран — как прежние три колонки: Входы и Меню по два ряда, Режим над Быстрым, внизу Звук и Тонкая на две', () => {
    assert.deepEqual(pos(g.wide), {
      inputs: [0, 0, 4, 2],
      modes: [4, 0, 4, 1],
      nav: [8, 0, 4, 2],
      quick: [4, 1, 4, 1],
      sound: [0, 2, 4, 1],
      fine: [4, 2, 8, 1],
    })
  })
  it('средняя ширина — как прежние две колонки: Входы | Режим, Меню (два ряда) | Быстрый над Звуком, Тонкая на всю ширину', () => {
    assert.deepEqual(pos(g.mid), {
      inputs: [0, 0, 4, 1],
      modes: [4, 0, 4, 1],
      nav: [0, 1, 4, 2],
      quick: [4, 1, 4, 1],
      sound: [4, 2, 4, 1],
      fine: [0, 3, 8, 1],
    })
  })
  it('узкий — порядок по умолчанию', () => assert.deepEqual(g.narrow, ids))
  it('сохранённый порядок layout.marantz (сетку ещё не сохраняли) задаёт укладку', () => {
    const o = resolveGrid(ids, RECEIVER_GRID_SIZES, ['nav', 'power'], null)
    assert.equal(o.narrow[0], 'nav')
    assert.deepEqual(pos(o.wide).nav, [0, 0, 4, 2])
  })
})

describe('сетка блоков: сохранённая', () => {
  it('известные блоки на своих местах, неизвестные отброшены, недостающие — в свободные места, вылезающие за край прижаты', () => {
    const g = resolveGrid(ids, RECEIVER_GRID_SIZES, [], {
      v: 1,
      wide: [
        { id: 'fine', x: 0, y: 0, w: 12, h: 1 },
        { id: 'old', x: 0, y: 1, w: 4, h: 1 },
        { id: 'inputs', x: 10, y: 1, w: 4, h: 1 },
      ],
    })
    const p = pos(g.wide)
    assert.deepEqual(p.fine, [0, 0, 12, 1])
    assert.deepEqual(p.inputs, [8, 1, 4, 1])
    assert.ok(!('old' in p))
    assert.deepEqual(Object.keys(p).sort(), [...ids].sort())
    // без перекрытий
    const cells = new Set<string>()
    for (const i of g.wide) for (let r = i.y; r < i.y + i.h; r++) for (let c = i.x; c < i.x + i.w; c++) {
      assert.ok(!cells.has(`${r}:${c}`), `${i.id} ${r}:${c}`)
      cells.add(`${r}:${c}`)
    }
    // mid не сохраняли — по умолчанию
    assert.deepEqual(pos(g.mid).fine, [0, 3, 8, 1])
  })
  it('узкий: сохранённый порядок + новые в конце, мусор отброшен', () => {
    const g = resolveGrid(ids, RECEIVER_GRID_SIZES, [], { v: 1, narrow: ['fine', 'zzz', 'nav'] })
    assert.deepEqual(g.narrow, ['fine', 'nav', 'inputs', 'modes', 'quick', 'sound'])
  })
})

describe('сетка блоков: прочее', () => {
  it('ширина → вариант по тем же порогам, что @2xl/@5xl', () => {
    assert.equal(bpForWidth(360), 'narrow')
    assert.equal(bpForWidth(671), 'narrow')
    assert.equal(bpForWidth(672), 'mid')
    assert.equal(bpForWidth(1023), 'mid')
    assert.equal(bpForWidth(1024), 'wide')
  })
  it('packDense: блок шире сетки ужимается, дырка заполняется следующим подходящим', () => {
    assert.deepEqual(packDense([{ id: 'a', w: 20, h: 1 }], 8), [{ id: 'a', x: 0, y: 0, w: 8, h: 1 }])
    const r = packDense([{ id: 'a', w: 8, h: 1 }, { id: 'b', w: 8, h: 1 }, { id: 'c', w: 4, h: 1 }], 12)
    assert.deepEqual(pos(r), { a: [0, 0, 8, 1], b: [0, 1, 8, 1], c: [8, 0, 4, 1] })
  })
  it('сохранение меняет только тронутый вариант и убирает лишние поля', () => {
    const prev = { v: 1 as const, mid: [{ id: 'a', x: 0, y: 0, w: 4, h: 1 }], narrow: ['a'] }
    const next = withBp(prev, 'wide', [{ id: 'a', x: 1, y: 0, w: 3, h: 2, moved: true } as GridItem])
    assert.deepEqual(next, { v: 1, mid: prev.mid, narrow: ['a'], wide: [{ id: 'a', x: 1, y: 0, w: 3, h: 2 }] })
    assert.deepEqual(withBp(null, 'narrow', ['b', 'a']), { v: 1, narrow: ['b', 'a'] })
  })
  it('порядок чтения и переменные ячейки', () => {
    assert.deepEqual(readingOrder([{ id: 'b', x: 4, y: 0, w: 4, h: 1 }, { id: 'c', x: 0, y: 1, w: 4, h: 1 }, { id: 'a', x: 0, y: 0, w: 4, h: 2 }]), ['a', 'b', 'c'])
    const g = resolveGrid(ids, RECEIVER_GRID_SIZES, [], null)
    assert.deepEqual(cellVars('fine', g), { '--cell-wide': '3 / 5 / span 1 / span 8', '--cell-mid': '4 / 1 / span 1 / span 8', '--cell-order': 5 })
  })
})
