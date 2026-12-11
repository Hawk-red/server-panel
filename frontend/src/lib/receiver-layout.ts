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
