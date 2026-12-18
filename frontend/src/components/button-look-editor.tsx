// Редактор кнопки пульта (долгое нажатие) — общий механизм для всех экранов «Пульта» (UNIVERSAL, SAMSUNG, MARANTZ, UGOOS):
// название, цвет, значок и место в своей группе (◀ N из M ▶ — двигает кнопку сразу), «Как было». Макет — SAMSUNG (18.12.2026).
// Хранение — на сервере (lib/button-looks.ts, /api/button-looks/<страница>); место — там же, где экран хранит порядок кнопок.
import { createElement, useEffect, useState } from 'react'
import { BUTTON_ICON_NAMES, buttonIcon } from '@/lib/button-icons'
import { BUTTON_LABEL_MAX, BUTTON_LOOK_PALETTE, editorPatch, editorReset, labelOk, tileBackground, type LookDraft, type LookSave, type LookTarget } from '@/lib/button-looks'

export type { LookTarget }

type SaveFn = (id: string, v: LookSave) => void
/** onMove — сдвинуть кнопку в её группе (сразу сохраняется); нет — строки «Место» нет */
type MoveFn = (id: string, dx: number) => void
export function ButtonLookEditor({ target, onClose, onSave, onMove }: { target: LookTarget | null; onClose: () => void; onSave: SaveFn; onMove?: MoveFn }) {
  return target ? <EditorBox key={target.id} target={target} onClose={onClose} onSave={onSave} onMove={onMove} /> : null
}

const NO_COLOR = '#475569'

function EditorBox({ target, onClose, onSave, onMove }: { target: LookTarget; onClose: () => void; onSave: SaveFn; onMove?: MoveFn }) {
  const [draft, setDraft] = useState<LookDraft>(() => ({ ...target.current }))
  const [pos, setPos] = useState(target.place?.index ?? 0)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const ok = labelOk(draft.label)
  const base = target.def.color
  const palette: readonly string[] = !base || (BUTTON_LOOK_PALETTE as readonly string[]).includes(base) ? BUTTON_LOOK_PALETTE : [base, ...BUTTON_LOOK_PALETTE]
  const save = () => {
    if (!ok) return
    const patch = editorPatch(target, draft)
    if (patch) onSave(target.id, patch)
    onClose()
  }
  const move = (dx: number) => {
    const total = target.place?.total ?? 0
    const to = pos + dx
    if (!onMove || to < 0 || to >= total) return
    setPos(to)
    onMove(target.id, dx)
  }
  const Icon = buttonIcon(draft.icon) ?? (draft.icon ? null : (target.Icon ?? null))
  const tint = draft.color ?? '#4a9bff'
  return (
    <div className='ble-back' role='presentation' onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className='ble-box' role='dialog' aria-modal='true' aria-label='Кнопка: название, цвет, значок и место'>
        <div className='ble-top'>
          <div className='ble-prev' aria-hidden style={{ background: tileBackground(draft.color ?? NO_COLOR) }} data-preview>
            {Icon ? createElement(Icon) : target.text ? <b>{target.text}</b> : null}
            <span>{draft.label.trim() || '—'}</span>
          </div>
          <div className='ble-name'>
            <h3>Кнопка</h3>
            <input
              autoFocus
              value={draft.label}
              maxLength={BUTTON_LABEL_MAX * 2}
              aria-label='Название кнопки'
              aria-invalid={!ok}
              onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              style={{ background: `linear-gradient(90deg, color-mix(in srgb, ${tint} 22%, #0a1222), #0a1222 70%)` }}
            />
          </div>
        </div>
        <div className='ble-lbl'>Цвет</div>
        <div className='ble-pal' role='radiogroup' aria-label='Цвет кнопки'>
          {palette.map((c) => (
            <button key={c} type='button' role='radio' aria-checked={c === draft.color} aria-label={c} data-color={c} className={c === draft.color ? 'on' : ''} style={{ background: c }} onClick={() => setDraft((d) => ({ ...d, color: c }))} />
          ))}
        </div>
        <div className='ble-lbl'>Значок</div>
        <div className='ble-icons' role='radiogroup' aria-label='Значок кнопки'>
          {BUTTON_ICON_NAMES.map((n) => {
            const I = buttonIcon(n)!
            return (
              <button key={n} type='button' role='radio' aria-checked={n === draft.icon} aria-label={n} data-icon={n} className={n === draft.icon ? 'on' : ''} onClick={() => setDraft((d) => ({ ...d, icon: n }))}>
                <I aria-hidden />
              </button>
            )
          })}
        </div>
        {onMove && target.place && target.place.total > 1 && (
          <>
            <div className='ble-lbl'>Место</div>
            <div className='ble-pos'>
              <button type='button' aria-label='Левее' disabled={pos <= 0} onClick={() => move(-1)}>
                ◀
              </button>
              <em data-place>
                {pos + 1} из {target.place.total}
              </em>
              <button type='button' aria-label='Правее' disabled={pos >= target.place.total - 1} onClick={() => move(1)}>
                ▶
              </button>
            </div>
          </>
        )}
        <div className='ble-bt'>
          <button type='button' className='ble-reset' title='Исходные название, цвет и значок' onClick={() => setDraft(editorReset(target))}>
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
