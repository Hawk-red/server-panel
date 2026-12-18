// Экран MARANTZ (макет 18.12.2026 с правками владельца): команды — прежними путями, раскладка — контейнерными запросами
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const src = readFileSync(new URL('./marantz-screen.tsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('./marantz-screen.css', import.meta.url), 'utf8')
const tab = readFileSync(new URL('./marantz-tab.tsx', import.meta.url), 'utf8')
const cb = readFileSync(new URL('./cb-levels.tsx', import.meta.url), 'utf8')

describe('экран MARANTZ', () => {
  it('вкладка рисует экран; команды — useReceiver/useSet (SI…, MS…, MSQUICK…, MN…, PWON/PWSTANDBY)', () => {
    assert.match(tab, /<MarantzScreen \/>/)
    assert.match(src, /cmd: `SI\$\{i\.code\}`/)
    assert.match(src, /send\(`MSQUICK\$\{n\}`\)/)
    for (const c of ['MNCUP', 'MNCDN', 'MNCLT', 'MNCRT', 'MNENT', 'MNRTN', 'MNINF', 'MNOPT', "'MNMEN OFF' : 'MNMEN ON'"]) assert.ok(src.includes(c), c)
    assert.match(src, /next === 'ON' \? 'PWON' : 'PWSTANDBY'/)
    assert.match(src, /set\.mutate\(\{ key: 'dynEq'/)
    assert.equal(/api\.post\(/.test(src), false)
  })
  it('питание: «ЖДУ…» до подтверждения, отмена при отказе', () => {
    assert.match(src, /useConfirmPending<string>/)
    assert.match(src, /pend\.start\('power', next\)/)
    assert.match(src, /!r \|\| !r\.accepted\) && pend\.cancel\('power'\)/)
    assert.match(src, /offText='STANDBY'/)
  })
  it('правка: скрыть / «+», вид и место — общий редактор; сохранение только после ответа ресивера', () => {
    assert.match(src, /mzWithHidden\(def, pad, t\.id, true\)/)
    assert.match(src, /onMove=\{\(id, dx\) => savePad\(mzWithShift\(def, pad, id, dx\)\)\}/)
    assert.match(src, /useButtonLooks\(MARANTZ_PAD_PAGE\)/)
    assert.match(src, /inputs\.length \? savePadRaw\(p\)/)
  })
  it('Center/Bass: три стиля, стиль — на сервере, двойной тап — обычное значение', () => {
    assert.match(src, /<CbSkinSwitch skin=\{fine\.skin\} onSkin=\{fine\.setSkin\} \/>/)
    assert.match(src, /usual=\{USUAL\[key\]\}/)
    for (const s of ['p1', 'p2', 'p3']) assert.ok(cb.includes(`'${s}'`), s)
    for (const s of ['.p1', '.p2', '.p3', '.seg button.on']) assert.ok(css.includes(s), s)
  })
  it('раскладка: телефон — громкость строкой внизу, без подсказки; iPad — колонна громкости, навигация в середине', () => {
    assert.ok(!src.includes('долгое нажатие на кнопку —'), 'строки-подсказки нет')
    assert.match(css, /@container mz \(min-width: 560px\)[\s\S]*\.mz-vrow[^{]*\{ display: none/)
    assert.match(css, /@container mz \(min-width: 1000px\)[\s\S]*grid-template-areas: 'snd snd vol' 'left mid vol'/)
    assert.match(src, /h \* 0\.67/, 'навигация на телефоне на треть ниже плиток')
    assert.match(src, /CB_PHONE_SHARE/)
  })
})
