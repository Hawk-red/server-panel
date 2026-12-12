/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Пульты Samsung/UGOOS на движке раскладки: каждая кнопка раскладки (рядов и бывших панелей «123»/«Подробнее»)
// стоит в блоке по умолчанию ровно один раз, у каждой есть команда, широкая раскладка — 12 колонок × 21 ряд без наложений.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolvePad } from '@/lib/pad'
import { MOCK_CFG } from '@/features/receiver/remote-mock'
import { TV_CFG } from '@/features/tv-remote/tv-mock'
import { UGOOS_CFG } from '@/features/ugoos/ugoos-mock'
import { DPAD_ITEM, remoteKeys, remotePadDef, SAMSUNG_PAD, UGOOS_PAD } from './remote-pad'

const CFG = { tv: TV_CFG, receiver: MOCK_CFG, ugoos: UGOOS_CFG }

describe('пульты на движке раскладки', () => {
  for (const spec of [SAMSUNG_PAD, UGOOS_PAD]) {
    it(`${spec.page}: все кнопки раскладки разложены по блокам, по одному разу, с командами`, () => {
      const { keys, dpad } = remoteKeys(spec.layout)
      const placed = spec.blocks.flatMap((b) => b.keys)
      assert.equal(new Set(placed).size, placed.length, 'кнопка дважды')
      assert.deepEqual([...placed].filter((id) => id !== DPAD_ITEM).sort(), [...keys.keys()].sort())
      assert.ok(dpad && placed.includes(DPAD_ITEM))
      for (const [id, k] of keys) assert.ok(CFG[k.device].bindings[k.id], `${id} без команды`)
    })
    it(`${spec.page}: широкая раскладка — 12×21 без наложений, узкий порядок — все блоки`, () => {
      const p = resolvePad(remotePadDef(spec), null)
      const cells = new Set<string>()
      for (const g of p.wide) {
        assert.ok(g.x + g.w <= 12 && g.y + g.h <= 21, `${g.id} за краем`)
        for (let x = g.x; x < g.x + g.w; x++) for (let y = g.y; y < g.y + g.h; y++) {
          assert.ok(!cells.has(`${x},${y}`), `${g.id} наложение`)
          cells.add(`${x},${y}`)
        }
      }
      assert.deepEqual([...p.narrow].sort(), spec.blocks.map((b) => b.id).sort())
    })
  }
})
