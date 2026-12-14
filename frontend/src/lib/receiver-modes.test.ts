import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ALL_MODES, BIG_MODES, EXTRA_MODES, isModeActive, MODE_TILES, modeTitle, prettyMode } from './receiver-modes.ts'

describe('режимы звука MARANTZ', () => {
  it('крупные кнопки — по списку владельца, без Direct', () => {
    assert.deepEqual(
      BIG_MODES.map((m) => m.label),
      ['Movie', 'Music', 'Game', 'Stereo', 'Multi Ch Stereo', 'Virtual', 'Auto', 'Pure Direct'],
    )
    assert.ok(!BIG_MODES.some((m) => m.cmd === 'MSDIRECT'))
  })
  it('полный список содержит Direct и все крупные; команды без повторов', () => {
    const all = ALL_MODES.flatMap((g) => g.modes.map((m) => m.cmd))
    assert.ok(all.includes('MSDIRECT'))
    for (const b of BIG_MODES) assert.ok(all.includes(b.cmd), b.cmd)
    assert.equal(new Set(all).size, all.length)
  })
  it('«Другие режимы»: все режимы, кроме крупных, по разу; вместе с крупными — весь список', () => {
    const big = BIG_MODES.map((m) => m.cmd)
    const extra = EXTRA_MODES.map((m) => m.cmd)
    assert.ok(!extra.some((c) => big.includes(c)), 'без дублей с крупными')
    assert.equal(new Set(extra).size, extra.length)
    assert.deepEqual([...big, ...extra].sort(), ALL_MODES.flatMap((g) => g.modes.map((m) => m.cmd)).sort())
    assert.ok(extra.includes('MSDIRECT') && extra.includes('MSDOLBY PL2X C') && extra.includes('MSMULTI CH IN'))
    assert.equal(EXTRA_MODES.find((m) => m.cmd === 'MSDTS NEO:6 C')?.note, 'DTS')
  })
  it('подсветка: точное совпадение и синонимы ответа MS?; декодер — всё семейство без апмиксера', () => {
    assert.ok(isModeActive('MCH STEREO', 'MSMCH STEREO'))
    assert.ok(isModeActive('MULTI CH STEREO', 'MSMCH STEREO'))
    assert.ok(isModeActive('VIRTUAL', 'MSVIRTUAL'))
    assert.ok(isModeActive('PURE DIRECT', 'MSPURE DIRECT'))
    assert.ok(!isModeActive('PURE DIRECT', 'MSDIRECT'))
    assert.ok(isModeActive('DOLBY DIGITAL', 'MSDOLBY DIGITAL'))
    assert.ok(isModeActive('DOLBY HD', 'MSDOLBY DIGITAL'))
    assert.ok(isModeActive('DOLBY D+', 'MSDOLBY DIGITAL'))
    assert.ok(!isModeActive('DOLBY D+PL2X C', 'MSDOLBY DIGITAL'))
    assert.ok(isModeActive('DTS HD MSTR', 'MSDTS SURROUND'))
    assert.ok(isModeActive('DOLBY PL2 M', 'MSDOLBY PL2 M'))
    assert.ok(!isModeActive(null, 'MSSTEREO'))
  })
  it('заголовок: «Режим звука: …» по ответу ресивера', () => {
    assert.equal(modeTitle('DOLBY HD', 'ON'), 'Режим звука: Dolby HD')
    assert.equal(modeTitle('MCH STEREO', 'ON'), 'Режим звука: Multi Ch Stereo')
    assert.equal(modeTitle('DOLBY D+PL2X C', 'ON'), 'Режим звука: Dolby D + PLIIx Cinema')
    assert.equal(modeTitle('DTS NEO:6 M', 'ON'), 'Режим звука: DTS Neo:6 Music')
    assert.equal(modeTitle('DOLBY PL2Z H', 'ON'), 'Режим звука: Dolby PLIIz Height')
    assert.equal(modeTitle(null, 'ON'), 'Режим звука')
    assert.equal(modeTitle('STEREO', 'STANDBY'), 'Режим звука · ресивер выключен')
    assert.equal(prettyMode('DTS HD MSTR'), 'DTS HD Mstr')
  })
})

describe('MODE_TILES — один блок «Режим звука» (2026-12-14)', () => {
  it('все режимы по разу, частые (крупные) — первыми', () => {
    const cmds = MODE_TILES.map((m) => m.cmd)
    assert.equal(new Set(cmds).size, cmds.length, 'без повторов')
    assert.deepEqual(cmds.slice(0, BIG_MODES.length), BIG_MODES.map((m) => m.cmd))
    assert.equal(cmds.length, BIG_MODES.length + EXTRA_MODES.length)
  })
})
