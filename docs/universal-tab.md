# Вкладка «Универсальный» (/media-control?tab=universal)

> Справка для агента, который будет править эту вкладку. Писалась по реальному коду на 2026-11-24 —
> при расхождении с текстом доверяй коду, а не этому файлу.

## 1. Общая картина

Страница «Медиа» — `frontend/src/features/media-hub/index.tsx`, вкладки: `universal` / `samsung` /
`marantz` / `ugoos` / `volume` (см. `frontend/src/lib/media-tabs.ts`). Этот файл — только про `universal`
(`frontend/src/features/universal/index.tsx`).

Вкладка — сетка из перетаскиваемых карточек (`SortableBlocks`, ключ раскладки `media-hub-left`) + отдельная
sticky-карточка «Громкость» справа:

- **TV** и **Marantz** (`Column` в `universal/index.tsx`) — кнопки-пульты. Источник данных: ИК/telnet
  команды ресивера и TV уходят через существующие маршруты `/api/receiver/command` и `/api/tv/key` (не
  через эту вкладку напрямую) — здесь только состав и порядок кнопок.
- **Выключатели** (`Column`, column=`switches`) — кнопки вкл/выкл устройств «Умного дома» (HA REST API
  через backend, домены `switch`/`light`, см. `CONTROL_DOMAINS` в `backend/src/services/haClient.ts`).
- **LED-лента** (`led-card.tsx`) — своя карточка, не через общий каталог кнопок (см. §3).
- **Громкость** (`volume-control/`) — свой большой блок, см. §2.

Общая модель кнопки TV/Marantz/Выключателей — `UniButton` (`backend/src/services/universalRemote.ts`):
`source` — `receiver | tv | scene | switch`, `command` — код команды/entity_id, остальное (label/icon/color)
— вид плитки. Хранится как **весь столбец целиком** под ключом `universal.remote.tv` /
`universal.remote.receiver` / `universal.remote.switches` (через `settings.ts`, см. §4). Редактируется
полностью через UI карточки (кнопка «Изменить расположение», диалог «Добавить» с живым каталогом
команд/сцен/выключателей — `dialogs.tsx`), никаких YAML/JSON-конфигов руками не трогать.

**Важное ограничение модели**: кнопка умеет только команду пульта, сцену или вкл/выкл switch/light. Нет
способа показать на этой вкладке произвольное числовое значение (сенсор) — для этого нужен отдельный
самописный компонент по образцу `LedCard`, а не обычная плитка каталога.

## 2. Карточка «Громкость» (Marantz / Capsule)

Файлы: `frontend/src/features/receiver/volume-control/{index.tsx, volume-knob.tsx, skins.tsx,
volume-canvas.tsx, use-volume.ts}`, `frontend/src/lib/volume-layout.ts`. Backend: эндпоинты
`/api/receiver/volume/*` в `backend/src/routes/services.ts` (несмотря на имя файла теста —
`receiverVolume.test.ts`, самого роута в отдельном `receiverVolume.ts` нет, всё в `services.ts`).

Три скина (`receiver.volumeSkin`: `knob` / `mixer` / `capsule`, дефолт — `capsule`). `VolumeControl`
рендерится в трёх режимах: `compact` (столбец на дашборде), `fullScreen` (вкладка «Volume», жёстко
capsule), и обычный — карточка на UNIVERSAL, вот у неё и есть свободная раскладка.

### Свободная раскладка (`receiver.volumeLayout`)

Эксперимент **только для вида «Капсула»** (`fill` в `index.tsx`) — владелец попросил не распространять на
Крутилку/Пульт. Семь независимых блоков (`VOLUME_BLOCK_IDS` в `volume-layout.ts`):
`title | number | capsule | mute | duck | online | power`. У каждого — позиция `x/y` (% от контейнера,
центр блока); у `capsule` ещё `w/h` (%, форма самой пилюли); у `title/number/online/power` —
`fontSize` (px) и опциональный `color` (один из `SceneColor`, `null` — явный сброс на автоматический цвет).

