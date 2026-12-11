/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Вкладка Marantz без простого пульта: блоки управления ресивером, режимы звука без Direct, подсветка Multi Ch Stereo,
// «Тонкая настройка звука» на всю ширину сетки.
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
    assert.ok(render(<ReceiverSection />, { ...MOCK_STATE, mode: 'DIRECT' }).includes('Сейчас: DIRECT'))
  })
  it('нет простого пульта; статус сверху, «Тонкая настройка» на всю ширину, «Настройки ресивера» в конце', () => {
    const h = render(<MarantzTab />)
    assert.ok(!h.includes('data-remote'), 'пульта нет')
    assert.ok(h.indexOf('Marantz NR1604') < h.indexOf('Громкость'))
    assert.match(h, /class="[^"]*col-span-full[^"]*"[^>]*>(?:(?!<\/section>).)*Тонкая настройка звука/s)
    assert.ok(h.lastIndexOf('Настройки ресивера') > h.indexOf('Тонкая настройка звука'))
    assert.ok(!h.includes('Быстрый переход'), 'ссылки — только в свёрнутом блоке в конце')
  })
})
