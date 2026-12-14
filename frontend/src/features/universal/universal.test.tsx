/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Универсальный пульт на мок-данных: два столбца, их начальные наборы, серые плитки, режим «Изменить», добавление и удаление.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { performToggle, withControlState, type SmartHomeData } from '@/lib/smarthome'
import { filterItems, SOURCE_LABEL, removeButton, stripView, upsertButton, draftButton, uniStatus, uniSwitchState, UNI_COLUMNS, UNI_COLUMN_TITLE, type UniButtonView } from '@/lib/universal-pad'
import { UniversalPad } from './universal-pad'
import { RECEIVER_ON, SWITCH_STATES, TV_ON, UNI_DATA, UNI_RECEIVER, UNI_TV } from './universal-mock'
import { resolvePad, type PadSaved } from '@/lib/pad'
import { migrateLedc, universalDef } from './universal-layout'
import { LED_BLOCK, ledItems } from './led-pad'
import { VOLUME_BLOCK, volumeItems, volumeOrder } from './volume-pad'

const ORDER = ['ff0000', 'ff8000', 'ffff00', '00ff00', '00ffff', '0000ff', '9900ff', 'ff33cc', 'ffffff', 'pipette']
const EXT = [{ blocks: [VOLUME_BLOCK], items: volumeItems({}) }, { blocks: [LED_BLOCK], items: ledItems('a', ORDER) }]

const noop = () => {}
const st = { receiver: RECEIVER_ON, tv: TV_ON, switches: SWITCH_STATES }
const html = (over: { buttons?: UniButtonView[]; editing?: boolean; st?: typeof st; busy?: Set<string> } = {}) =>
  renderToStaticMarkup(<UniversalPad buttons={over.buttons ?? UNI_TV} st={over.st ?? st} editing={over.editing ?? false} busy={over.busy} onPress={noop} onEdit={noop} onRemove={noop} />)
const state = (h: string, id: string) => new RegExp(`data-tile="${id}"[^>]*data-state="(\\w+)"`).exec(h)?.[1]
const tile = (h: string, id: string) => new RegExp(`<button[^>]*data-tile="${id}"[^>]*>`).exec(h)?.[0] ?? ''
// Весь блок плитки (кнопка + бейдж-индикатор справа от неё, если выключатель) — до начала следующей плитки
const tileBlock = (h: string, id: string) => {
  const start = h.indexOf(`data-tile="${id}"`)
  const next = h.indexOf('data-tile="', start + 1)
  return h.slice(start, next === -1 ? h.length : next)
}
const sw = (id: string): UniButtonView => UNI_TV.find((b) => b.id === id)!

