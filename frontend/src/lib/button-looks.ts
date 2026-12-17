// Название и цвет кнопок пультов — общий механизм (2026-12-17, первым подключён UNIVERSAL): долгое нажатие на кнопку →
// редактор (components/button-look-editor.tsx), хранение на сервере — GET/PUT /api/button-looks/<страница>[/<id>]
// (backend/src/routes/buttonLooks.ts, ключ buttons.look.<страница>), одинаково на всех устройствах.
// Хранится только то, что владелец поменял; исходные подпись и цвет даёт сам экран (например, из набора пульта).
import type { SceneColor } from '@/lib/smarthome'
import { SCENE_COLOR_HEX } from '@/lib/volume-layout'

/** Палитра редактора — как в макете владельца (universal-mockup.html); тот же список проверяет сервер */
export const BUTTON_LOOK_PALETTE = ['#22c55e', '#16a34a', '#0ea5c6', '#3b5bfd', '#475569', '#9333ea', '#c026d3', '#ef4444', '#f97316', '#eab308'] as const
export const BUTTON_LABEL_MAX = 24

export type ButtonLook = { label?: string; color?: string }
export type ButtonLooks = Record<string, ButtonLook>
export type ButtonLookDefault = { label: string; color: string }

/** Цвет плитки из старого именованного цвета (SceneColor) — для исходного вида кнопок, заданных до этого механизма */
export const sceneHex = (c: SceneColor | null | undefined): string | undefined => (c ? SCENE_COLOR_HEX[c] : undefined)

/** Что показать: сохранённое владельцем поверх исходного */
export const resolveLook = (looks: ButtonLooks | undefined, id: string, def: ButtonLookDefault): ButtonLookDefault => {
  const l = looks?.[id]
  return { label: l?.label ?? def.label, color: l?.color ?? def.color }
}

/** Тело PUT по итогам редактора: совпадает с исходным — null (сервер удалит), иначе новое значение */
export function lookPatch(def: ButtonLookDefault, next: { label: string; color: string }): { label: string | null; color: string | null } {
  const label = next.label.trim()
  return { label: !label || label === def.label ? null : label, color: next.color === def.color ? null : next.color }
}

/** Подпись проходит проверку сервера: 1…24 символа (эмодзи — один символ), без < > и управляющих */
export const labelOk = (s: string) => {
  const t = s.trim()
  return t.length > 0 && [...t].length <= BUTTON_LABEL_MAX && !/[<>]/.test(t) && ![...t].some((c) => c.charCodeAt(0) < 32)
}

/** Фон плитки: цвет и его затемнение (как в макете) */
export const tileBackground = (hex: string) => `linear-gradient(160deg, ${hex}, color-mix(in srgb, ${hex} 72%, #000))`
