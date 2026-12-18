// Экран UGOOS: команды — прежними путями, раскладка и вид — как у SAMSUNG (общий набор и samsung-screen.css)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const src = readFileSync(new URL('./ugoos-screen.tsx', import.meta.url), 'utf8')
const tab = readFileSync(new URL('./index.tsx', import.meta.url), 'utf8')

describe('экран UGOOS (макет 18.12.2026)', () => {
  it('вкладка рисует экран; ключи бокса — useUgoosDevice (/api/ugoos/key), «Питание TV» — useTvDevice', () => {
    assert.match(tab, /<UgoosScreen \/>/)
    assert.match(src, /useUgoosDevice\(\)/)
    assert.match(src, /useTvDevice\(tvStatus\.data\)/)
    assert.equal(/api\.post\(/.test(src), false)
  })
  it('питание: «ЖДУ…» до подтверждения статусом бокса, опрос чаще на время ожидания, сообщение', () => {
    assert.match(src, /useConfirmPending<'on' \| 'off'>/)
    assert.match(src, /pend\.start\('power', power === 'on' \? 'off' : 'on'\)/)
    assert.match(src, /ugPowerKey\(cmd, power\)/)
    assert.match(src, /setInterval\(\(\) => void refetch\(\), 2000\)/)
    assert.match(src, /UGOOS не подтвердил питание/)
  })
  it('табло: UGOOS ВКЛ / СОН и приложение на экране; строки-подсказки нет', () => {
    assert.match(src, /'UGOOS ВКЛ'/)
    assert.match(src, /'UGOOS СОН'/)
    assert.match(src, /st\.app\.title/)
    assert.ok(!src.includes('u-hint'))
  })
  it('единый стиль: общий набор, раскладка SAMSUNG, правка и «Команды»', () => {
    assert.match(src, /from '@\/components\/remote-screen\/kit'/)
    assert.match(src, /import '@\/features\/tv-remote\/samsung-screen\.css'/)
    assert.match(src, /useTileFit\(ref, lay\.groups\.keys\.length \+ 1, editing, COLS\)/)
    assert.match(src, /phone: \[4, 5, 6, 7\]/)
    assert.match(src, /<CommandPicker/)
    assert.match(src, /onMove=\{\(id, dx\) => savePad\(ugWithShift\(pad, id, dx\)\)\}/)
  })
})
