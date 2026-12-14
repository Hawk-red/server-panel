import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { inputLook } from './marantz-inputs.ts'

// плитки владельца (universal.remote.tv / receiver) в упрощённом виде
const UNI = [
  { source: 'receiver', label: 'TV', icon: 'monitor', color: 'slate', resolved: 'SITV' },
  { source: 'receiver', label: 'IPAD', icon: 'monitor', color: 'slate', resolved: 'SISAT/CBL' },
  { source: 'receiver', label: 'MacMini 🍏', icon: 'monitor', color: 'slate', resolved: 'SIMPLAY' },
  { source: 'scene', label: 'PS4 Pro ⚽️', icon: 'gamepad', color: 'violet', resolved: 'scene.ps4_pro' },
  { source: 'scene', label: 'ANDROID', icon: 'smartphone', color: 'orange', resolved: 'scene.android' },
  { source: 'receiver', label: 'Ушла', icon: 'tv', color: 'red', resolved: null },
] as const

describe('MARANTZ: вид плиток входов как на UNIVERSAL', () => {
  it('та же команда входа — значок и цвет плитки UNIVERSAL', () => {
    assert.deepEqual(inputLook({ code: 'MPLAY', name: 'MacMini' }, [...UNI]), { icon: 'monitor', color: 'slate', from: 'universal' })
    assert.deepEqual(inputLook({ code: 'SAT/CBL', name: 'IPAD' }, [...UNI]), { icon: 'monitor', color: 'slate', from: 'universal' })
  })
  it('без своей кнопки — по слову в подписи (Android, PS4), иначе по типу входа', () => {
    assert.deepEqual(inputLook({ code: 'BD', name: 'ANDROID' }, [...UNI]), { icon: 'smartphone', color: 'orange', from: 'name' })
    assert.equal(inputLook({ code: 'GAME', name: 'GAME' }, [...UNI]).icon, 'gamepad')
    assert.equal(inputLook({ code: 'IRADIO', name: 'Internet Radio' }, [...UNI]).icon, 'radio')
    assert.equal(inputLook({ code: 'AUX1', name: 'FRONT' }, [...UNI]).icon, 'socket')
    assert.equal(inputLook({ code: 'TUNER', name: 'TUNER' }, []).icon, 'radio')
    assert.equal(inputLook({ code: 'X', name: 'Ушла' }, [...UNI]).from, 'type', 'недоступная плитка не в счёт')
  })
})
