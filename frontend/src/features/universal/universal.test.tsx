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
import { LED_PAD } from './led-pad'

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
  it('страница — движок раскладки (PadPage): TV и MARANTZ — квадратные блоки рядом, Выключатели — полоса на две колонки, LED — один блок-виджет; Громкость — блок-виджет на всю высоту; Deye и TOWER — не здесь', () => {
    const src = readFileSync(new URL('./index.tsx', import.meta.url), 'utf8')
    assert.match(src, /<PadPage/)
    assert.ok(!/SortableBlocks/.test(src), 'старого списка блоков нет')
    assert.match(src, /\[container-type:size\][^]*<VolumeControl fit \/>/)
    assert.ok(!/DeyeCard|TowerCard|useTowerPad/.test(src), 'Deye и TOWER — свои вкладки')
    const lay = readFileSync(new URL('./universal-layout.tsx', import.meta.url), 'utf8')
    for (const id of ['tv', 'rx']) assert.match(lay, new RegExp(`id: '${id}'[^\\n]*square: true[^\\n]*h: 6`), id)
    assert.match(lay, /id: 'sw'[^\n]*cols: 4[^\n]*wide: \{ x: 0, y: 6, w: 8, h: 4 \}/)
    assert.ok(!/id: 'sw'[^\n]*square/.test(lay), 'выключатели — полоса, не квадраты')
    assert.match(lay, /id: 'volume'[^\n]*h: 21[^\n]*widget: true/)
    const led = readFileSync(new URL('./led-pad.tsx', import.meta.url), 'utf8')
    assert.match(led, /id: 'led'[^\n]*widget: true[^\n]*wide: \{ x: 0, y: 10, w: 8, h: 11 \}/)
    assert.ok(!/id: 'ledc'/.test(led), 'блока «LED цвет» больше нет — всё в одном блоке LED')
    assert.ok(!/id: 'deye'/.test(lay))
  })
  it('блок LED: три вида значками (не цифрами), все функции; отправка по отпусканию, свой цвет — по событию change', () => {
    const src = readFileSync(new URL('./led-block.tsx', import.meta.url), 'utf8')
    for (const fn of ["which='light'", "which='dark'", '<Dream', '<Sens', 'usePalette', "k='saturation'", "k='segments'", 'ColorPick']) assert.ok(src.includes(fn), fn)
    assert.match(src, /SLIDERS = \[\s*\{ k: 'brightness'[^]*\{ k: 'saturation'[^]*\{ k: 'segments'/, 'порядок бегунков: Яркость, Насыщенность, Сегменты')
    assert.match(src, /'\/led\/remote\/skin'/)
    assert.match(src, /SKIN_ICON: Record<LedSkin, LucideIcon>/)
    assert.ok(!/data-led-skin[^>]*>\s*\{s\}/.test(src), 'на кнопках вида — значки, не цифры')
    assert.match(src, /addEventListener\('change'/)
    assert.ok(!/type='color'[^>]*onChange/.test(src), 'пикер не шлёт цвет на каждое движение')
    // кольцо: цвет уходит в onPointerUp (сколько запросов на одно ведение — проверяет Playwright по счётчику POST)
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
  it('старое сохранённое показывается раскладкой по умолчанию: выключатели полосой, LED на две колонки', () => {
    const r = resolvePad(universalDef(UNI_DATA, [LED_PAD]), { ...OLD, blocks: [{ id: 'sw', title: 'Свет', items: [], cols: 3, cell: 96 }, ...OLD.blocks!] })
    assert.deepEqual(r.wide.find((i) => i.id === 'sw'), { id: 'sw', x: 0, y: 6, w: 8, h: 4 })
    assert.deepEqual(r.wide.find((i) => i.id === 'led'), { id: 'led', x: 0, y: 10, w: 8, h: 11 })
    const sw = r.blocks.find((b) => b.id === 'sw')!
    assert.equal(sw.title, 'Свет')
    assert.equal(sw.cols, 4)
  })
  it('движок: LED — один блок-виджет с новым элементом, старые элементы led.* отброшены', () => {
    const def = universalDef(UNI_DATA, [LED_PAD])
    const r = resolvePad(def, OLD)
    const led = r.blocks.find((b) => b.id === 'led')!
    assert.ok(led.widget)
    assert.deepEqual(led.items, ['led.block'])
    assert.ok(!r.blocks.some((b) => b.id === 'ledc'))
    assert.ok(!r.hidden.some((id) => id.startsWith('led.')), 'в «Скрытых» нет мёртвых элементов')
  })
  it('без сохранённого — новая раскладка: TV и MARANTZ рядом, полоса выключателей, LED на ширину двух колонок', () => {
    const r = resolvePad(universalDef(UNI_DATA, [LED_PAD]), null)
    const at = (id: string) => r.wide.find((i) => i.id === id)
    assert.deepEqual(at('tv'), { id: 'tv', x: 0, y: 0, w: 4, h: 6 })
    assert.deepEqual(at('rx'), { id: 'rx', x: 4, y: 0, w: 4, h: 6 })
    assert.deepEqual(at('sw'), { id: 'sw', x: 0, y: 6, w: 8, h: 4 })
    assert.deepEqual(at('led'), { id: 'led', x: 0, y: 10, w: 8, h: 11 })
    assert.deepEqual(at('volume'), { id: 'volume', x: 8, y: 0, w: 4, h: 21 })
  })
})
