/** @jsxRuntime automatic */
/** @jsxImportSource react */
// «Тонкая настройка звука»: подписи значений, шаг −/+ в пределах диапазона, разметка с данными мок-ресивера,
// пометки по мануалу NR1604 (Direct, «Тембр», текущий вход, Auto Lip Sync).
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import { MOCK_STATE } from './remote-mock'
import { FineTune, formatLevel, isDirect, LEVELS, stepLevel } from './fine-tune'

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
    assert.ok(h.includes('только когда «Тембр» включён'), 'подсказка про тембр при PSTONE CTRL OFF')
    assert.ok(h.includes('Для входа «ANDROID»'), 'M-DAX и задержка — для текущего входа')
    assert.ok(h.includes('для Dolby/DTS не действует'))
    assert.ok(h.includes('ограничивает задержку 100 мс'))
    assert.ok(!h.includes('В режиме Direct'))
    assert.ok(!html({ ...MOCK_STATE, tone: 'ON' }).includes('только когда «Тембр» включён'))
  })
  it('Direct и Pure Direct: тембр и M-DAX бледные, но на месте, с пометкой', () => {
    assert.equal(isDirect('DIRECT'), true)
    assert.equal(isDirect('PURE DIRECT'), true)
    assert.equal(isDirect('STEREO'), false)
    assert.equal(isDirect('MCH STEREO'), false)
    assert.equal(isDirect(null), false)
    for (const mode of ['DIRECT', 'PURE DIRECT']) {
      const h = html({ ...MOCK_STATE, mode })
      assert.ok(h.includes('В режиме Direct не действует'), mode)
      assert.ok(h.includes('В режиме Direct M-DAX не действует'), mode)
      assert.match(h, /class="[^"]*opacity-50[^"]*" data-level="bass"/)
      assert.match(h, /class="[^"]*opacity-50[^"]*" data-level="treble"/)
      assert.match(h, /class="[^"]*opacity-50[^"]*" data-group="mdax"/)
      assert.doesNotMatch(h, /class="[^"]*opacity-50[^"]*" data-level="dialog"/)
      assert.doesNotMatch(h, /class="[^"]*opacity-50[^"]*" data-level="delay"/)
      assert.doesNotMatch(h, /<button(?=[^>]*aria-label="Басы: больше")(?=[^>]*disabled="")/) // не скрыто и не заблокировано
    }
  })
  it('Auto Lip Sync включена: задержка не больше 100 мс', () => {
    const h = html({ ...MOCK_STATE, lipSync: true, delay: 100 })
    assert.ok(h.includes('задержка не больше 100 мс'))
    assert.match(h, /<button(?=[^>]*aria-label="Задержка звука: больше")(?=[^>]*disabled="")/)
    assert.doesNotMatch(html({ ...MOCK_STATE, lipSync: false, delay: 100 }), /<button(?=[^>]*aria-label="Задержка звука: больше")(?=[^>]*disabled="")/)
  })
  it('нет данных или ресивер выключен — кнопки неактивны', () => {
    const off = html(MOCK_STATE, true)
    assert.equal((off.match(/<button[^>]*disabled=""/g) ?? []).length, 14) // 5×(−,+) и 4 кнопки M-DAX
    const none = html({ ...MOCK_STATE, dialog: null })
    assert.match(none, /<button(?=[^>]*aria-label="Громкость диалогов: меньше")(?=[^>]*disabled="")/)
    assert.doesNotMatch(none, /<button(?=[^>]*aria-label="Басы: меньше")(?=[^>]*disabled="")/)
  })
})
