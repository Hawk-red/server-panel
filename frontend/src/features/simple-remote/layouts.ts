// Раскладки простых пультов в стиле Smart Life (как у владельца в приложении: тёмный фон, круглые/овальные
// кнопки, крупный круглый D-pad с OK). Только данные — рисует их SimpleRemote (simple-remote.tsx).
//
// id кнопки — это id из словаря кнопок устройства на сервере (tvRemote.ts / receiverRemote.ts / ugoosRemote.ts,
// REMOTE_DEFAULTS): команда берётся оттуда с учётом «Настроить пульт». Существующие id НЕ переименовываем — на них
// по id ссылаются плитки вкладки UNIVERSAL (universalRemote.ts). device — какому устройству уходит нажатие: так
// на пульте UGOOS «Питание телевизора» идёт путём питания Samsung, а громкость — на ресивер Marantz.
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Ellipsis,
  Eject,
  FastForward,
  House,
  LayoutGrid,
  List,
  Menu,
  Minus,
  Monitor,
  Pause,
  Play,
  Plus,
  Power,
  Rewind,
  SkipBack,
  SkipForward,
  Square,
  Tv,
  Undo2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react'

export type RemoteDevice = 'tv' | 'receiver' | 'ugoos'

/** Кнопка с командой: id из словаря кнопок своего устройства. icon — значок, text — короткая подпись на кнопке
 *  (если нет значка), label — полное название для скринридера/подсказки. tone — особый цвет: power (красный значок),
 *  red/green/yellow/blue — цветные кнопки ТВ */
export type CmdKey = { id: string; device: RemoteDevice; label: string; icon?: LucideIcon; text?: string; tone?: 'power' | 'red' | 'green' | 'yellow' | 'blue' }
/** Кнопка-раскрывашка: открывает панель поверх пульта (а не отправляет команду) */
export type PanelKey = { open: string; label: string; icon?: LucideIcon; text?: string }
export type RemoteKey = CmdKey | PanelKey
export const isPanelKey = (k: RemoteKey): k is PanelKey => 'open' in k

export type Dpad = { up: CmdKey; down: CmdKey; left: CmdKey; right: CmdKey; ok: CmdKey }
export type Row =
  /** ряд круглых кнопок */
  | { kind: 'keys'; keys: RemoteKey[]; caption?: string }
  /** ряд овальных кнопок с текстом (входы, режимы, «123»/«Подробнее») */
  | { kind: 'pills'; keys: RemoteKey[]; caption?: string }
  /** круглый D-pad с OK; side — кнопки слева/справа от круга (качель громкости, Mute…), corners — по углам
   *  квадрата вокруг круга (INFO/OPTION/BACK/SETUP у Marantz), size — lg у UGOOS (стиль Apple TV) */
  | { kind: 'dpad'; pad: Dpad; size?: 'md' | 'lg'; left?: { rocker: [CmdKey, CmdKey] }; right?: CmdKey[]; corners?: [CmdKey, CmdKey, CmdKey, CmdKey] }
export type Panel = { id: string; title: string; rows: Row[] }
export type RemoteLayout = { id: 'samsung' | 'marantz' | 'ugoos'; title: string; devices: RemoteDevice[]; rows: Row[]; panels: Panel[] }

const tv = (id: string, label: string, extra: Partial<CmdKey> = {}): CmdKey => ({ id, device: 'tv', label, ...extra })
const av = (id: string, label: string, extra: Partial<CmdKey> = {}): CmdKey => ({ id, device: 'receiver', label, ...extra })
const ug = (id: string, label: string, extra: Partial<CmdKey> = {}): CmdKey => ({ id, device: 'ugoos', label, ...extra })

const arrows = (k: (id: string, label: string, extra?: Partial<CmdKey>) => CmdKey, ids: { up: string; down: string; left: string; right: string; ok: string }): Dpad => ({
  up: k(ids.up, 'Вверх', { icon: ChevronUp }),
  down: k(ids.down, 'Вниз', { icon: ChevronDown }),
  left: k(ids.left, 'Влево', { icon: ChevronLeft }),
  right: k(ids.right, 'Вправо', { icon: ChevronRight }),
  ok: k(ids.ok, 'OK', { text: 'OK' }),
})

