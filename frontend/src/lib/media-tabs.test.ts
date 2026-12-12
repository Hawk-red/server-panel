import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isMediaTab, legacyReceiverTab, MEDIA_TABS, MEDIA_TAB_TITLES, parseMediaTab } from './media-tabs.ts'

describe('вкладки страницы «Медиа»', () => {
  it('семь вкладок в заданном порядке с названиями (Deye и TOWER — свои вкладки)', () => {
    assert.deepEqual([...MEDIA_TABS], ['universal', 'marantz', 'samsung', 'ugoos', 'volume', 'deye', 'tower'])
    assert.deepEqual(MEDIA_TABS.map((t) => MEDIA_TAB_TITLES[t]), ['UNIVERSAL', 'MARANTZ', 'TV', 'UGOOS', 'VOLUME', 'Deye', 'TOWER'])
  })
  it('?tab= разбирается; неизвестное и мусор → «Универсальный»', () => {
    for (const t of MEDIA_TABS) assert.equal(parseMediaTab(t), t)
    for (const v of [undefined, null, '', 'x', 'TV', 42, {}, '__proto__', 'toString', 'tv ']) assert.equal(parseMediaTab(v), 'universal')
    assert.equal(isMediaTab('samsung'), true)
    assert.equal(isMediaTab('tv'), false)
  })
  it('прежние вкладки: ТВ → «Samsung», ресиверные → «Marantz»', () => {
    for (const v of ['tv', 'tv-remote']) assert.equal(parseMediaTab(v), 'samsung', v)
    for (const v of ['receiver', 'receiver-remote', 'remote', 'control']) assert.equal(parseMediaTab(v), 'marantz', v)
  })
  it('старый /receiver без ?tab= → «Marantz»', () => {
    assert.equal(legacyReceiverTab(undefined), 'marantz')
    assert.equal(legacyReceiverTab(''), 'marantz')
    assert.equal(legacyReceiverTab('remote'), 'marantz')
    assert.equal(legacyReceiverTab('tv-remote'), 'samsung')
    assert.equal(legacyReceiverTab('мусор'), 'universal')
  })
})

import { readFileSync } from 'node:fs'
describe('страница «Медиа»: состав вкладок', () => {
  const hub = readFileSync(new URL('../features/media-hub/index.tsx', import.meta.url), 'utf8')
  it('каждая вкладка показывает своё содержимое; вкладки — группой «Пульт» в меню, шапки нет (Page bare)', () => {
    for (const v of ['universal', 'marantz', 'samsung', 'ugoos', 'volume']) assert.match(hub, new RegExp(`\\b${v}: \\(\\) =>`), v)
    assert.match(hub, /<Page bare /)
    assert.ok(!hub.includes('headerCenter'))
    assert.ok(hub.includes('<UniversalTab />'))
    assert.ok(hub.includes('<SamsungTab />'))
    assert.ok(hub.includes('<MarantzTab />'))
    assert.ok(hub.includes('<UgoosTab />'))
    assert.ok(hub.includes('<VolumeTab />'))
  })
  it('убранные вкладки в навигации не показываются', () => {
    for (const v of ['receiver', 'tv', 'receiver-remote', 'tv-remote']) assert.equal(new RegExp(`'?${v}'?: \\(\\) =>`).test(hub), false, v)
  })
  it('маршрут /media-control берёт вкладку из ?tab=', () => {
    const r = readFileSync(new URL('../routes/_authenticated/media-control/index.tsx', import.meta.url), 'utf8')
    assert.match(r, /validateSearch/)
    assert.match(r, /parseMediaTab\(s\.tab\)/)
  })
  it('старые адреса страниц ведут на новые вкладки', () => {
    const recv = readFileSync(new URL('../routes/_authenticated/receiver/index.tsx', import.meta.url), 'utf8')
    assert.match(recv, /redirect\(\{ to: '\/media-control', search: \{ tab: legacyReceiverTab\(search\.tab\) \}/)
    const rem = readFileSync(new URL('../routes/_authenticated/media/remote.tsx', import.meta.url), 'utf8')
    assert.match(rem, /search: \{ tab: 'marantz' \}/)
  })
})