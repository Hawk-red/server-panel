// Редактор сетки: грузится отдельно (lazy), сохраняет по отпусканию, крупные ручки, «Сбросить раскладку»; обычный вид — без него.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('редактор сетки блоков', () => {
  const view = read('../components/block-grid.tsx')
  const ed = read('../components/block-grid-editor.tsx')
  it('react-grid-layout и его стили — только в редакторе, который грузится лениво', () => {
    assert.match(view, /lazy\(\(\) => import\('\.\/block-grid-editor'\)\)/)
    assert.ok(!view.includes("from 'react-grid-layout'"))
    assert.match(ed, /from 'react-grid-layout'/)
    assert.match(ed, /import 'react-grid-layout\/css\/styles\.css'/)
  })
  it('сохранение — по отпусканию (onDragStop/onResizeStop), не во время перетаскивания', () => {
    assert.match(ed, /onDragStop=\{commit\}/)
    assert.match(ed, /onResizeStop=\{commit\}/)
    assert.ok(!/onDrag=|onResize=|onLayoutChange=/.test(ed))
  })
  it('ручки под палец: полоска перетаскивания h-12 с touch-none, уголок размера size-11; на узком экране размер не меняется', () => {
    assert.match(ed, /className='grid-drag flex h-12 [^']*touch-none/)
    assert.match(ed, /!size-11/)
    assert.match(ed, /!opacity-100/) // библиотека прячет уголок до наведения мыши — на iPad наведения нет
    assert.match(ed, /enabled: !narrow/)
  })
  it('«Сбросить раскладку» сбрасывает и сетку, и прежний порядок; ошибки сохранения — тостом', () => {
    assert.match(ed, /Сбросить раскладку/)
    assert.match(view, /api\.put\(`\/grid\/\$\{page\}`, \{ v: 1 \}\)/)
    assert.match(view, /api\.put\(`\/layout\/\$\{page\}`, \{ order: \[\] \}\)/)
    assert.match(view, /toast\.error/)
  })
})
