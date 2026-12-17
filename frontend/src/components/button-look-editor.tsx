// Редактор названия и цвета кнопки пульта (долгое нажатие) и данные для него — общий механизм для всех экранов «Пульта»
// (первым подключён UNIVERSAL). Хранение — на сервере (lib/button-looks.ts, /api/button-looks/<страница>).
import { useEffect, useState } from 'react'
import { BUTTON_LABEL_MAX, BUTTON_LOOK_PALETTE, labelOk, lookPatch, type ButtonLookDefault } from '@/lib/button-looks'
import './button-look-editor.css'

export type LookTarget = { id: string; def: ButtonLookDefault; current: ButtonLookDefault }

/** Нижняя шторка: название, палитра, «Отмена» / «Сохранить»; «Как было» — вернуть исходные название и цвет */
type SaveFn = (id: string, v: { label: string | null; color: string | null }) => void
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
  const palette: readonly string[] = BUTTON_LOOK_PALETTE.includes(target.def.color as (typeof BUTTON_LOOK_PALETTE)[number]) ? BUTTON_LOOK_PALETTE : [target.def.color, ...BUTTON_LOOK_PALETTE]
  const save = () => {
    if (!ok) return
    onSave(target.id, lookPatch(target.def, { label, color }))
    onClose()
  }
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
          style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${color} 22%, #0a1222), #0a1222 70%)` }}
        />
        <div className='ble-pal' role='radiogroup' aria-label='Цвет кнопки'>
          {palette.map((c) => (
            <button key={c} type='button' role='radio' aria-checked={c === color} aria-label={c} data-color={c} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
        <div className='ble-bt'>
          <button type='button' className='ble-reset' onClick={() => (setLabel(target.def.label), setColor(target.def.color))}>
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
