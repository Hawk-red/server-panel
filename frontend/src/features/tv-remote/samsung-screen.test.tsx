// Экран SAMSUNG: команды — прежними путями, питание ждёт подтверждения, правка и «Команды кнопок» на месте
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./samsung-screen.tsx', import.meta.url), 'utf8')
const tab = readFileSync(new URL('./samsung-tab.tsx', import.meta.url), 'utf8')

describe('экран SAMSUNG (макет 18.12.2026)', () => {
  it('вкладка рисует экран; команды — через useTvDevice (ключи /api/tv/key, питание выключенного ТВ — сцена)', () => {
    assert.match(tab, /<SamsungScreen \/>/)
    assert.match(src, /useTvDevice\(st\)/)
    assert.match(src, /dev\.press\(x\.button, cmd\)/)
    assert.equal(/api\.post\(/.test(src), false)
  })
  it('питание: ожидание подтверждения статусом ТВ, опрос чаще, «ЖДУ…», сообщение, если не подтвердил', () => {
    assert.match(src, /useConfirmPending<'on' \| 'off'>/)
    assert.match(src, /pend\.start\('power', power === 'on' \? 'off' : 'on'\)/)
    assert.match(src, /setInterval\(\(\) => void refetchTv\(\), 2000\)/)
    assert.match(src, /'ЖДУ…'/)
    assert.match(src, /Телевизор не подтвердил питание/)
  })
  it('правка: скрыть / «+ Добавить» (выбор из набора), место и вид — общий редактор, прежнее «Настроить пульт» — «Команды»', () => {
    assert.match(src, /tvWithHidden\(pad, t\.id, true\)/)
    assert.match(src, /sources=\{\['tv'\]\}/)
    assert.match(src, /onMove=\{\(id, dx\) => savePad\(tvWithShift\(pad, id, dx\)\)\}/)
    assert.match(src, /useButtonLooks\(SAMSUNG_SCREEN_PAGE\)/)
    assert.match(src, /<CommandPicker/)
    assert.match(src, /dev\.save\(\{ button: b, command: cmd \}\)/)
  })
})
