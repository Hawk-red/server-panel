// Android TV бокс UGOOS SK1: статус и отправка ключей пульта напрямую по ADB (без Home Assistant — тот только
// путал дело: ADB-сессия между HA и боксом сама рвётся от сна/Wi-Fi, и HA из-за этого считал кнопки «недоступны»,
// хотя ручной `adb -s <host:port> shell input keyevent ...` с этого же сервера прекрасно работал).
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { config } from '../config.js'
import { ExecError, run } from '../exec.js'
import { errText } from '../mask.js'
import { TvError } from './tv.js'

export { TvError }

/** Белый список ключей: android keyevent-имена без префикса KEYCODE_ (D-pad/HOME/BACK/MENU), плюс громкость/mute/питание */
export const KEYS: Record<string, { title: string; verified: boolean }> = {
  POWER: { title: 'Питание', verified: true },
  HOME: { title: 'Домой', verified: true },
  BACK: { title: 'Назад', verified: true },
  MENU: { title: 'Меню', verified: true },
  DPAD_UP: { title: 'Вверх', verified: true },
  DPAD_DOWN: { title: 'Вниз', verified: true },
  DPAD_LEFT: { title: 'Влево', verified: true },
  DPAD_RIGHT: { title: 'Вправо', verified: true },
  DPAD_CENTER: { title: 'OK (центр)', verified: true },
  VOL_UP: { title: 'Громкость +', verified: true },
  VOL_DOWN: { title: 'Громкость −', verified: true },
  MUTE: { title: 'Mute', verified: true },
  // 18.12.2026, экран по макету: стандартные keyevent Android (бокс на Android 14); нажатиями не проверялись — verified:false
  SLEEP: { title: 'Сон', verified: false },
  WAKEUP: { title: 'Разбудить', verified: false },
  APP_SWITCH: { title: 'Недавние', verified: false },
  SETTINGS: { title: 'Настройки', verified: false },
  SEARCH: { title: 'Поиск / голос', verified: false },
  INFO: { title: 'Info', verified: false },
  SYSRQ: { title: 'Скриншот', verified: false },
  MEDIA_REWIND: { title: 'Перемотка назад', verified: false },
  MEDIA_PLAY_PAUSE: { title: 'Пуск / пауза', verified: false },
  MEDIA_FAST_FORWARD: { title: 'Перемотка вперёд', verified: false },
  MEDIA_STOP: { title: 'Стоп', verified: false },
  MEDIA_PREVIOUS: { title: 'Предыдущий', verified: false },
  MEDIA_NEXT: { title: 'Следующий', verified: false },
  CAPTIONS: { title: 'Субтитры', verified: false },
  MEDIA_AUDIO_TRACK: { title: 'Аудиодорожка', verified: false },
  // приложения — только установленные на боксе (pm list packages, 18.12.2026); запуск — monkey по категории LAUNCHER
  APP_YOUTUBE: { title: 'YouTube', verified: false },
  APP_CHROME: { title: 'Браузер (Chrome)', verified: false },
  APP_FILES: { title: 'Файлы (File Manager+)', verified: false },
  APP_TOTALCMD: { title: 'Total Commander', verified: false },
  APP_VLC: { title: 'VLC', verified: false },
}
/** Приложение-ключ → пакет Android */
export const APPS: Record<string, string> = {
  APP_YOUTUBE: 'com.google.android.youtube',
  APP_CHROME: 'com.android.chrome',
  APP_FILES: 'com.alphainventor.filemanager',
  APP_TOTALCMD: 'com.ghisler.android.TotalCommander',
  APP_VLC: 'org.videolan.vlc',
}
/** Название текущего приложения на табло: известные пакеты — по-человечески, остальные — последняя часть имени пакета */
const APP_TITLES: Record<string, string> = {
  'com.android.launcher3': 'Главный экран',
  'com.uapplication.launcher': 'Главный экран',
  'com.google.android.tvlauncher': 'Главный экран',
  'com.google.android.youtube': 'YouTube',
  'com.google.android.youtube.tv': 'YouTube',
  'com.android.chrome': 'Chrome',
  'com.alphainventor.filemanager': 'Файлы',
  'com.ghisler.android.TotalCommander': 'Total Commander',
  'com.droidlogic.FileBrower': 'Файлы',
  'org.videolan.vlc': 'VLC',
  'com.android.tv.settings': 'Настройки',
  'com.android.settings': 'Настройки',
  'com.google.android.katniss': 'Поиск',
  'org.acestream.node': 'Ace Stream',
  'com.ionitech.airscreen': 'AirScreen',
}
export const appTitle = (pkg: string) => APP_TITLES[pkg] ?? pkg.split('.').pop()!.replace(/^./, (c) => c.toUpperCase())
export const isKey = (k: unknown): k is string => typeof k === 'string' && Object.hasOwn(KEYS, k)
/** Без записи в журнал: слишком частые */
export const QUIET_KEYS = new Set(['VOL_UP', 'VOL_DOWN', 'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT'])

