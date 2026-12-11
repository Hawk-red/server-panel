// Подсветка пунктов группы «Пульт» в боковом меню (/media-control?tab=…) и имя страницы для «На экран Домой».
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { pageName, type NavTitle } from './manifest-link.ts'
import { isSearchItemActive } from './nav-active.ts'

describe('пункты «Пульта» в меню', () => {
  const on = (href: string, tab: string) => isSearchItemActive(href, '/media-control', { tab })
  it('активна ровно своя вкладка', () => {
    assert.equal(on('/media-control?tab=marantz', 'marantz'), true)
    assert.equal(on('/media-control?tab=marantz', 'samsung'), false)
  })
  it('без ?tab= — UNIVERSAL; старые значения — их новые вкладки', () => {
    assert.equal(on('/media-control', 'universal'), true)
    assert.equal(on('/media-control?tab=tv', 'samsung'), true)
    assert.equal(on('/media-control?tab=receiver', 'marantz'), true)
    assert.equal(on('/media-control?tab=мусор', 'universal'), true)
  })
  it('на других страницах не активна', () => {
    assert.equal(on('/media?tab=marantz', 'marantz'), false)
    assert.equal(isSearchItemActive('/network?tab=devices', '/network', { tab: 'devices' }), true)
    assert.equal(isSearchItemActive('/network?tab=x', '/network', { tab: 'devices' }), false)
  })
  it('имя для «На экран Домой»: UNIVERSAL — «Пульт», остальные — название пункта меню', () => {
    const nav: NavTitle[] = [
      { url: '/media-control', title: 'UNIVERSAL', search: { tab: 'universal' } },
      { url: '/media-control', title: 'MARANTZ', search: { tab: 'marantz' } },
    ]
    assert.equal(pageName('/media-control', '', nav), 'Пульт')
    assert.equal(pageName('/media-control', '?tab=marantz', nav), 'MARANTZ')
  })
})
