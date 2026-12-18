// Название, цвет и значок кнопок пультов — общий механизм (2026-12-17, первым подключён UNIVERSAL; значок и место —
// с 2026-12-18, макет SAMSUNG): долгое нажатие на кнопку →
// редактор (components/button-look-editor.tsx), хранение на сервере — GET/PUT /api/button-looks/<страница>[/<id>]
// (backend/src/routes/buttonLooks.ts, ключ buttons.look.<страница>), одинаково на всех устройствах.
// Хранится только то, что владелец поменял; исходные подпись и цвет даёт сам экран (например, из набора пульта).
import type { SceneColor } from '@/lib/smarthome'
import { SCENE_COLOR_HEX } from '@/lib/volume-layout'

/** Палитра редактора — как в макете владельца (universal-mockup.html); тот же список проверяет сервер */
export const BUTTON_LOOK_PALETTE = ['#22c55e', '#16a34a', '#0ea5c6', '#3b5bfd', '#475569', '#9333ea', '#c026d3', '#ef4444', '#f97316', '#eab308'] as const
export const BUTTON_LABEL_MAX = 24

export type ButtonLook = { label?: string; color?: string; icon?: string }
export type ButtonLooks = Record<string, ButtonLook>
/** icon — имя значка (lib/button-icons.ts); не задан — у кнопки свой значок экрана (или буква) */
export type ButtonLookDefault = { label: string; color: string; icon?: string }

/** Цвет плитки из старого именованного цвета (SceneColor) — для исходного вида кнопок, заданных до этого механизма */
export const sceneHex = (c: SceneColor | null | undefined): string | undefined => (c ? SCENE_COLOR_HEX[c] : undefined)

/** Что показать: сохранённое владельцем поверх исходного */
export const resolveLook = (looks: ButtonLooks | undefined, id: string, def: ButtonLookDefault): ButtonLookDefault => {
  const l = looks?.[id]
  const icon = l?.icon ?? def.icon
  return { label: l?.label ?? def.label, color: l?.color ?? def.color, ...(icon ? { icon } : {}) }
}

/** Кнопка в редакторе. def — исходный вид (label: null — неизвестен; color/icon не заданы — свой цвет/значок экрана);
 *  current — что сейчас; saved — есть своё на сервере; place — место в своей группе (для ◀ N из M ▶);
 *  Icon / text — как кнопку рисует экран без своего значка (превью в редакторе) */
export type LookTarget = {
  id: string
  def: { label: string | null; color?: string; icon?: string }
  current: { label: string; color?: string; icon?: string }
  saved?: boolean
  place?: { index: number; total: number }
  Icon?: import('lucide-react').LucideIcon | null
  text?: string
}
export type LookSave = { label?: string | null; color?: string | null; icon?: string | null }
export type LookDraft = { label: string; color?: string; icon?: string }

/** Что отправить: только изменённое; совпало с исходным — null (сервер удалит своё); ничего не поменяли — null */
export function editorPatch(t: LookTarget, next: LookDraft): LookSave | null {
  const out: LookSave = {}
  const label = next.label.trim()
  if (label !== t.current.label) out.label = label === t.def.label ? null : label
  if (next.color !== t.current.color) out.color = !next.color || next.color === t.def.color ? null : next.color
  if (next.icon !== t.current.icon) out.icon = !next.icon || next.icon === t.def.icon ? null : next.icon
  return Object.keys(out).length ? out : null
}
/** «Как было» в редакторе: исходные название, цвет и значок (неизвестное исходное название — как сейчас) */
export const editorReset = (t: LookTarget): LookDraft => ({ label: t.def.label ?? t.current.label, color: t.def.color, icon: t.def.icon })

/** Подпись проходит проверку сервера: 1…24 символа (эмодзи — один символ), без < > и управляющих */
export const labelOk = (s: string) => {
  const t = s.trim()
  return t.length > 0 && [...t].length <= BUTTON_LABEL_MAX && !/[<>]/.test(t) && ![...t].some((c) => c.charCodeAt(0) < 32)
}

/** Фон плитки: цвет и его затемнение (как в макете) */
export const tileBackground = (hex: string) => `linear-gradient(160deg, ${hex}, color-mix(in srgb, ${hex} 72%, #000))`