/** Ключ -> полный android keyevent (с префиксом KEYCODE_), который реально уходит в `adb shell input keyevent` */
const KEYCODES: Record<string, string> = {
  POWER: 'KEYCODE_POWER',
  HOME: 'KEYCODE_HOME',
  BACK: 'KEYCODE_BACK',
  MENU: 'KEYCODE_MENU',
  DPAD_UP: 'KEYCODE_DPAD_UP',
  DPAD_DOWN: 'KEYCODE_DPAD_DOWN',
  DPAD_LEFT: 'KEYCODE_DPAD_LEFT',
  DPAD_RIGHT: 'KEYCODE_DPAD_RIGHT',
  DPAD_CENTER: 'KEYCODE_DPAD_CENTER',
  VOL_UP: 'KEYCODE_VOLUME_UP',
  VOL_DOWN: 'KEYCODE_VOLUME_DOWN',
  MUTE: 'KEYCODE_VOLUME_MUTE',
  SLEEP: 'KEYCODE_SLEEP',
  WAKEUP: 'KEYCODE_WAKEUP',
  APP_SWITCH: 'KEYCODE_APP_SWITCH',
  SETTINGS: 'KEYCODE_SETTINGS',
  SEARCH: 'KEYCODE_SEARCH',
  INFO: 'KEYCODE_INFO',
  SYSRQ: 'KEYCODE_SYSRQ',
  MEDIA_REWIND: 'KEYCODE_MEDIA_REWIND',
  MEDIA_PLAY_PAUSE: 'KEYCODE_MEDIA_PLAY_PAUSE',
  MEDIA_FAST_FORWARD: 'KEYCODE_MEDIA_FAST_FORWARD',
  MEDIA_STOP: 'KEYCODE_MEDIA_STOP',
  MEDIA_PREVIOUS: 'KEYCODE_MEDIA_PREVIOUS',
  MEDIA_NEXT: 'KEYCODE_MEDIA_NEXT',
  CAPTIONS: 'KEYCODE_CAPTIONS',
  MEDIA_AUDIO_TRACK: 'KEYCODE_MEDIA_AUDIO_TRACK',
}

const serial = () => `${config.ugoos.host}:${config.ugoos.port}`

// Подменяемый исполнитель adb (тесты подставляют подставной adb, настоящий бокс не трогают)
type Runner = (args: string[], opts?: { timeoutMs?: number }) => Promise<string>
// Свой каталог adb панели (ключ adbkey, разрешённый на боксе 18.12.2026): HOME только для вызовов adb. Домашний каталог
// пользователя panel (/opt/server-panel) ему не принадлежит — adb не мог создать ~/.android и не запускал сервер (с 17.12)
export const ADB_HOME = path.join(config.dataDir, 'adb')
let adbHomeReady = false
const adbEnv = () => {
  if (!adbHomeReady) {
    try {
      mkdirSync(ADB_HOME, { recursive: true, mode: 0o700 })
    } catch {
      /* нет прав — ошибку покажет сам adb */
    }
    adbHomeReady = true
  }
  return { HOME: ADB_HOME }
}
export const deps: { run: Runner } = { run: (args, opts) => run('adb', args, { ...opts, env: adbEnv() }) }

const adbErr = (e: unknown): TvError => {
  if (e instanceof ExecError) {
    if (e.code === 'ENOENT') return new TvError('На сервере не найден adb (команда не установлена)', 'offline')
    if (e.code === 'ETIMEDOUT') return new TvError('Бокс не ответил по ADB (таймаут)', 'offline')
    return new TvError(`Бокс не выполнил ADB-команду: ${errText(e)}`, 'offline')
  }
  return new TvError(`Ошибка связи с боксом по ADB: ${errText(e)}`, 'offline')
}