describe('универсальный пульт: два столбца', () => {
  it('столбцы называются TV, MARANTZ и Выключатели', () => {
    assert.deepEqual([...UNI_COLUMNS], ['tv', 'receiver', 'switches'])
    assert.deepEqual(UNI_COLUMNS.map((c) => UNI_COLUMN_TITLE[c]), ['TV', 'MARANTZ', 'Выключатели'])
    assert.deepEqual([...new Set(UNI_RECEIVER.map((b) => b.source))], ['receiver'])
    assert.deepEqual([...new Set(UNI_TV.map((b) => b.source))], ['tv', 'scene', 'switch'])
  })
  it('левый столбец: питание, громкость, Mute, источник, каналы, стрелки с ENTER, RETURN/EXIT/MENU/INFO, play/pause', () => {
    const h = html({ buttons: UNI_TV })
    for (const id of ['tv-power', 'tv-source', 'tv-vol-up', 'tv-vol-down', 'tv-mute', 'tv-ch-up', 'tv-ch-down', 'tv-up', 'tv-down', 'tv-left', 'tv-right', 'tv-enter', 'tv-return', 'tv-exit', 'tv-menu', 'tv-info', 'tv-play', 'tv-pause']) {
      assert.ok(h.includes(`data-tile="${id}"`), id)
    }
  })
  it('правый столбец: питание, громкость, Mute, входы живого списка, режимы звука и Smart Select 1–4', () => {
    const h = html({ buttons: UNI_RECEIVER })
    for (const id of ['av-power', 'av-vol-up', 'av-vol-down', 'av-mute']) assert.ok(h.includes(`data-tile="${id}"`), id)
    assert.equal((h.match(/data-tile="av-in-/g) ?? []).length, 3)
    assert.equal((h.match(/data-tile="av-sm-/g) ?? []).length, 5)
    assert.equal((h.match(/data-tile="av-ss-/g) ?? []).length, 4)
    assert.ok(h.includes('Pure Direct') && h.includes('Movie') && h.includes('Music') && h.includes('Game') && h.includes('MCH Stereo'))
  })
  it('команда плитки видна в разметке, подписи — свои', () => {
    assert.match(html({ buttons: UNI_RECEIVER }), /data-tile="av-vol-up" data-command="MVUP"/)
    assert.match(html({ buttons: UNI_TV }), /data-tile="tv-enter" data-command="KEY_ENTER"/)
    assert.ok(html({ buttons: UNI_RECEIVER }).includes('Громче'))
  })
  it('серые — только без назначенной команды; статус устройства/сцены на нажатие не влияет', () => {
    const h = html({ buttons: UNI_RECEIVER })
    assert.equal(state(h, 'av-in-tv'), 'on')
    assert.equal(state(h, 'av-in-satcbl'), 'on') // такого входа нет в живом списке ресивера — но команда есть, кнопка активна
    const noCmd: UniButtonView = { ...UNI_RECEIVER[1], id: 'uni-x', resolved: null, available: false, title: 'без команды' }
    const offScene: UniButtonView = { ...UNI_TV.find((b) => b.source === 'scene')!, id: 'uni-y', available: false }
    const h2 = html({ buttons: [noCmd, offScene] })
    assert.equal(state(h2, 'uni-x'), 'off')
    assert.equal(state(h2, 'uni-y'), 'on') // сцена отмечена недоступной на сервере — кнопка всё равно активна
    assert.match(h2, /команда не назначена/)
  })
  it('выключенный ресивер и молчащий ТВ — как у ИК-пульта: активны все кнопки, не только питание', () => {
    const off = { receiver: { ...RECEIVER_ON, power: 'STANDBY' as const }, tv: { ...TV_ON, online: false } }
    const hr = html({ buttons: UNI_RECEIVER, st: off })
    const ht = html({ buttons: UNI_TV, st: off })
    assert.equal(state(hr, 'av-power'), 'on')
    assert.equal(state(ht, 'tv-power'), 'on') // ТВ включит сцена
    assert.equal(state(hr, 'av-vol-up'), 'on')
    assert.equal(state(ht, 'tv-up'), 'on')
  })
  it('режим «Изменить»: у каждой плитки меню действий, нажатие не шлёт команду', () => {
    const h = html({ buttons: UNI_TV, editing: true })
    assert.equal((h.match(/data-state="edit"/g) ?? []).length, UNI_TV.length)
    assert.equal((h.match(/Действия с кнопкой/g) ?? []).length, UNI_TV.length)
    assert.ok(!html({ buttons: UNI_TV }).includes('Действия с кнопкой'))
  })
  it('пустой пульт подсказывает, что делать', () => {
    assert.match(html({ buttons: [] }), /Кнопок нет/)
  })
})

describe('универсальный пульт: плитки-выключатели', () => {
  it('включённый — залит цветом и «вкл», выключенный — приглушён и «выкл»', () => {
    const h = html({ buttons: [sw('sw-tv-socket'), sw('sw-balcon')] })
    assert.match(h, /data-tile="sw-tv-socket"[^>]*data-switch="on"/)
    assert.match(h, /data-tile="sw-balcon"[^>]*data-switch="off"/)
    assert.equal(state(h, 'sw-tv-socket'), 'on')
    assert.equal(state(h, 'sw-balcon'), 'on') // нажимается: «выключен» — это состояние реле, а не плитки
    assert.ok(tile(h, 'sw-tv-socket').includes('bg-fuchsia-600'))
    assert.ok(tile(h, 'sw-balcon').includes('bg-muted')) // приглушённая
    // единый бейдж статуса (StatusText) и для «вкл», и для «выкл» — без различия по значку/типу устройства
    assert.match(tileBlock(h, 'sw-tv-socket'), />ON</)
    assert.ok(tileBlock(h, 'sw-tv-socket').includes('text-emerald-500'))
    assert.match(tileBlock(h, 'sw-balcon'), />OFF</)
    assert.ok(tileBlock(h, 'sw-balcon').includes('text-red-500'))
    assert.ok(!tileBlock(h, 'sw-balcon').includes('bg-background/90')) // без плашки-фона под текстом
    assert.match(tile(h, 'sw-tv-socket'), /aria-pressed="true"/)
    assert.match(tile(h, 'sw-balcon'), /aria-pressed="false"/)
  })
  it('недоступный выключатель — кнопка всё равно нажимаема (gating снят), тот же бейдж «OFF», что и у просто выключенного', () => {
    const h = html({ buttons: [sw('sw-lamp')] })
    assert.equal(state(h, 'sw-lamp'), 'on')
    assert.match(tile(h, 'sw-lamp'), /aria-disabled="false"/)
    assert.deepEqual(uniStatus(sw('sw-lamp'), st), { enabled: true, reason: null })
    assert.equal(uniSwitchState(sw('sw-lamp'), st), 'unavailable') // статус для бейджа считается отдельно от нажимаемости
    assert.match(tileBlock(h, 'sw-lamp'), />OFF</)
  })
  it('пока состояний нет — берётся доступность с сервера', () => {
    const bare = { receiver: RECEIVER_ON, tv: TV_ON }
    assert.equal(uniSwitchState(sw('sw-balcon'), bare), 'unknown')
    assert.equal(uniStatus(sw('sw-balcon'), bare).enabled, true)
    assert.equal(uniSwitchState({ ...sw('sw-balcon'), available: false }, bare), 'unavailable')
  })
  it('пока запрос в полёте, плитка заблокирована', () => {
    const h = html({ buttons: [sw('sw-tv-socket')], busy: new Set([sw('sw-tv-socket').resolved!]) })
    assert.match(tile(h, 'sw-tv-socket'), /aria-disabled="true"/)
    assert.match(h, /animate-spin/)
  })
  it('в режиме «Изменить» состояние не показывается, плитка открывает правку', () => {
    const h = html({ buttons: [sw('sw-tv-socket')], editing: true })
    assert.equal(state(h, 'sw-tv-socket'), 'edit')
    assert.ok(!tileBlock(h, 'sw-tv-socket').includes('>ON<')) // бейдж статуса скрыт в режиме правки
    assert.match(h, /Действия с кнопкой/)
  })
})

describe('универсальный пульт: переключение выключателя', () => {
  const data = (state: 'on' | 'off' | 'unavailable'): SmartHomeData =>
    ({ devices: [{ id: 1, name: 'SonOff', ha: { controls: [{ entityId: 'switch.sonoff_sonoff_100094626b_1', name: 'Balcon', state }], summary: { text: 'выключено', tone: 'off', extras: [] } } }], hidden: [], groups: [], scenes: [], ha: {}, now: 0 }) as unknown as SmartHomeData
  const entity = 'switch.sonoff_sonoff_100094626b_1'

  it('ответ сервера подставляется сразу (без ожидания опроса)', async () => {
    let cache = data('off')
    const seen: string[] = []
    const r = await performToggle(
      {
        get: () => cache,
        set: (d) => (cache = d),
        post: async (id, action) => {
          seen.push(`${id}:${action}`)
          return { state: 'on', confirmed: true }
        },
      },
      entity,
      true,
    )
    assert.deepEqual(seen, [`${entity}:on`])
    assert.equal(r.state, 'on')
    assert.equal(cache.devices[0].ha?.controls?.[0].state, 'on')
  })
  it('при ошибке состояние откатывается, ошибка пробрасывается для toast', async () => {
    let cache = data('on')
    await assert.rejects(
      performToggle(
        {
          get: () => cache,
          set: (d) => (cache = d),
          post: async () => {
            throw new Error('Устройство недоступно')
          },
        },
        entity,
        false,
      ),
      /недоступно/,
    )
    assert.equal(cache.devices[0].ha?.controls?.[0].state, 'on') // как было
  })
  it('вкладка переключает на противоположное и ходит только в общий маршрут «Умного дома»', () => {
    const src = readFileSync(new URL('./index.tsx', import.meta.url), 'utf8')
    assert.match(src, /'\/smarthome\/ha\/toggle'/)
    assert.match(src, /performToggle\(/)
    assert.match(src, /controlStateOf\(qc\.getQueryData<SmartHomeData>\(key\), entityId\) !== 'on'/)
    assert.match(src, /refetchInterval: 3000/)
    assert.ok(!/ConfirmDialog|вы уверены/i.test(src)) // подтверждений нет
    assert.equal(withControlState(data('off'), entity, 'on').devices[0].ha?.controls?.[0].state, 'on')
  })
})

describe('универсальный пульт: правка состава', () => {
  const list = UNI_TV.map(stripView)
  it('добавление кладёт плитку в конец, правка — на место', () => {
    const fresh = draftButton('tv', { command: 'num-1', title: 'Цифра 1' }, list)
    const added = upsertButton(list, fresh)
    assert.equal(added.length, list.length + 1)
    assert.equal(added.at(-1)?.command, 'num-1')
    const renamed = upsertButton(added, { ...fresh, label: 'Первый канал' })
    assert.equal(renamed.length, added.length)
    assert.equal(renamed.at(-1)?.label, 'Первый канал')
  })
  it('удаление убирает одну плитку и не трогает остальные', () => {
    const left = removeButton(list, 'tv-mute')
    assert.equal(left.length, list.length - 1)
    assert.ok(!left.some((b) => b.id === 'tv-mute'))
    assert.deepEqual(removeButton(list, 'нет-такой'), list)
  })
  it('в справочнике добавления — кнопки обоих пультов, сцены и выключатели', () => {
    assert.ok(UNI_DATA.catalog.receiver.length > 0 && UNI_DATA.catalog.tv.length > 0 && UNI_DATA.catalog.scenes.length > 0)
    assert.ok(UNI_DATA.catalog.switches.length > 0)
    assert.deepEqual(UNI_DATA.catalog.switches.map((x) => x.title), ['Balcon', 'Lamp', 'TV  &  MARANTZ', 'ML'])
  })
  it('диалог «Добавить кнопку»: четвёртый источник «Выключатели» с поиском по каналу и устройству', () => {
    const src = readFileSync(new URL('./dialogs.tsx', import.meta.url), 'utf8')
    assert.match(src, /\['receiver', 'tv', 'scene', 'switch'\] as const/)
    assert.match(src, /catalog\.switches/)
    assert.equal(SOURCE_LABEL.switch, 'Выключатели')
    assert.deepEqual(filterItems(UNI_DATA.catalog.switches, 'balcon').map((x) => x.command), ['switch.sonoff_sonoff_100094626b_1'])
    assert.deepEqual(filterItems(UNI_DATA.catalog.switches, 'люстра').map((x) => x.command), ['light.ml']) // по имени устройства
    assert.equal(filterItems(UNI_DATA.catalog.switches, 'marantz').length, 1)
    assert.equal(filterItems(UNI_DATA.catalog.switches, '').length, UNI_DATA.catalog.switches.length)
  })
  it('новая плитка-выключатель: значок вилки у розетки, лампочка у света', () => {
    const socket = draftButton('switch', { command: 'switch.tv_marantz_sonoff_1000d31d6d', title: 'TV  &  MARANTZ' }, [])
    assert.equal(socket.icon, 'socket')
    assert.equal(socket.source, 'switch')
    assert.equal(draftButton('switch', { command: 'light.lamp', title: 'Лампа' }, []).icon, 'lightbulb')
  })
  it('столбцы правятся независимо: своё добавление (меню блока «Изменить раскладку»), сохранение и сброс по столбцу', () => {
    const src = readFileSync(new URL('./index.tsx', import.meta.url), 'utf8')
    assert.match(src, /api\.put<UniData>\(`\/universal\/remote\/\$\{v\.column\}`, \{ buttons: v\.buttons \}\)/)
    assert.match(src, /api\.post<UniData>\(`\/universal\/remote\/\$\{column\}\/reset`\)/)
    assert.match(src, /defaultSource=\{adding\.column === 'switches' \? 'switch' : adding\.column\}/) // диалог предлагает кнопки своего устройства
    assert.match(src, /label: `Добавить кнопку «\$\{UNI_COLUMN_TITLE\[c\]\}»`, onSelect: \(\) => setAdding\(\{ column: c \}\)/)
    assert.match(src, /upsertButton\(data\.columns\[editTile\.column\]\.buttons\.map\(stripView\), v\)/)
  })
  it('страница — движок раскладки (PadPage): TV, MARANTZ и Выключатели — квадратные блоки; LED и Громкость — элементы движка, не виджеты; Deye и TOWER — не здесь', () => {
    const src = readFileSync(new URL('./index.tsx', import.meta.url), 'utf8')
    assert.match(src, /<PadPage/)
    assert.ok(!/SortableBlocks|VolumeControl/.test(src), 'ни старого списка блоков, ни цельной капсулы-виджета')
    assert.ok(!/DeyeCard|TowerCard|useTowerPad/.test(src), 'Deye и TOWER — свои вкладки')
    const lay = readFileSync(new URL('./universal-layout.tsx', import.meta.url), 'utf8')
    for (const id of ['tv', 'rx', 'sw']) assert.match(lay, new RegExp(`id: '${id}'[^\n]*square: true`), id)
    assert.ok(!VOLUME_BLOCK.widget && !LED_BLOCK.widget, 'блоки не виджеты: кнопки внутри двигаются')
    assert.ok(LED_BLOCK.square, 'LED: автоподбор квадратов на всю ширину')
    assert.ok(!/id: 'deye'/.test(lay))
  })
  it('элементы LED: все кнопки отдельными элементами; фейдер — столбец во всю высоту; вид меняет состав', () => {
    const a = ledItems('a', ORDER).map((i) => i.id)
    for (const id of ['led.light', 'led.dark', 'led.dream', 'led.low', 'led.mid', 'led.high', 'led.c-ff0000', 'led.c-ffffff', 'led.pick', 'led.sat', 'led.seg', 'led.bright']) assert.ok(a.includes(id), id)
    assert.equal(a.length, 6 + ORDER.length + 3)
    assert.deepEqual(ledItems('a', ORDER).find((i) => i.id === 'led.bright')!.size, { w: 1, h: 0 })
    assert.equal(a.at(-1), 'led.bright', 'фейдер последним — у правого края')
    const b = ledItems('b', ORDER).map((i) => i.id)
    assert.equal(b[0], 'led.ring')
    assert.ok(!b.includes('led.c-ff0000') && b.includes('led.c-ffffff') && b.includes('led.pick'), 'в «Кольце» цвета — на круге, остаются белый и «Свой»')
    assert.ok(ledItems('c', ORDER).some((i) => i.id === 'led.c-ff0000'))
    assert.ok(ledItems('a', ORDER).every((i) => i.home === 'led' && !i.widget))
  })
  it('элементы «Громкости»: заголовок, число, капсула, «Заглушить», Mute, питание; порядок — из свободной раскладки владельца', () => {
    assert.deepEqual(volumeOrder({}), ['vol.title', 'vol.number', 'vol.capsule', 'vol.duck', 'vol.mute', 'vol.power'])
    // владелец поставил Mute слева, «Заглушить» справа, питание — над капсулой
    const own = volumeOrder({ mute: { x: 10, y: 92 }, duck: { x: 90, y: 92 }, power: { x: 88, y: 5 }, title: { x: 10, y: 4 } })
    assert.deepEqual(own, ['vol.title', 'vol.power', 'vol.number', 'vol.capsule', 'vol.mute', 'vol.duck'])
    const cap = volumeItems({}).find((i) => i.id === 'vol.capsule')!
    assert.deepEqual(cap.size, { w: 0, h: 6 })
  })
  it('блок LED: три вида значками (не цифрами), все функции; отправка по отпусканию, свой цвет — по событию change', () => {
    const src = readFileSync(new URL('./led-block.tsx', import.meta.url), 'utf8')
    for (const fn of ["which='light'", "which='dark'", '<Dream', '<Sens', "k='saturation'", "k='segments'", 'ColorPick', '<Fader', '<HueRing']) assert.ok(src.includes(fn), fn)
    assert.match(src, /SLIDERS = \[\s*\{ k: 'brightness'[^]*\{ k: 'saturation'[^]*\{ k: 'segments'/, 'порядок бегунков: Яркость, Насыщенность, Сегменты')
    assert.match(src, /'\/led\/remote\/skin'/)
    assert.match(src, /SKIN_ICON: Record<LedSkin, LucideIcon>/)
    assert.ok(!/data-led-skin[^>]*>\s*\{s\}/.test(src), 'на кнопках вида — значки, не цифры')
    assert.match(src, /addEventListener\('change'/)
    assert.ok(!/type='color'[^>]*onChange/.test(src), 'пикер не шлёт цвет на каждое движение')
    assert.match(src, /onPointerUp=\{[^]*?c\.send\(\{ action: 'color', value: hueHex\(h\) \}/)
  })
  it('вкладка сохраняет только модель кнопки и шлёт команды прежними маршрутами', () => {
    const src = readFileSync(new URL('./index.tsx', import.meta.url), 'utf8')
    assert.match(src, /buttons\.map\(stripView\)/)
    assert.match(src, /send\(b\.resolved/)
    assert.match(src, /tvPress\(b\.id, b\.resolved\)/)
    assert.match(src, /'\/smarthome\/ha\/scene'/)
    assert.ok(!/api\.post\('\/receiver/.test(src))
  })
})

describe('UNIVERSAL: сохранённая раньше раскладка с блоками «LED лента» и «LED цвет» (2026-12-14)', () => {
  const OLD: PadSaved = {
    v: 1,
    blocks: [
      { id: 'led', title: 'LED лента', items: ['led.light', 'led.dark', 'led.dream'], cols: 3, cell: 96 },
      { id: 'ledc', title: 'LED цвет', items: ['led.sens', 'led.colors'], cols: 4, cell: 40 },
    ],
    wide: [
      { id: 'tv', x: 0, y: 0, w: 4, h: 10 },
      { id: 'led', x: 0, y: 17, w: 4, h: 4 },
      { id: 'ledc', x: 4, y: 10, w: 4, h: 11 },
    ],
    narrow: ['tv', 'led', 'ledc'],
  }
  it('старое: расположение по умолчанию, LED-блоки и led.* убраны, исходное не мутируется; новое сохранённое не трогается', () => {
    const m = migrateLedc(OLD)
    assert.equal(m.wide, undefined)
    assert.equal(m.narrow, undefined)
    assert.deepEqual(m.blocks, [])
    assert.equal(OLD.wide?.length, 3, 'исходное не мутируется')
    const fresh: PadSaved = { v: 1, wide: [{ id: 'led', x: 0, y: 10, w: 8, h: 11 }] }
    assert.equal(migrateLedc(fresh), fresh)
  })
  it('старое сохранённое показывается раскладкой по умолчанию: выключатели квадратами над капсулой, LED под TV/MARANTZ', () => {
    const r = resolvePad(universalDef(UNI_DATA, EXT), { ...OLD, blocks: [{ id: 'sw', title: 'Свет', items: [], cols: 3, cell: 96 }, ...OLD.blocks!] })
    assert.deepEqual(r.wide.find((i) => i.id === 'sw'), { id: 'sw', x: 8, y: 0, w: 4, h: 4 })
    assert.deepEqual(r.wide.find((i) => i.id === 'led'), { id: 'led', x: 0, y: 6, w: 8, h: 15 })
    const sw = r.blocks.find((b) => b.id === 'sw')!
    assert.equal(sw.title, 'Свет')
    assert.equal(sw.cols, 4)
  })
  it('сохранённое с виджетами (led.block, volume): места по умолчанию, кнопки LED и громкости встают в свои блоки, подписи владельца остаются', () => {
    const saved: PadSaved = {
      v: 1,
      blocks: [
        { id: 'tv', title: 'Телик', items: ['tv.' + UNI_TV[0].id.toLowerCase()], cols: 4, cell: 96 },
        { id: 'led', title: 'LED', items: ['led.block'], cols: 1, cell: 48 },
        { id: 'volume', title: 'Громкость', items: ['volume'], cols: 1, cell: 48 },
      ],
      look: { ['tv.' + UNI_TV[0].id.toLowerCase()]: { label: 'ТВ' } },
      wide: [{ id: 'led', x: 0, y: 10, w: 8, h: 11 }],
    }
    const m = migrateLedc(saved)
    assert.equal(m.wide, undefined)
    const r = resolvePad(universalDef(UNI_DATA, EXT), saved)
    const led = r.blocks.find((b) => b.id === 'led')!
    assert.ok(!led.widget && led.items.includes('led.mid') && led.items.at(-1) === 'led.bright')
    assert.deepEqual(r.blocks.find((b) => b.id === 'volume')!.items, volumeOrder({}))
    assert.equal(r.blocks[0].title, 'Телик')
    assert.equal(Object.values(r.look)[0].label, 'ТВ')
    assert.deepEqual(r.wide.find((i) => i.id === 'led'), { id: 'led', x: 0, y: 6, w: 8, h: 15 })
    // новое сохранённое (кнопки LED уже элементы) — не трогается
    const fresh: PadSaved = { v: 1, blocks: [{ id: 'led', title: 'LED', items: ['led.mid', 'led.light'], cols: 7, cell: 96 }] }
    assert.equal(migrateLedc(fresh), fresh)
  })
  it('элементы LED и громкости двигаются движком: в другой блок, в «Скрытые» и обратно', async () => {
    const { moveTo, hide, unhide, whereIs } = await import('@/lib/pad')
    const def = universalDef(UNI_DATA, EXT)
    let r = resolvePad(def, null)
    r = moveTo(r, 'led.mid', 'led', 0)
    assert.equal(r.blocks.find((b) => b.id === 'led')!.items[0], 'led.mid')
    r = hide(r, 'led.mid')
    assert.equal(whereIs(r, 'led.mid'), 'hidden')
    r = unhide(r, def, 'led.mid')
    assert.equal(whereIs(r, 'led.mid'), 'led')
    r = moveTo(r, 'vol.mute', 'volume', 0)
    assert.equal(r.blocks.find((b) => b.id === 'volume')!.items[0], 'vol.mute')
    r = moveTo(r, 'vol.mute', 'tv')
    assert.equal(whereIs(r, 'vol.mute'), 'tv')
  })
  it('без сохранённого — новая раскладка: TV и MARANTZ рядом, выключатели над громкостью, LED под ними', () => {
    const r = resolvePad(universalDef(UNI_DATA, EXT), null)
    const at = (id: string) => r.wide.find((i) => i.id === id)
    assert.deepEqual(at('tv'), { id: 'tv', x: 0, y: 0, w: 4, h: 6 })
    assert.deepEqual(at('rx'), { id: 'rx', x: 4, y: 0, w: 4, h: 6 })
    assert.deepEqual(at('sw'), { id: 'sw', x: 8, y: 0, w: 4, h: 4 })
    assert.deepEqual(at('led'), { id: 'led', x: 0, y: 6, w: 8, h: 15 })
    assert.deepEqual(at('volume'), { id: 'volume', x: 8, y: 4, w: 4, h: 17 })
  })
})
