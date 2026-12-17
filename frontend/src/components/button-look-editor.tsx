// Редактор названия и цвета кнопки пульта (долгое нажатие) и данные для него — общий механизм для всех экранов «Пульта»
// (первым подключён UNIVERSAL). Хранение — на сервере (lib/button-looks.ts, /api/button-looks/<страница>).
import { useEffect, useState } from 'react'
import { BUTTON_LABEL_MAX, BUTTON_LOOK_PALETTE, editorPatch, labelOk, type LookSave, type LookTarget } from '@/lib/button-looks'

export type { LookTarget }

/** Нижняя шторка: название, палитра, «Отмена» / «Сохранить»; «Как было» — вернуть исходные название и цвет */
type SaveFn = (id: string, v: LookSave) => void
export function ButtonLookEditor({ target, onClose, onSave }: { target: LookTarget | null; onClose: () => void; onSave: SaveFn }) {
  return target ? <EditorBox key={target.id} target={target} onClose={onClose} onSave={onSave} /> : null
}

function EditorBox({ target, onClose, onSave }: { target: LookTarget; onClose: () => void; onSave: SaveFn }) {
  const [label, setLabel] = useState(target.current.label)
  const [color, setColor] = useState(target.current.color)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const ok = labelOk(label)
  const base = target.def.color
  const palette: readonly string[] = !base || (BUTTON_LOOK_PALETTE as readonly string[]).includes(base) ? BUTTON_LOOK_PALETTE : [base, ...BUTTON_LOOK_PALETTE]
  const save = () => {
    if (!ok) return
    const patch = editorPatch(target, { label, color })
    if (patch) onSave(target.id, patch)
    onClose()
  }
  const tint = color ?? '#4a9bff'
  return (
    <div className='ble-back' role='presentation' onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className='ble-box' role='dialog' aria-modal='true' aria-label='Кнопка: название и цвет'>
        <h3>Кнопка</h3>
        <input
          autoFocus
          value={label}
          maxLength={BUTTON_LABEL_MAX * 2}
          aria-label='Название кнопки'
          aria-invalid={!ok}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${tint} 22%, #0a1222), #0a1222 70%)` }}
        />
        <div className='ble-pal' role='radiogroup' aria-label='Цвет кнопки'>
          {palette.map((c) => (
            <button key={c} type='button' role='radio' aria-checked={c === color} aria-label={c} data-color={c} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
        <div className='ble-bt'>
          <button
            type='button'
            className='ble-reset'
            disabled={!target.saved}
            title='Вернуть исходные название и цвет'
            onClick={() => {
              onSave(target.id, { label: null, color: null })
              onClose()
            }}
          >
            Как было
          </button>
          <button type='button' className='ble-cancel' onClick={onClose}>
            Отмена
          </button>
          <button type='button' className='ble-save' disabled={!ok} onClick={save}>
            Сохранить
          </button>
        </div>
      </div>
    </div>
  )
}
