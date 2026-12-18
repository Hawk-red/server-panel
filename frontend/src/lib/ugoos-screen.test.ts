// Экран UGOOS (макет 18.12.2026): набор кнопок, раскладка pad.ugoos, питание по статусу бокса
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { UG_KEYS, UG_OFF, ugLayout, ugPlace, ugPower, ugPowerKey, ugWithAdded, ugWithHidden, ugWithShift } from './ugoos-screen.ts'

describe('экран UGOOS', () => {
  it('по умолчанию: кнопки макета, которые бокс поддерживает, + «Питание TV» прежней вкладки; плеер и дорожки по 4', () => {
    const lay = ugLayout(null)
    assert.deepEqual(
      lay.groups.keys.map((x) => x.label),
      ['Питание', 'Home', 'Назад', 'Меню', 'Недавние', 'Настройки', 'YouTube', 'Браузер', 'Файлы', 'Поиск', 'Info', 'Скриншот', 'Сон', 'Питание TV'],
    )
    assert.deepEqual(lay.groups.play.map((x) => x.button), ['rew', 'playpause', 'ff', 'stop'])
    assert.deepEqual(lay.groups.side.map((x) => x.button), ['prev', 'next', 'subs', 'audio'])
    assert.equal(lay.hidden.length, 0, 'в правке «скрытых» нет — остальное через «+ Добавить»')
    assert.ok(lay.addable.some((x) => x.id === 'ug.power2') && lay.addable.every((x) => UG_OFF.has(x.id)))
    assert.ok(!UG_KEYS.some((x) => /SmartTube|Kodi|Netflix|Избранное/.test(x.label)), 'неустановленные приложения и «Избранное» без команды — не в наборе')
  })
  it('прежняя раскладка вкладки (блоки nav/btns/vol) не ломает экран', () => {
    const old = { v: 1, blocks: [{ id: 'btns', title: 'x', items: ['tv.power', 'ugoos.power'] }], gone: [], hidden: [] }
    assert.equal(ugLayout(old as never).groups.keys.length, 14)
  })
  it('скрыть / добавить / сдвинуть — без повторов', () => {
    const h = ugWithHidden(null, 'ug.info', true)
    assert.ok(!ugLayout(h).groups.keys.some((x) => x.id === 'ug.info'))
    const a = ugWithAdded(h, 'ug.cursor')
    assert.equal(ugLayout(a).groups.keys.at(-1)?.id, 'ug.cursor')
    const s = ugWithShift(null, 'ug.power', 1)
    assert.equal(ugLayout(s).groups.keys[1].id, 'ug.power')
    const all = [...a.blocks.flatMap((b) => b.items), ...(a.hidden ?? [])]
    assert.equal(new Set(all).size, all.length)
    assert.deepEqual(ugPlace(null, 'ug.home'), { index: 1, total: 14 })
  })
  it('питание: состояние бокса и явный SLEEP / WAKEUP вместо переключателя POWER', () => {
    assert.equal(ugPower({ online: true, awake: true }), 'on')
    assert.equal(ugPower({ online: true, awake: false }), 'off')
    assert.equal(ugPower({ online: false, awake: null }), 'off')
    assert.equal(ugPower({ online: true, awake: null }), null)
    assert.equal(ugPower(undefined), null)
    assert.equal(ugPowerKey('POWER', 'on'), 'SLEEP')
    assert.equal(ugPowerKey('POWER', 'off'), 'WAKEUP')
    assert.equal(ugPowerKey('POWER', null), 'POWER')
    assert.equal(ugPowerKey('HOME', 'on'), 'HOME')
  })
})