// adb connect перед командой — подстраховка на случай разрыва сессии (бокс спал, Wi-Fi мигнул), не чаще раза
// в CONNECT_CACHE_MS. Неудачный connect НЕ блокирует саму команду — пробуем keyevent всё равно: вдруг сессия
// и так жива, а если бокс правда недоступен, понятная ошибка придёт от самой команды (как у ИК-пульта)
const CONNECT_CACHE_MS = 30_000
let lastConnectAt = 0
export const resetConnectCache = () => void (lastConnectAt = 0)

async function ensureConnected(): Promise<void> {
  if (Date.now() - lastConnectAt < CONNECT_CACHE_MS) return
  lastConnectAt = Date.now()
  try {
    await deps.run(['connect', serial()], { timeoutMs: 5000 })
  } catch {
    /* не страшно — пробуем команду всё равно, см. комментарий выше */
  }
}

/** awake — бодрствует (экран включён) / спит, app — приложение на экране; null — бокс не ответил или не отдал */
export type UgoosStatus = { online: boolean; keys: string[]; at: number; awake: boolean | null; app: { package: string; title: string } | null }
const STATUS_CACHE_MS = 3000
let statusCache: UgoosStatus | null = null
export const resetStatus = () => void (statusCache = null)

/** Лёгкая проверка «в сети» для индикатора в интерфейсе — на отправку команд не влияет, только на бейдж статуса */
export async function getStatus(force = false): Promise<UgoosStatus> {
  if (!force && statusCache && Date.now() - statusCache.at < STATUS_CACHE_MS) return statusCache
  let online = false
  try {
    await ensureConnected()
    const out = await deps.run(['-s', serial(), 'get-state'], { timeoutMs: 4000 })
    online = out.trim() === 'device'
  } catch {
    online = false
  }
  let awake: boolean | null = null
  let app: UgoosStatus['app'] = null
  if (online) {
    try {
      // один лёгкий вызов (~0,1 с на боксе): состояние питания и верхнее приложение
      const out = await deps.run(['-s', serial(), 'shell', 'dumpsys power | grep -m1 mWakefulness=; dumpsys activity activities | grep -m1 topResumedActivity'], { timeoutMs: 5000 })
      ;({ awake, app } = parseState(out))
    } catch {
      /* статус «в сети» есть, подробностей нет */
    }
  }
  return (statusCache = { online, keys: Object.keys(KEYS), at: Date.now(), awake, app })
}

/** Разбор `dumpsys power` (mWakefulness=Awake|Asleep|Dozing|Dreaming) и `topResumedActivity=ActivityRecord{… u0 пакет/.Активность …}` */
export function parseState(out: string): Pick<UgoosStatus, 'awake' | 'app'> {
  const w = out.match(/mWakefulness=(\w+)/)?.[1]
  const awake = w ? w === 'Awake' || w === 'Dreaming' : null
  const pkg = out.match(/topResumedActivity=ActivityRecord\{\S+ u\d+ ([\w.]+)\//)?.[1]
  return { awake, app: awake && pkg ? { package: pkg, title: appTitle(pkg) } : null }
}

export type KeyResult = { key: string; via: string }

/** Команда отправляется для любого ключа из белого списка независимо от текущего статуса — как у ИК-пульта,
 *  бокс часто уходит в сон и выпадает из сети, и раньше (через HA) это полностью блокировало кнопку */
export async function sendKey(key: string): Promise<KeyResult> {
  if (!isKey(key)) throw new TvError('Эта кнопка недопустима', 'bad')
  await ensureConnected()
  const pkg = APPS[key]
  const args = pkg ? ['shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1'] : ['shell', 'input', 'keyevent', KEYCODES[key]]
  try {
    await deps.run(['-s', serial(), ...args], { timeoutMs: 8000 })
  } catch (e) {
    throw adbErr(e)
  }
  statusCache = null // бокс мог включиться/выключиться — следующий статус перечитать заново
  return { key, via: pkg ? `ADB, запуск ${pkg}` : `ADB, ${KEYCODES[key]}` }
}