/** Samsung 55″ — как пульт «S A M S U N G 55"» владельца в Smart Life */
export const SAMSUNG: RemoteLayout = {
  id: 'samsung',
  title: 'Samsung 55″',
  devices: ['tv'],
  rows: [
    { kind: 'keys', keys: [tv('source', 'Источник (Source)', { icon: Eject }), tv('power', 'Питание', { icon: Power, tone: 'power' }), tv('menu', 'Меню', { icon: List })] },
    { kind: 'keys', keys: [tv('return', 'Назад', { icon: Undo2 }), tv('home', 'Домой', { icon: House }), tv('info', 'Display (INFO)', { icon: Monitor })] },
    {
      kind: 'dpad',
      pad: arrows(tv, { up: 'nav-up', down: 'nav-down', left: 'nav-left', right: 'nav-right', ok: 'enter' }),
      left: { rocker: [tv('vol-up', 'Громкость +', { icon: Plus }), tv('vol-down', 'Громкость −', { icon: Minus })] },
      right: [tv('mute', 'Mute', { icon: VolumeX }), tv('apps', 'Приложения', { icon: LayoutGrid })],
    },
    { kind: 'keys', keys: [tv('rew', 'Перемотка назад', { icon: Rewind }), tv('play', 'Воспроизведение', { icon: Play }), tv('ff', 'Перемотка вперёд', { icon: FastForward })] },
    { kind: 'keys', keys: [tv('prev', 'Предыдущий', { icon: SkipBack }), tv('pause', 'Пауза', { icon: Pause }), tv('stop', 'Стоп', { icon: Square }), tv('next', 'Следующий', { icon: SkipForward })] },
    { kind: 'pills', keys: [{ open: 'digits', label: 'Цифры', text: '123' }, { open: 'more', label: 'Подробнее', text: 'Подробнее' }] },
  ],
  panels: [
    {
      id: 'digits',
      title: 'Цифры',
      rows: [
        { kind: 'keys', keys: [1, 2, 3].map((n) => tv(`num-${n}`, String(n), { text: String(n) })) },
        { kind: 'keys', keys: [4, 5, 6].map((n) => tv(`num-${n}`, String(n), { text: String(n) })) },
        { kind: 'keys', keys: [7, 8, 9].map((n) => tv(`num-${n}`, String(n), { text: String(n) })) },
        { kind: 'keys', keys: [tv('ttx', 'Телетекст (TTX/MIX)', { text: 'TTX' }), tv('num-0', '0', { text: '0' }), tv('prech', 'Предыдущий канал (PRE-CH)', { text: 'PRE' })] },
      ],
    },
    {
      id: 'more',
      title: 'Подробнее',
      rows: [
        { kind: 'pills', caption: 'Каналы', keys: [tv('p-up', 'Канал +', { text: 'P +' }), tv('p-down', 'Канал −', { text: 'P −' }), tv('ch-list', 'Список каналов', { text: 'CH LIST' })] },
        { kind: 'pills', keys: [tv('guide', 'Гид', { text: 'GUIDE' }), tv('tools', 'Инструменты', { text: 'TOOLS' }), tv('exit', 'Выход', { text: 'EXIT' })] },
        { kind: 'pills', keys: [tv('content', 'Контент', { text: 'CONTENT' }), tv('psize', 'Размер картинки', { text: 'P.SIZE' }), tv('ad', 'AD/SUBT.', { text: 'AD/SUBT' })] },
        {
          kind: 'keys',
          caption: 'Цветные',
          keys: [
            tv('color-a', 'Красная (A)', { text: 'A', tone: 'red' }),
            tv('color-b', 'Зелёная (B)', { text: 'B', tone: 'green' }),
            tv('color-c', 'Жёлтая (C)', { text: 'C', tone: 'yellow' }),
            tv('color-d', 'Синяя (D)', { text: 'D', tone: 'blue' }),
          ],
        },
      ],
    },
  ],
}

