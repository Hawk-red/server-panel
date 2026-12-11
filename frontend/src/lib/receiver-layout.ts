// Вкладка «Marantz» страницы «Пульт»: блоки ресивера по умолчанию и ключ их порядка.
// Порядок хранит общий механизм страниц (SortableBlocks): настройка панели layout.marantz на сервере. Прежний ключ
// layout.receiver (бывшая страница «Ресивер», с блоком «Громкость») больше не читается — раскладка новая.

export const RECEIVER_LAYOUT_PAGE = 'marantz'

// Порядок по умолчанию; id постоянные (по ним хранится порядок), заголовки — для подписи в режиме изменения.
// «Громкость» убрана (вкладка «Volume»), строка статуса — в заголовке «Меню», ссылки — последним блоком
export const RECEIVER_BLOCKS = [
  { id: 'inputs', title: 'Входы' },
  { id: 'modes', title: 'Режимы звука' },
  { id: 'nav', title: 'Меню' },
  { id: 'quick', title: 'Быстрый выбор' },
  { id: 'sound', title: 'Звук и настройки' },
  { id: 'fine', title: 'Тонкая настройка звука' },
  { id: 'links', title: 'Настройки ресивера (ссылки)' },
] as const

export const RECEIVER_GRID_BLOCKS = RECEIVER_BLOCKS.filter((b) => b.id !== 'links')

// Размеры блоков в сетке по умолчанию [колонки, ряды]: широкий экран — 12 колонок, средняя ширина — 8 (lib/block-grid.ts).
// Подобраны так, чтобы раскладка по умолчанию совпадала с прежней сеткой на container queries (три и две колонки).
export const RECEIVER_GRID_SIZES = {
  inputs: { wide: [4, 2], mid: [4, 1] },
  modes: { wide: [4, 1], mid: [4, 1] },
  nav: { wide: [4, 2], mid: [4, 2] },
  quick: { wide: [4, 1], mid: [4, 1] },
  sound: { wide: [4, 1], mid: [4, 1] },
  fine: { wide: [8, 1], mid: [8, 1] },
} as const satisfies Record<(typeof RECEIVER_GRID_BLOCKS)[number]['id'], { wide: readonly [number, number]; mid: readonly [number, number] }>
