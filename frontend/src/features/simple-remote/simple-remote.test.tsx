/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Простой пульт (Smart Life) на мок-привязках: у каждой кнопки трёх раскладок есть команда, кнопка уходит своему
// устройству, панели «123»/«Подробнее» закрыты по умолчанию и открываются, режим «Настроить пульт» не нажимает.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { MOCK_CFG } from '@/features/receiver/remote-mock'
import { TV_CFG } from '@/features/tv-remote/tv-mock'
import { UGOOS_CFG } from '@/features/ugoos/ugoos-mock'
import type { DeviceApi, Devices } from './devices'
import { isPanelKey, MARANTZ, SAMSUNG, UGOOS, type CmdKey, type RemoteLayout, type Row } from './layouts'
import { RemoteBody } from './simple-remote'

const api = (cfg: DeviceApi['cfg']): DeviceApi => ({ cfg, isError: false, save: () => {}, press: () => {}, repeatable: () => false })
const DEVICES: Devices = { tv: api(TV_CFG), receiver: api(MOCK_CFG), ugoos: api(UGOOS_CFG) }
const html = (layout: RemoteLayout, over: { configure?: boolean; panel?: string } = {}) =>
  renderToStaticMarkup(<RemoteBody layout={layout} devices={DEVICES} configure={over.configure ?? false} onPick={() => {}} initialPanel={over.panel ?? null} />)

const rowKeys = (r: Row): CmdKey[] =>
  r.kind === 'dpad' ? [r.pad.up, r.pad.down, r.pad.left, r.pad.right, r.pad.ok, ...(r.left?.rocker ?? []), ...(r.right ?? []), ...(r.corners ?? [])] : r.keys.filter((k): k is CmdKey => !isPanelKey(k))
const cmdKeys = (l: RemoteLayout) => [...l.rows.flatMap(rowKeys), ...l.panels.flatMap((p) => p.rows.flatMap(rowKeys))]
/** data-key + data-device + data-command каждой отрисованной кнопки */
const rendered = (h: string) => [...h.matchAll(/data-key="([^"]+)" data-device="([^"]+)" data-command="([^"]*)"/g)].map((m) => ({ id: m[1], device: m[2], command: m[3] }))

describe('простой пульт: раскладки', () => {
  for (const layout of [SAMSUNG, MARANTZ, UGOOS]) {
    it(`${layout.id}: у каждой кнопки (и в панелях) есть команда своего устройства`, () => {
      for (const k of cmdKeys(layout)) {
        assert.ok(layout.devices.includes(k.device), `${k.id}: устройство ${k.device} не объявлено в раскладке`)
        const cmd = DEVICES[k.device]!.cfg!.bindings[k.id]
        assert.ok(typeof cmd === 'string' && cmd.length > 0, `${layout.id}: ${k.device}/${k.id} без команды`)
      }
    })
    it(`${layout.id}: на корпусе нарисованы все кнопки рядов, панели закрыты`, () => {
      const h = html(layout)
      const want = layout.rows.flatMap(rowKeys)
      assert.equal(rendered(h).length, want.length)
      assert.ok(!h.includes('data-open-panel'))
      for (const r of rendered(h)) assert.notEqual(r.command, '', `${r.device}/${r.id}`)
    })
  }
  it('Samsung: «123» и «Подробнее» открывают свои панели с цифрами и доп. кнопками', () => {
    assert.match(html(SAMSUNG), /data-panel="digits"[\s\S]*data-panel="more"/)
    const digits = html(SAMSUNG, { panel: 'digits' })
    assert.match(digits, /data-open-panel="digits"/)
    for (let n = 0; n <= 9; n++) assert.ok(digits.includes(`data-key="num-${n}" data-device="tv" data-command="KEY_${n}"`), `num-${n}`)
    const more = html(SAMSUNG, { panel: 'more' })
    for (const id of ['p-up', 'p-down', 'ch-list', 'guide', 'tools', 'exit', 'color-a', 'color-d']) assert.ok(more.includes(`data-key="${id}"`), id)
  })
  it('Samsung: новые кнопки — свои ключи (Домой, Приложения, ⏮/⏭), Display = INFO', () => {
    const r = rendered(html(SAMSUNG))
    const cmd = (id: string) => r.find((x) => x.id === id)?.command
    assert.equal(cmd('home'), 'KEY_HOME')
    assert.equal(cmd('apps'), 'KEY_APP_LIST')
    assert.equal(cmd('prev'), 'KEY_REWIND_')
    assert.equal(cmd('next'), 'KEY_FF_')
    assert.equal(cmd('info'), 'KEY_INFO')
  })
  it('Marantz: входы по соответствию со старым пультом, режимы и Smart Select', () => {
    const r = rendered(html(MARANTZ))
    const cmd = (id: string) => r.find((x) => x.id === id)?.command
    assert.deepEqual(
      ['in-game', 'in-tv', 'in-mplay', 'in-cblsat', 'in-bd', 'in-aux'].map(cmd),
      ['SIGAME', 'SITV', 'SIMPLAY', 'SISAT/CBL', 'SIBD', 'SIAUX1'],
    )
    assert.deepEqual(['sm-movie', 'sm-music', 'sm-game', 'ss-1', 'ss-2', 'ss-3'].map(cmd), ['MSMOVIE', 'MSMUSIC', 'MSGAME', 'MSQUICK1', 'MSQUICK2', 'MSQUICK3'])
    assert.deepEqual(['info', 'option', 'back', 'setup', 'enter'].map(cmd), ['MNINF', 'MNOPT', 'MNRTN', 'MENUTOGGLE', 'MNENT'])
  })
  it('UGOOS: громкость — ресивер Marantz, «Питание телевизора» — ТВ, остальное — бокс по ADB', () => {
    const r = rendered(html(UGOOS))
    const by = (device: string, id: string) => r.find((x) => x.device === device && x.id === id)?.command
    assert.equal(by('receiver', 'vol-up'), 'MVUP')
    assert.equal(by('receiver', 'vol-down'), 'MVDOWN')
    assert.equal(by('tv', 'power'), 'KEY_POWER')
    assert.equal(by('ugoos', 'power'), 'POWER')
    assert.equal(by('ugoos', 'ok'), 'DPAD_CENTER')
    assert.ok(!r.some((x) => x.device === 'ugoos' && x.id.startsWith('vol-')), 'громкость бокса на пульте не используется')
    assert.match(html(UGOOS, { panel: 'more' }), /data-key="mute" data-device="receiver" data-command="MUTOGGLE"/)
  })
  it('режим «Настроить пульт»: кнопки с командой — в рамке настройки (outline), не приглушены', () => {
    const h = html(MARANTZ, { configure: true })
    assert.match(h, /data-key="vol-up"[^>]*outline-dashed/)
    assert.ok(!/data-key="vol-up"[^>]*aria-disabled="true"/.test(h))
  })
  it('кнопка без назначенной команды приглушена и помечена, а не исчезает', () => {
    const cfg = { ...TV_CFG, bindings: { ...TV_CFG.bindings, home: null } }
    const h = renderToStaticMarkup(<RemoteBody layout={SAMSUNG} devices={{ tv: api(cfg) }} configure={false} onPick={() => {}} />)
    assert.match(h, /data-key="home"[^>]*aria-disabled="true"[^>]*title="Домой — команда не назначена"/)
  })
})
