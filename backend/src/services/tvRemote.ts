// Экранный пульт Samsung AA59-00602A: кнопки, ключи по умолчанию и привязки (настройка tv.remote, общая для всех устройств).
import { getSetting, setSetting } from '../settings.js'
import { isKey, KEYS, TvError } from './tv.js'

export const SETTING_KEY = 'tv.remote'

export const REMOTE_DEFAULTS: Record<string, string | null> = {
  power: 'KEY_POWER',
  source: 'KEY_SOURCE',
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`num-${i}`, `KEY_${i}`])),
  ttx: 'KEY_TTX_MIX',
  prech: 'KEY_PRECH',
  'vol-up': 'KEY_VOLUP',
  'vol-down': 'KEY_VOLDOWN',
  mute: 'KEY_MUTE',
  'ch-list': 'KEY_CH_LIST',
  'p-up': 'KEY_CHUP',
  'p-down': 'KEY_CHDOWN',
  content: 'KEY_CONTENTS',
  menu: 'KEY_MENU',
  guide: 'KEY_GUIDE',
  tools: 'KEY_TOOLS',
  info: 'KEY_INFO',
  'nav-up': 'KEY_UP',
  'nav-down': 'KEY_DOWN',
  'nav-left': 'KEY_LEFT',
  'nav-right': 'KEY_RIGHT',
  enter: 'KEY_ENTER',
  return: 'KEY_RETURN',
  exit: 'KEY_EXIT',
  'color-a': 'KEY_RED',
  'color-b': 'KEY_GREEN',
  'color-c': 'KEY_YELLOW',
  'color-d': 'KEY_CYAN',
  emanual: 'KEY_EMANUAL',
  psize: 'KEY_PICTURE_SIZE',
  ad: 'KEY_AD',
  stop: 'KEY_STOP',
  rew: 'KEY_REWIND',
  play: 'KEY_PLAY',
  pause: 'KEY_PAUSE',
  ff: 'KEY_FF',
  // кнопки простого пульта (Smart Life), которых не было у AA59-00602A; существующие id выше не меняются —
  // на них по id ссылаются плитки UNIVERSAL (universalRemote.ts)
  home: 'KEY_HOME',
  apps: 'KEY_APP_LIST',
  prev: 'KEY_REWIND_',
  next: 'KEY_FF_',
  // кнопки макета экрана SAMSUNG (18.12.2026)
  hdmi1: 'KEY_HDMI1',
  hdmi2: 'KEY_HDMI2',
  hdmi3: 'KEY_HDMI3',
  voice: 'KEY_BT_VOICE',
  caption: 'KEY_CAPTION',
  mts: 'KEY_MTS',
  pmode: 'KEY_PMODE',
  'tv-sound': 'KEY_SRS',
  game: 'KEY_GAME',
  'screen-off': 'KEY_ESAVING',
  sleep: 'KEY_SLEEP',
  help: 'KEY_E_MANUAL',
  fav: 'KEY_FAVCH',
  netflix: 'APP_NETFLIX',
  youtube: 'APP_YOUTUBE',
  appletv: 'APP_APPLETV',
  spotify: 'APP_SPOTIFY',
}
export const REMOTE_BUTTONS = Object.keys(REMOTE_DEFAULTS)

export type CommandInfo = { command: string; title: string; group: string; verified: boolean }
export const commandCatalog = (): CommandInfo[] =>
  Object.entries(KEYS).map(([command, k]) => ({ command, group: command.startsWith('APP_') ? 'Приложения' : 'Ключи ТВ', title: k.verified ? k.title : `${k.title} — не проверено`, verified: k.verified }))

export function getOverrides(): Record<string, string | null> {
  const raw = getSetting<Record<string, unknown>>(SETTING_KEY, {})
  const out: Record<string, string | null> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!Object.hasOwn(REMOTE_DEFAULTS, k)) continue
    if (v === null) out[k] = null
    else if (isKey(v)) out[k] = v
  }
  return out
}
export const getBindings = () => ({ ...REMOTE_DEFAULTS, ...getOverrides() })

/** key: ключ из белого списка, null — без команды, undefined — по умолчанию */
export function setBinding(button: string, key: string | null | undefined) {
  if (!Object.hasOwn(REMOTE_DEFAULTS, button)) throw new TvError('Такой кнопки нет', 'bad')
  if (typeof key === 'string' && !isKey(key)) throw new TvError('Эта команда недопустима', 'bad')
  const cur = getOverrides()
  if (key === undefined || key === REMOTE_DEFAULTS[button]) delete cur[button]
  else cur[button] = key
  setSetting(SETTING_KEY, cur)
}
