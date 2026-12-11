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
import { MarantzTab } from './marantz-tab'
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
  it('нет простого пульта; блоки на сетке по умолчанию (как прежние три/две колонки), «Настройки ресивера» в конце', () => {
    const h = render(<MarantzTab />)
    assert.ok(!h.includes('data-remote'), 'пульта нет')
    assert.equal((h.match(/Marantz NR1604/g) ?? []).length, 1, 'строка статуса одна — в «Меню»')
    // место блока — переменные сетки (lib/block-grid.ts): Тонкая — две трети широкой и вся средняя, Входы — два ряда
    assert.match(h, /data-block="fine" style="--cell-wide:3 \/ 5 \/ span 1 \/ span 8;--cell-mid:4 \/ 1 \/ span 1 \/ span 8;--cell-order:5"/)
    assert.match(h, /data-block="inputs" style="--cell-wide:1 \/ 1 \/ span 2 \/ span 4;--cell-mid:1 \/ 1 \/ span 1 \/ span 4;--cell-order:0"/)
    assert.match(h, /class="grid grid-cols-1 gap-4 @2xl:grid-cols-8 @5xl:grid-cols-12"/)
    assert.match(h, /@2xl:\[grid-area:var\(--cell-mid\)\] @5xl:\[grid-area:var\(--cell-wide\)\]/)
    assert.ok(!h.includes('react-grid-layout'), 'редактор в обычном виде не грузится')
    assert.ok(h.lastIndexOf('Настройки ресивера') > h.indexOf('Тонкая настройка звука'))
    assert.ok(!h.includes('Быстрый переход'), 'ссылки — только в свёрнутом блоке в конце')
  })
})
