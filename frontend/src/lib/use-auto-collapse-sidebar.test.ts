import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { shouldAutoCollapse } from './use-auto-collapse-sidebar.ts'

describe('автосворачивание меню на Deye/TOWER', () => {
  const base = { isMobile: false, open: true, manual: false, width: 524, minWidth: 840 }
  it('планшет, меню раскрыто, места мало — свернуть', () => assert.ok(shouldAutoCollapse(base)))
  it('телефон — не трогать', () => assert.ok(!shouldAutoCollapse({ ...base, isMobile: true })))
  it('места хватает — не трогать', () => assert.ok(!shouldAutoCollapse({ ...base, width: 884, minWidth: 840 })))
  it('пользователь сам открыл меню — не сворачивать', () => assert.ok(!shouldAutoCollapse({ ...base, manual: true })))
  it('меню уже свёрнуто или ширина не измерена — ничего', () => {
    assert.ok(!shouldAutoCollapse({ ...base, open: false }))
    assert.ok(!shouldAutoCollapse({ ...base, width: 0 }))
  })
})
