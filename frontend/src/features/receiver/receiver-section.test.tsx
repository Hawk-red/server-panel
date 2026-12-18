/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Вкладка Marantz без простого пульта: блоки управления ресивером, режимы звука без Direct, подсветка Multi Ch Stereo,
// статус в «Меню», компактный «Быстрый выбор», «Тонкая настройка звука» на две колонки широкой сетки.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import { ReceiverSection } from './index'
import { MarantzPad } from './marantz-pad'
import { MOCK_STATE } from './remote-mock'

const render = (node: React.ReactNode, st: ReceiverFullState = MOCK_STATE) => {
  const qc = new QueryClient()
  qc.setQueryData(['receiver'], st)
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)
}
const modeButtons = (h: string) => [...h.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>(Movie|Music|Game|Direct|Stereo|Multi Ch Stereo|Auto)<\/button>/g)].map((m) => [m[2], m[1] === 'true'] as const)

describe('вкладка Marantz', () => {
  it('режимы звука: Movie, Music, Game, Stereo, Multi Ch Stereo, Auto — без Direct', () => {
    assert.deepEqual(modeButtons(render(<ReceiverSection />)).map(([l]) => l), ['Movie', 'Music', 'Game', 'Stereo', 'Multi Ch Stereo', 'Auto'])
  })
  it('подсветка по ответу ресивера: STEREO → Stereo, MCH STEREO → Multi Ch Stereo, DIRECT — ни одна', () => {
    const lit = (mode: string) => modeButtons(render(<ReceiverSection />, { ...MOCK_STATE, mode })).filter(([, on]) => on).map(([l]) => l)
    assert.deepEqual(lit('STEREO'), ['Stereo'])
    assert.deepEqual(lit('MCH STEREO'), ['Multi Ch Stereo'])
    assert.deepEqual(lit('DIRECT'), [])
    assert.ok(render(<ReceiverSection />, { ...MOCK_STATE, mode: 'DIRECT' }).includes('· сейчас Direct'))
  })
  it('режим — в заголовке блока человеческим названием, строки «Сейчас:» снизу нет', () => {
    const h = render(<ReceiverSection />, { ...MOCK_STATE, mode: 'MCH STEREO' })
    assert.match(h, /Режим звука<span[^>]*> · сейчас Multi Ch Stereo<\/span>/)
    assert.ok(!h.includes('Сейчас:'))
  })
  it('нет блока «Громкость»; у «Входов» нет заголовка; «Быстрый выбор» — одна строка «1 2 3» с подсказкой в title', () => {
    const h = render(<ReceiverSection links={false} />) // в ссылках на веб есть своя «Громкость» — без них
    assert.ok(!h.includes('>Громкость<') && !h.includes('Mute') && !h.includes('aria-label="Громче"'))
    assert.doesNotMatch(h, /<h2[^>]*>Входы</) // подпись «Входы» есть только у режима перестановки
    assert.match(h, /title="Ресивер не сообщает, какой быстрый выбор активен[^"]*">Быстрый выбор</)
    for (const n of [1, 2, 3]) assert.match(h, new RegExp(`aria-label="Быстрый выбор ${n}"[^>]*>${n}<`))
    assert.ok(!h.includes('Быстрый 1'))
  })
  it('статус ресивера — в заголовке «Меню» рядом с питанием: на связи / выключен / занят с текстом ошибки', () => {
    const h = render(<ReceiverSection />, { ...MOCK_STATE, power: 'STANDBY' })
    assert.match(h, /role="status"[^>]*><h2[^>]*>Marantz NR1604<\/h2><p[^>]*>.*на связи · выключен/s)
    assert.ok(h.indexOf('Marantz NR1604') < h.indexOf('aria-label="Включить ресивер"'))
  })
  // вкладка MARANTZ теперь рисует экран по макету (marantz-screen.test.ts); прежний пульт на движке раскладки остаётся в коде
  it('MARANTZ на движке раскладки (прежний пульт): блоки по умолчанию на сетке 12 колонок, без простого пульта, редактор не грузится', () => {
    const h = render(<MarantzPad />, { ...MOCK_STATE, mode: 'DOLBY HD' })
    assert.ok(!h.includes('data-remote'), 'пульта нет')
    assert.match(h, /data-pad-page="marantz"/)
    for (const b of ['inputs', 'modes', 'nav', 'quick', 'sound', 'fine']) assert.match(h, new RegExp(`data-pad-block="${b}"`), b)
    assert.match(h, /grid-area:1 \/ 1 \/ span 8 \/ span 4"><section aria-label="Входы"/)
    assert.match(h, /Режим звука: Dolby HD/)
    for (const l of ['Stereo', 'Multi Ch Stereo', 'Virtual', 'Auto', 'Pure Direct', 'Direct', 'Dolby SUR', 'DTS SUR']) assert.match(h, new RegExp(`data-pad-tile="ms\\.[^"]+" aria-label="${l}"`), l)
    // остальные режимы NR1604 — по умолчанию в «Скрытых», на странице их нет
    for (const l of ['Movie', 'Music', 'Game', 'PLII Cinema', 'PLIIz Height', 'Neo:6 Music', 'Multi Ch In']) assert.ok(!new RegExp(`data-pad-tile="ms\\.[^"]+" aria-label="${l}"`).test(h), l)
    // все режимы — одним блоком «Режим звука» одинаковыми квадратами, без стрелок ‹ › и без мелкого списка; активный подсвечен
    assert.ok(!h.includes('data-pad-block="modes2"'), '«Другие режимы» слиты с «Режимом звука»')
    assert.match(h, /data-pad-item="ft\.delay"[\s\S]*$/)
    assert.ok(h.indexOf('data-pad-block="sound"') < h.indexOf('data-pad-item="ft.delay"'), 'задержка — в блоке «Звук»')
    for (const [id, l] of [['nav.back', 'Назад'], ['nav.menu', 'Меню \\(Setup\\)'], ['nav.info', 'Инфо'], ['nav.opt', 'Опции']]) assert.match(h, new RegExp(`data-pad-tile="${id}" aria-label="${l}" title=`), l)
    assert.match(h, /data-pad-tile="nav\.menu"[^>]*>[^]*?lucide-settings[" ]/, 'у «Меню (Setup)» — шестерёнка')
    assert.match(h, /data-pad-tile="nav\.info"[^>]*>[^]*?lucide-info[" ]/, 'у «Инфо» — i в кружке')
    assert.match(h, /data-pad-tile="nav\.opt"[^>]*>[^]*?lucide-menu[" ]/, 'у «Опций» — три полоски')
    assert.equal((h.match(/data-pad-tile="in\.[^"]+"[^>]*aria-pressed="true"[^>]*ring-white/g) ?? []).length, 1, 'активный вход — один, залитая плитка с белой рамкой')
    assert.match(h, /data-pad-tile="ms\.dolby-digital"[^>]*aria-pressed="true"/)
    assert.ok(!h.includes('Все режимы ресивера') && !h.includes('Следующий режим'))
    assert.ok(!h.includes('Marantz NR1604') && !/aria-label="(Включить|Выключить) ресивер"/.test(h), 'в «Меню» нет заголовка ресивера и питания (ред. 3)')
    for (const n of [1, 2, 3]) assert.match(h, new RegExp(`data-pad-tile="q\\.${n}"`))
    // «Тонкая настройка»: по умолчанию теперь вид «1» (18.12.2026: 1 пилюли, 2 DJ, 3 ручки), переключатель «1 2 3» в заголовке
    assert.match(h, /data-fine-skin="1" aria-pressed="true"/)
    assert.ok(!h.includes('react-grid-layout'), 'редактор в обычном виде не грузится')
    assert.ok(!h.includes('Быстрый переход'), 'ссылки на веб — только в «Дополнительно»')
  })
})