Хранение: `settings.ts` (`getSetting/setSetting`, ключ `receiver.volumeLayout`, одна JSON-карта на все
блоки). Валидация тела PUT — `validateVolumeBlockPatch` в `services.ts`. API:
`GET /api/receiver/volume/layout` (вся карта), `PUT /api/receiver/volume/layout/:id` (мёрджит один блок,
отдаёт карту целиком), `DELETE /api/receiver/volume/layout` (сброс).

Фронт — `useVolumeLayout()` в `use-volume.ts`, рисует и двигает — `VolumeCanvas` (`volume-canvas.tsx`).
Протяжка блока — `pointerdown/move/up` на контейнере, позиция в процентах считает `dragBlock()` из
`volume-layout.ts`. Мини-панель выбранного блока (`BlockPanel`) — ползунки размера/шрифта и свотчи цвета.
Для замеров/тестов у контейнера есть `data-testid='volume-canvas-container'`, у самого блока капсулы —
`data-testid='volume-canvas-capsule'`.

**Commit-on-release — обязательный паттерн здесь и везде на этой вкладке.** `<input type=range>` в React
шлёт `onChange` НЕПРЕРЫВНО на нативный `input`-event (не только по отпусканию). Раньше PUT уходил на каждое
промежуточное значение — пачками в секунду, ответы гонялись и прилетали не по порядку, сыпались ложные
тосты «не удалось сохранить». Правильно: `onChange` только двигает блок локально (`setLocal`/оверлей,
без сети), а `onPointerUp`/`onKeyUp`/`onBlur` коммитят один реальный PUT с финальным значением
(`commitField` в `volume-canvas.tsx`). Тот же приём — у `RangeSlider` в LED-карточке (§3) и у самой
протяжки громкости (`makeVolumeSender`/`createLatestSender` в `use-volume.ts`/`volume-drag.ts`: финальное
значение `final=true` одно пишется в общий кэш `['receiver']`, промежуточные — не пишутся, иначе дёргались
бы тяжёлые блоки TV/Marantz, читающие тот же кэш).

### Известные грабли

1. **Коммит жеста — один раз на `pointerup`/`onBlur`, никогда на каждый `onChange`.** См. выше — уже дважды
   чинили флуд запросов и гонку ответов по этой причине.
2. **После правки кода — обязателен настоящий `sudo systemctl restart server-panel`.** Node не подхватывает
   файлы на диске сам (это не `vite dev` с HMR, а собранный `dist/server.js`). Диагностику уже путали
   дважды, принимая старое поведение сервера за «фикс не сработал».
3. **Открытая вкладка браузера может держать старый JS-бандл.** После рестарта — обязателен жёсткий
   рефреш (Ctrl+Shift+R / очистка кэша), иначе проверяется старый код.
4. **Решено (подтверждено 2026-11-24, реальный замер Playwright на телефонном viewport).** Раньше была
   только десктопная проверка (1280×800); теперь измерено и на 390×844 (iPhone). Блок `capsule` теперь
   получил свой `data-testid='volume-canvas-capsule'` (постоянно, не убирать — пригодится для будущих
   замеров), у контейнера уже был `data-testid='volume-canvas-container'`. Результаты
   (`getBoundingClientRect` через Playwright, логин — реальная cookie-сессия `/api/auth/login`):

   | viewport | контейнер (px) | аспект контейнера w/h | капсула (px) | аспект капсулы w/h |
   |---|---|---|---|---|
   | десктоп 1280×800 | 294.0×670.0 | 0.4388 | 267.5×596.3 | 0.4487 |
   | телефон 390×844  | 331.8×746.4 | 0.4444 | 301.9×664.3 | 0.4544 |

   Аспект капсулы на телефоне (0.4544) практически совпадает с десктопным (0.4487, разница ~1.3%) —
   `aspect-[4/9]` на контейнере (`index.tsx`, блок `fill` внутри `CardContent`) одинаково хорошо работает
   на обоих экранах, визуально — узкая вытянутая пилюля на обоих (скриншоты сохранены как
   `capsule-desktop.png`/`capsule-phone.png` в рамках диагностики, в репозиторий не коммитились). Менять
   `aspect-[4/9]` не потребовалось. Если проблема всплывёт снова на каком-то конкретном устройстве — сначала
   проверить его реальный пиксельный аспект тем же способом (Playwright + `device_scale_factor`/реальный
   viewport этого устройства), не менять класс вслепую.

