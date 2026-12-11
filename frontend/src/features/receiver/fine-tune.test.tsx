/** @jsxRuntime automatic */
/** @jsxImportSource react */
// «Тонкая настройка звука»: подписи значений, шаг −/+ в пределах диапазона, разметка с данными мок-ресивера.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import { MOCK_STATE } from './remote-mock'
import { FineTune, formatLevel, LEVELS, stepLevel } from './fine-tune'

const lvl = (k: string) => LEVELS.find((l) => l.key === k)!
const html = (st: ReceiverFullState | undefined, disabled = false) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <FineTune st={st} disabled={disabled} />
    </QueryClientProvider>,
  )

describe('тонкая настройка звука', () => {
  it('подписи: дБ со знаком и запятой, мс', () => {
    assert.equal(formatLevel(4, 'дБ'), '+4 дБ')
    assert.equal(formatLevel(4.5, 'дБ'), '+4,5 дБ')
    assert.equal(formatLevel(-3.5, 'дБ'), '−3,5 дБ')
    assert.equal(formatLevel(0, 'дБ'), '0 дБ')
    assert.equal(formatLevel(40, 'мс'), '40 мс')
    assert.equal(formatLevel(null, 'дБ'), '—')
  })
  it('шаг: 0,5 дБ у диалогов, 1 дБ у тембра, 10 мс у задержки; не выходит за диапазон', () => {
    assert.equal(stepLevel(4, 1, lvl('dialog')), 4.5)
    assert.equal(stepLevel(4.5, -1, lvl('dialog')), 4)
    assert.equal(stepLevel(12, 1, lvl('dialog')), 12)
    assert.equal(stepLevel(-12, -1, lvl('sub')), -12)
    assert.equal(stepLevel(0, -1, lvl('bass')), -1)
    assert.equal(stepLevel(6, 1, lvl('treble')), 6)
    assert.equal(stepLevel(0, 1, lvl('delay')), 10)
    assert.equal(stepLevel(37, 1, lvl('delay')), 40) // с ресивера может прийти любое целое — шаг выравнивает
    assert.equal(stepLevel(37, -1, lvl('delay')), 30)
    assert.equal(stepLevel(0, -1, lvl('delay')), 0)
    assert.equal(stepLevel(200, 1, lvl('delay')), 200)
  })
  it('диапазоны совпадают с белым списком сервера', () => {
    assert.deepEqual(
      LEVELS.map((l) => [l.key, l.min, l.max]),
      [['dialog', -12, 12], ['sub', -12, 12], ['bass', -6, 6], ['treble', -6, 6], ['delay', 0, 200]],
    )
  })
  it('разметка: значения с ресивера, русские подписи, M-DAX подсвечен', () => {
    const h = html(MOCK_STATE)
    for (const t of ['Громкость диалогов', 'Уровень сабвуфера', 'Басы', 'Высокие', 'Задержка звука', 'M-DAX', '+4 дБ', '−8 дБ', '0 мс']) assert.ok(h.includes(t), t)
    assert.match(h, /aria-pressed="true"[^>]*>Выкл</)
    assert.ok(h.includes('Tone Defeat'), 'подсказка про тембр при PSTONE CTRL OFF')
  })
  it('нет данных или ресивер выключен — кнопки неактивны', () => {
    const off = html(MOCK_STATE, true)
    assert.equal((off.match(/<button[^>]*disabled=""/g) ?? []).length, 14) // 5×(−,+) и 4 кнопки M-DAX
    const none = html({ ...MOCK_STATE, dialog: null })
    assert.match(none, /<button(?=[^>]*aria-label="Громкость диалогов: меньше")(?=[^>]*disabled="")/)
    assert.doesNotMatch(none, /<button(?=[^>]*aria-label="Басы: меньше")(?=[^>]*disabled="")/)
  })
})
