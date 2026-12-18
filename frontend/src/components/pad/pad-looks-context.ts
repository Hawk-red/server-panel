// Контекст долгого нажатия на кнопки пультов (pad-looks.tsx): сохранённые название/цвет/значок, место кнопки в блоке и открытие редактора
import { createContext, useContext } from 'react'
import type { ButtonLooks, LookTarget } from '@/lib/button-looks'

export type PadLooks = { looks: ButtonLooks | undefined; open: (t: LookTarget) => void; place: (id: string) => { index: number; total: number } | undefined }
export const PadLooksContext = createContext<PadLooks | null>(null)
export const usePadLooks = () => useContext(PadLooksContext)

/** Кнопка элемента, которую можно переименовать: ровно одна и без автоповтора */
export function lookButton(root: Element, target: EventTarget | null): HTMLButtonElement | null {
  const btn = target instanceof Element ? target.closest('button') : null
  if (!btn || !root.contains(btn) || btn.closest('[data-hold]') || btn.hasAttribute('data-hold')) return null
  return root.querySelectorAll('button').length === 1 ? btn : null
}