## 3. Карточка LED-ленты

Файлы: `frontend/src/features/universal/led-card.tsx` (фронт), `backend/src/routes/led.ts` (API),
`backend/src/services/smarthomeScenes.ts` (общие `SCENE_COLORS`/`SCENE_ICONS`, используются и здесь).

Четыре плитки (`LED_TILE_IDS`/`LED_VIEW_IDS`): `led-light` (вкл/выкл ленты), `led-dark-scene` (Dark Scene
Enhancement), `led-sensitivity` (Low/Medium/High по кругу), `led-activate` (кнопка-момент «Light and Shadow
Dream», `source: 'scene'`, без ON/OFF-бейджа). Набор сущностей **фиксирован** (это не каталог команд, как у
TV/Marantz) — редактируется только вид (подпись/значок/цвет) через тот же `TileDialog`, что у обычных
плиток (`dialogs.tsx`), и порядок — тем же общим механизмом `layout.<page>` (`layout.ts`/`settings.ts`,
страница `led-tiles`), что у перетаскиваемых карточек на странице.

Вид хранится в `settings.ts` под ключом `led.view` (как и `receiver.volumeSkin`/`receiver.volumeLayout`) —
GET/PUT `/api/led/remote/view[/:id]` в `led.ts`.

Ниже плиток — блок «Цвет ленты / Насыщенность / Число сегментов / Яркость» (порядок именно такой —
насыщенность-сегменты-яркость, владелец явно попросил этот порядок, раньше был другой). Слайдеры —
`RangeSlider` (общий компонент внутри `led-card.tsx`, не вынесен в `components/`): толстый трек (`h-10`),
подпись и число лежат прямо на залитой части (`overlay`, без отдельной строки текста), без круглого
бегунка-ручки — только залитая полоса. Тот же commit-on-release, что у громкости: `onChange` — локальный
отклик, `onCommit` (по `pointerup`/`onKeyDown` Home/End/стрелки) — реальный PUT.

Размер этого конкретного блока — отдельная настройка `resizingPalette` в `led-card.tsx` (своя кнопка
«Scaling», не путать с общим `editing` плиток), хранится backend-ключом `led.paletteSize`
(`LED_PALETTE_SIZE_KEY` в `led.ts`, px, а не % — у блока нет родительского канваса фиксированного размера,
как у `volumeLayout`). `null` — размер не задан, фронт использует адаптивную CSS-вёрстку
(`col-span-2` в сетке плиток); как только задан — явный `width/height` в px перекрывает её.

BLE-протокол самой ленты (uac088, custom_component `uac_ble_light`) здесь не описывается — управление идёт
только через сущности Home Assistant (`ENTITY` в `led.ts`), сам протокол — в отдельном репозитории
`~/homeassistant/config/custom_components/uac_ble_light/`, за пределами `server-panel`.

## 4. Общие паттерны репозитория

- **`backend/src/settings.ts`** — общее key-value хранилище (`getSetting<T>(key, fallback)` /
  `setSetting(key, value)`, JSON в одной таблице SQLite). Все мелкие настройки вида/раскладки идут сюда:
  `receiver.volumeSkin`, `receiver.volumeLayout`, `led.view`, `led.paletteSize`, `layout.<page>` и т.п. —
  **не изобретать новый способ хранения** для похожей мелкой настройки, класть туда же новым ключом.
- **`backend/src/audit.ts`** — журнал действий (`/api/audit`). Вызывается **в начале обработчика, до
  попытки реального действия** (см. `deny()` в `led.ts`, пишет `result: 'denied'/'error'` даже если команда
  не дошла до устройства) — удобно для диагностики «дошёл ли запрос до сервера вообще» независимо от того,
  как ответило устройство/HA.
