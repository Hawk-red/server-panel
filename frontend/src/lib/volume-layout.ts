// Свободная раскладка карточки «Громкость» (эксперимент — только вид «Капсула», см. volume-canvas.tsx):
// позиции трёх блоков (title/number/capsule) в процентах от размера карточки, а не в пикселях — не ломается
// при ресайзе окна/на телефоне. Протяжка блока — тот же приём, что dragToVolume в volume-drag.ts (относительное
// смещение от старта, зажатое 0..100), только по двум осям и в долях контейнера, а не шкалы ресивера.
import type { SceneColor } from './smarthome'

export const VOLUME_BLOCK_IDS = ['title', 'number', 'capsule', 'mute', 'duck', 'online', 'power'] as const
export type VolumeBlockId = (typeof VOLUME_BLOCK_IDS)[number]
export const isVolumeBlockId = (v: unknown): v is VolumeBlockId => typeof v === 'string' && (VOLUME_BLOCK_IDS as readonly string[]).includes(v)

/** x/y — центр блока, % от карточки (0..100). w/h — только у capsule (ширина/высота пилюли, независимо друг
 *  от друга: по умолчанию CapsuleSkin сам считает ширину из высоты через aspect-ratio — узкая вытянутая
 *  капсула, см. skins.tsx — но в этом свободном блоке VolumeKnob получает capsuleFillWidth и рисует пилюлю
 *  на всю ширину/высоту своей обёртки без этой пропорции, поэтому w/h здесь реально определяют форму).
 *  fontSize — у title/number/online/power (px). color — только у number: ручной цвет поверх VU-раскраски
 *  (volumeLevelColor в skins.tsx); null — явный сброс на VU, undefined — настройка ещё не трогалась */
export type VolumeBlockLayout = { x: number; y: number; w?: number; h?: number; fontSize?: number; color?: SceneColor | null }
export type VolumeLayoutMap = Partial<Record<VolumeBlockId, VolumeBlockLayout>>

// Дефолты воспроизводят прежнее расположение (шапка с «Marantz» и цифрой сверху слева, капсула — почти вся
// остальная площадь карточки и по ширине, и по высоте) — до первого сохранения карточка выглядит похоже на
// то, что было. История двух неудачных попыток (чинили по жалобам владельца на скриншотах):
//  1) h=62 — капсула маленькая, Mute/ONLINE визуально «падали» под ней (под них внутри VolumeKnob
//     зарезервирован pb-28, а в тесной коробке пилюля сверху почти не оставляла места);
//  2) h=76, но без своего w — капсула стала выше, но ширина всё ещё считалась из высоты через aspect-ratio
//     (CapsuleSkin), а не из этого w — шире не стала. Теперь w задаётся явно и реально влияет на форму
//     (см. capsuleFillWidth в volume-knob.tsx/skins.tsx) — капсула занимает почти всю ширину и высоту.
// title/number сжаты в самый верхний левый угол (минимальные отступы), чтобы под них хватило места и capsule
// начиналась максимально высоко — см. volume-canvas.tsx, где и проверяется, что они не перекрываются.
// mute/duck/online — раньше были жёстко прибиты к нижним углам/низу капсулы (cornerButtons в volume-knob.tsx),
// теперь отдельные блоки — дефолты примерно воспроизводят то же место (низ капсулы, левый/правый край и центр)
// power — индикатор реального питания ресивера (не статус связи, не Mute — см. VolumeCanvas): дефолт в правом
// верхнем углу, но НЕ там же, где кнопка «Изменить» (она рисуется отдельно от канвы поверх, absolute right-2
// top-2 от самой карточки, см. index.tsx) — y=15 уводит блок заметно ниже её, x=88 оставляет его в правой части
export const DEFAULT_VOLUME_LAYOUT: Record<VolumeBlockId, Required<Pick<VolumeBlockLayout, 'x' | 'y'>> & VolumeBlockLayout> = {
  title: { x: 10, y: 4, fontSize: 22 },
  number: { x: 50, y: 13, fontSize: 36 },
  capsule: { x: 50, y: 60, w: 94, h: 78 },
  mute: { x: 14, y: 90 },
  duck: { x: 86, y: 90 },
  online: { x: 50, y: 90, fontSize: 20 },
  power: { x: 88, y: 15, fontSize: 15 },
}

/** Сохранённый блок, дополненный дефолтами по недостающим полям (частично сохранённая запись — тоже ок) */
export const layoutOf = (map: VolumeLayoutMap, id: VolumeBlockId): VolumeBlockLayout => ({ ...DEFAULT_VOLUME_LAYOUT[id], ...map[id] })

/** Протяжка блока: смещение в пикселях → новая позиция в процентах контейнера, зажатая 0..100 (как у краёв
 *  шкалы в dragToVolume) — независимо по каждой оси, пустой/нулевой размер контейнера позицию не меняет */
export function dragBlock(start: { x: number; y: number }, dPx: { x: number; y: number }, containerPx: { w: number; h: number }): { x: number; y: number } {
  const x = containerPx.w > 0 ? start.x + (dPx.x / containerPx.w) * 100 : start.x
  const y = containerPx.h > 0 ? start.y + (dPx.y / containerPx.h) * 100 : start.y
  return { x: Math.min(100, Math.max(0, x)), y: Math.min(100, Math.max(0, y)) }
}

// Представительные HEX для SCENE_COLORS (та же палитра, что у кнопок/сцен, см. SCENE_BG в scene-style.ts) —
// для ручного цвета цифры громкости нужен конкретный HEX (inline style), а не класс Tailwind
export const SCENE_COLOR_HEX: Record<SceneColor, string> = {
  green: '#16a34a',
  red: '#dc2626',
  magenta: '#c026d3',
  blue: '#2563eb',
  brown: '#92400e',
  emerald: '#059669',
  violet: '#7c3aed',
  orange: '#f97316',
  slate: '#475569',
  cyan: '#0891b2',
}