/** Marantz NR1604 — как пульт «M A R A N T Z» владельца. Входы подписаны так, как он их называет; команда —
 *  настоящий вход ресивера по старому пульту: PS4 = TV AUDIO, MacMini = MEDIA PLAYER, iPad = CBL/SAT,
 *  TV BOX = BLU-RAY (ANDROID), FRONT = AUX */
export const MARANTZ: RemoteLayout = {
  id: 'marantz',
  title: 'Marantz NR1604',
  devices: ['receiver'],
  rows: [
    { kind: 'keys', keys: [av('vol-down', 'VOLUME −', { icon: Minus }), av('mute', 'Mute', { icon: VolumeX }), av('vol-up', 'VOLUME +', { icon: Plus })], caption: 'VOLUME' },
    {
      kind: 'dpad',
      pad: arrows(av, { up: 'nav-up', down: 'nav-down', left: 'nav-left', right: 'nav-right', ok: 'enter' }),
      corners: [av('info', 'INFO', { text: 'INFO' }), av('option', 'OPTION', { text: 'OPTION' }), av('back', 'BACK', { text: 'BACK' }), av('setup', 'SETUP', { text: 'SETUP' })],
    },
    { kind: 'pills', caption: 'Smart Select', keys: [av('ss-1', 'Smart Select 1', { text: '1' }), av('ss-2', 'Smart Select 2', { text: '2' }), av('ss-3', 'Smart Select 3', { text: '3' })] },
    { kind: 'pills', caption: 'Режим звука', keys: [av('sm-movie', 'MOVIE', { text: 'MOVIE' }), av('sm-music', 'MUSIC', { text: 'MUSIC' }), av('sm-game', 'GAME', { text: 'GAME' })] },
    { kind: 'pills', caption: 'Входы', keys: [av('in-game', 'Вход GAME', { text: 'GAME' }), av('in-tv', 'Вход PS4 (TV AUDIO)', { text: 'PS4' }), av('in-mplay', 'Вход MacMini (MEDIA PLAYER)', { text: 'MacMini' })] },
    { kind: 'pills', keys: [av('in-cblsat', 'Вход iPad (CBL/SAT)', { text: 'iPad' }), av('in-bd', 'Вход TV BOX (BLU-RAY)', { text: 'TV BOX' }), av('in-aux', 'Вход FRONT (AUX)', { text: 'FRONT' })] },
  ],
  panels: [],
}

/** UGOOS SK1 — в стиле пульта Apple TV («APPLE TV 🍏» у владельца). Громкость и Mute — ресивер Marantz (звук идёт
 *  через него), «Питание телевизора» — путь питания Samsung (ключ по сети или сцена scene.tv_on) */
export const UGOOS: RemoteLayout = {
  id: 'ugoos',
  title: 'UGOOS SK1',
  devices: ['ugoos', 'tv', 'receiver'],
  rows: [
    { kind: 'keys', keys: [tv('power', 'Питание телевизора', { icon: Tv, tone: 'power' }), ug('power', 'Питание UGOOS', { icon: Power, tone: 'power' }), ug('back', 'Назад', { icon: Undo2 })] },
    { kind: 'keys', keys: [av('vol-up', 'Громкость + (Marantz)', { icon: Plus }), ug('home', 'Домой', { icon: House }), av('vol-down', 'Громкость − (Marantz)', { icon: Minus })] },
    { kind: 'dpad', size: 'lg', pad: arrows(ug, { up: 'dpad-up', down: 'dpad-down', left: 'dpad-left', right: 'dpad-right', ok: 'ok' }) },
    { kind: 'keys', keys: [{ open: 'more', label: 'Подробнее', icon: Ellipsis }, ug('menu', 'Меню', { icon: Menu })] },
  ],
  panels: [{ id: 'more', title: 'Подробнее', rows: [{ kind: 'keys', caption: 'Ресивер', keys: [av('mute', 'Mute (Marantz)', { icon: VolumeX })] }] }],
}
