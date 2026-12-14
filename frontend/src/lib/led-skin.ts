// Единый блок «LED» на вкладке UNIVERSAL (2026-12-14): три вида (скина) и математика управления без React.
//   a — «Пульт»: кнопки питания и режимов слева крупно, справа палитра и бегунки (прежний набор, в одном блоке);
//   b — «Кольцо»: круг оттенков (ведёшь по кольцу — оттенок), в центре яркость (ведёшь вверх-вниз), как у Philips Hue;
//   c — «Сцены»: крупные цветные плитки-пресеты и толстые полосы-регуляторы, как сцены Govee/Hue.
// Буквы, а не цифры: «1 2 3» в блоке уже означают чувствительность. Настройка led.skin на сервере, общая для устройств.
export const LED_SKINS = ['a', 'b', 'c'] as const
export type LedSkin = (typeof LED_SKINS)[number]
export const DEFAULT_LED_SKIN: LedSkin = 'a'
export const LED_SKIN_TITLE: Record<LedSkin, string> = { a: 'Пульт', b: 'Кольцо', c: 'Сцены' }
export const parseLedSkin = (v: unknown): LedSkin => ((LED_SKINS as readonly unknown[]).includes(v) ? (v as LedSkin) : DEFAULT_LED_SKIN)

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Оттенок 0…359 по #rrggbb (серые — 0) */
export function hueOf(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16)
  if (!/^#?[0-9a-f]{6}$/i.test(hex)) return 0
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d === 0) return 0
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return Math.round((h * 60 + 360) % 360)
}

/** Чистый цвет оттенка h (насыщенность и яркость ленты — свои регуляторы, на кольце только оттенок) */
export function hueHex(h: number): string {
  const hh = (((h % 360) + 360) % 360) / 60
  const x = 1 - Math.abs((hh % 2) - 1)
  const [r, g, b] = hh < 1 ? [1, x, 0] : hh < 2 ? [x, 1, 0] : hh < 3 ? [0, 1, x] : hh < 4 ? [0, x, 1] : hh < 5 ? [x, 0, 1] : [1, 0, x]
  const c = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

/** Точка (dx, dy от центра круга радиуса R) → что под пальцем: кольцо (с оттенком), центр или мимо.
 *  Кольцо — от inner·R до R (с запасом 12% наружу: палец толще линии), центр — до inner·R. Угол 0° — вверху, по часовой */
export function ringHit(dx: number, dy: number, R: number, inner = 0.62): { zone: 'ring'; hue: number } | { zone: 'center' } | { zone: 'none' } {
  const d = Math.hypot(dx, dy)
  if (R <= 0 || d > R * 1.12) return { zone: 'none' }
  if (d < R * inner) return { zone: 'center' }
  return { zone: 'ring', hue: ringHue(dx, dy) }
}
/** Оттенок по направлению от центра (0° вверху, по часовой) — во время ведения считаем только угол, даже если палец ушёл с кольца */
export const ringHue = (dx: number, dy: number) => Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360)
/** Положение метки на кольце радиуса r для оттенка h (обратное ringHue) */
export const ringPoint = (h: number, r: number) => ({ x: Math.sin((h * Math.PI) / 180) * r, y: -Math.cos((h * Math.PI) / 180) * r })

/** Яркость по ведению в центре: вверх — ярче. span px — полный ход 0→100 (обычно диаметр центра) */
export function dragValue(start: number, dyUp: number, span: number, min = 0, max = 100): number {
  return Math.round(clamp(start + (dyUp / Math.max(1, span)) * (max - min), min, max))
}
/** Значение вертикального регулятора по точке: верх — max, низ — min */
export function verticalValue(y: number, top: number, height: number, min: number, max: number): number {
  const t = height > 0 ? 1 - (y - top) / height : 0
  return Math.round(min + clamp(t, 0, 1) * (max - min))
}