- **Обязательный порядок проверки после правок кода** (из `CLAUDE.md` этого репозитория): `npx tsc -b`
  (или `npm run build`, он уже включает `tsc -b && vite build` на фронте), `npm test` в обоих пакетах
  (`frontend`: `tsx --test src/lib/*.test.ts src/features/*/*.test.tsx`; `backend`: `tsx --test
  src/*.test.ts src/**/*.test.ts`), `npm run lint` на фронте.
- **Бэкапы перед правкой файла**: копия `<файл>.bak-YYYYMMDD-HHMM` рядом с оригиналом перед каждой правкой
  (см. множество таких файлов в `volume-control/`, `led.ts` и др.) — заведённая в этом проекте привычка,
  поддерживать её и дальше.
- **Рестарт панели — только владелец.** Агент готовит команду (`sudo systemctl restart server-panel`)
  отдельным блоком и не выполняет sudo сам.
- **Избегать полной перезаписи файлов (`Write`)** — точечные правки (`Edit`), чтобы не триггерить защиту
  Auto Mode (см. правило 4 в `CLAUDE.md` репозитория).

---

## Обновление 2026-12-12: «Пульт» на движке раскладки (актуальнее разделов выше)

Все вкладки группы «Пульт» — UNIVERSAL, MARANTZ, TV, UGOOS, VOLUME, Deye, TOWER — собраны на одном движке раскладки
(`frontend/src/lib/pad.ts`, `components/pad/*`, сервер `/api/pad/:page`, ключ настроек `pad.<страница>`). Раскладка по
умолчанию задаётся в коде вкладки (`*_BLOCKS`/`*_PAD`), сохранённая владельцем — в SQLite; «Сбросить страницу» → `{ v: 1 }`.

- **Высота**: ряд страницы подгоняется под измеренную видимую высоту окна (`useFitHeight`, приложение с экрана «Домой»
  на iPad Pro 11″ — 1194×834 CSS px), 12 колонок × 21 ряд без прокрутки; блок сжимает ячейки, чтобы ничего не обрезалось.
  В режиме правки сетка тоже вписывается под тулбар и лоток «Скрытые».
- **UNIVERSAL**: блоки TV / MARANTZ / Выключатели / LED лента — квадратные плитки одного размера (`square`), «LED цвет» —
  чувствительность 1 2 3, палитра, бегунки Яркость → Насыщенность → Сегменты; капсула громкости — блок-виджет на всю высоту.
  Deye и TOWER отсюда убраны.
- **Deye** (`universal/deye-tab.tsx`) и **TOWER** (`universal/tower-tab.tsx`) — свои вкладки; данные те же
  (`useDeyeParts`, `useTowerParts`).
- **Графики Deye** (`universal/deye-chart.tsx`, математика — `lib/deye-chart.ts`): всё от нуля вверх, у величин с
  направлением две серии по модулю (заряд — зелёный, разряд — оранжевый; из сети / в сеть), напряжение — тонкая
  синяя линия со своей шкалой справа. Под графиком — часы по Киеву на круглых значениях. Палец или мышь — курсор,
  общий для всех графиков вкладки, после отпускания держится ~2 с. Периоды: «5 мин» (живой, сырые точки, опрос раз
  в 5 с; `/api/deye/history?minutes=5`, сервер берёт у deye-monitor час и вырезает 5 минут) и 6/12/24 ч (до 300
  точек, опрос раз в 30 с). Настройка `deye.historyHours`: 6/12/24 или `'5m'`. Знаки: battery < 0 — заряд,
  grid > 0 — из сети.
- **TV / UGOOS** (`simple-remote/remote-pad.tsx`): кнопки простого пульта — элементы блоков (id «устройство.кнопка»),
  панели «123»/«Подробнее» — обычные блоки; «Настроить пульт» — внизу страницы.
- **VOLUME** (`receiver/volume-tab.tsx`): капсула одним блоком-виджетом; на телефоне — прежний полноэкранный вид.
- **Боковое меню**: тонкие контурные значки без подписей (название — в подсказке), свои SVG в `layout/nav-icons.tsx`;
  на iPad без прокрутки 13 разделов + «Ещё».
