// UGOOS SK1 напрямую по ADB: подставной adb (настоящий бокс не трогается) — белый список ключей, маппинг на
// keyevent-ы, подключение-подстраховка перед командой, разбор ошибок, кэш статуса.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, before, beforeEach, describe, it } from 'node:test'
import { ExecError } from '../exec.js'

let ugoos: typeof import('./ugoos.js')
let realRun: (typeof import('./ugoos.js'))['deps']['run']

const SERIAL = '192.168.31.12:5555'

before(async () => {
  process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'ugoos-test-'))
  ugoos = await import('./ugoos.js')
  realRun = ugoos.deps.run
})
afterEach(() => void (ugoos.deps.run = realRun))

type Call = { args: string[] }
function fake(reply: (args: string[]) => string | Error) {
  const calls: Call[] = []
  ugoos.deps.run = async (args) => {
    calls.push({ args })
    const r = reply(args)
    if (r instanceof Error) throw r
    return r
  }
  return calls
}

beforeEach(() => {
  ugoos.resetStatus()
  ugoos.resetConnectCache()
})

describe('белый список ключей UGOOS', () => {
  const WANT = ['POWER', 'HOME', 'BACK', 'MENU', 'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT', 'DPAD_CENTER', 'VOL_UP', 'VOL_DOWN', 'MUTE']
  // 18.12.2026 (экран по макету): стандартные keyevent и установленные приложения — пока не проверены нажатием
  const NEW = ['SLEEP', 'WAKEUP', 'APP_SWITCH', 'SETTINGS', 'SEARCH', 'INFO', 'SYSRQ', 'MEDIA_REWIND', 'MEDIA_PLAY_PAUSE', 'MEDIA_FAST_FORWARD', 'MEDIA_STOP', 'MEDIA_PREVIOUS', 'MEDIA_NEXT', 'CAPTIONS', 'MEDIA_AUDIO_TRACK', 'APP_YOUTUBE', 'APP_CHROME', 'APP_FILES', 'APP_TOTALCMD', 'APP_VLC']
  it('ровно заданные ключи; прежние проверены, новые — нет', () => {
    assert.deepEqual(Object.keys(ugoos.KEYS).sort(), [...WANT, ...NEW].sort())
    assert.ok(WANT.every((k) => ugoos.KEYS[k].verified))
    assert.ok(NEW.every((k) => !ugoos.KEYS[k].verified))
  })
  it('приложение запускается через monkey по категории LAUNCHER, остальное — keyevent', async () => {
    const calls = fake(() => 'ok')
    const r = await ugoos.sendKey('APP_YOUTUBE')
    assert.deepEqual(calls.at(-1)?.args, ['-s', SERIAL, 'shell', 'monkey', '-p', 'com.google.android.youtube', '-c', 'android.intent.category.LAUNCHER', '1'])
    assert.match(r.via, /запуск com\.google\.android\.youtube/)
    await ugoos.sendKey('SYSRQ')
    assert.deepEqual(calls.at(-1)?.args, ['-s', SERIAL, 'shell', 'input', 'keyevent', 'KEYCODE_SYSRQ'])
  })
  it('чужие ключи отклоняются без обращения к adb', async () => {
    const calls = fake(() => 'device')
    for (const k of ['KEY_HOME', 'home', '', '__proto__', 'constructor', 'DPAD_UP\nHOME']) {
      await assert.rejects(() => ugoos.sendKey(k), (e: { code?: string }) => e.code === 'bad', JSON.stringify(k))
    }
    assert.equal(calls.length, 0)
  })
  it('повторяемые при удержании ключи — громкость и D-pad', () => {
    assert.deepEqual([...ugoos.QUIET_KEYS].sort(), ['DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT', 'DPAD_UP', 'VOL_DOWN', 'VOL_UP'].sort())
  })
})

describe('отправка клавиш по ADB', () => {
  it('подключение перед первой командой, затем keyevent с нужным кодом', async () => {
    const calls = fake(() => 'device')
    await ugoos.sendKey('HOME')
    await ugoos.sendKey('BACK')
    assert.deepEqual(calls.map((c) => c.args), [
      ['connect', SERIAL],
      ['-s', SERIAL, 'shell', 'input', 'keyevent', 'KEYCODE_HOME'],
      ['-s', SERIAL, 'shell', 'input', 'keyevent', 'KEYCODE_BACK'],
    ])
  })
  it('каждый ключ маппится на свой android keyevent', async () => {
    const want: Record<string, string> = {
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
    }
    for (const [key, code] of Object.entries(want)) {
      ugoos.resetConnectCache()
      const calls = fake(() => 'device')
      const r = await ugoos.sendKey(key)
      assert.deepEqual(calls.at(-1)?.args, ['-s', SERIAL, 'shell', 'input', 'keyevent', code], key)
      assert.match(r.via, new RegExp(code))
    }
  })
  it('adb connect — не чаще раза за окно кэша подряд', async () => {
    const calls = fake(() => 'device')
    await ugoos.sendKey('DPAD_UP')
    await ugoos.sendKey('DPAD_DOWN')
    await ugoos.sendKey('DPAD_LEFT')
    assert.equal(calls.filter((c) => c.args[0] === 'connect').length, 1)
  })
  it('adb connect не удался — всё равно пробуем keyevent (как у ИК-пульта: пусть решает сама попытка)', async () => {
    const calls = fake((args) => (args[0] === 'connect' ? new Error('device offline') : 'device'))
    const r = await ugoos.sendKey('DPAD_CENTER')
    assert.deepEqual(calls.map((c) => c.args), [
      ['connect', SERIAL],
      ['-s', SERIAL, 'shell', 'input', 'keyevent', 'KEYCODE_DPAD_CENTER'],
    ])
    assert.match(r.via, /KEYCODE_DPAD_CENTER/)
  })
  it('сама ADB-команда не выполнилась — понятная ошибка, без падения с левым текстом', async () => {
    fake((args) => (args[0] === 'connect' ? 'connected' : new ExecError('x', 1, 'error: device offline', '')))
    await assert.rejects(() => ugoos.sendKey('HOME'), (e: { code?: string; message: string }) => e.code === 'offline' && /ADB/.test(e.message))
  })
  it('adb не установлен на сервере (ENOENT) — понятная ошибка', async () => {
    fake((args) => (args[0] === 'connect' ? 'connected' : new ExecError('x', 'ENOENT', '', '')))
    await assert.rejects(() => ugoos.sendKey('HOME'), (e: { code?: string; message: string }) => e.code === 'offline' && /adb/.test(e.message))
  })
})

describe('статус', () => {
  it('get-state=device -> online, список ключей — весь белый список', async () => {
    fake(() => 'device\n')
    const s = await ugoos.getStatus(true)
    assert.equal(s.online, true)
    assert.deepEqual(s.keys.sort(), Object.keys(ugoos.KEYS).sort())
  })
  it('get-state не device или ошибка -> offline', async () => {
    fake(() => 'offline\n')
    assert.equal((await ugoos.getStatus(true)).online, false)
    fake(() => new Error('no devices/emulators found'))
    assert.equal((await ugoos.getStatus(true)).online, false)
  })
  it('статус кэшируется, force перечитывает заново', async () => {
    let n = 0
    ugoos.deps.run = async (args) => {
      if (args[1] === SERIAL && args[2] === 'get-state') n++
      return 'device'
    }
    await ugoos.getStatus(true)
    await ugoos.getStatus() // из кэша, без нового вызова adb
    assert.equal(n, 1)
    await ugoos.getStatus(true)
    assert.equal(n, 2)
  })
  it('статус подключается сам (не чаще раза в 30 с): после перезапуска панели табло не ждёт первого нажатия', async () => {
    const calls = fake(() => 'device')
    await ugoos.getStatus(true)
    await ugoos.getStatus(true)
    assert.equal(calls.filter((c) => c.args[0] === 'connect').length, 1)
  })
  it('сон / бодрствование и приложение на экране — одним лёгким вызовом', async () => {
    const out = '  mWakefulness=Awake\n      topResumedActivity=ActivityRecord{e4270f6 u0 com.android.launcher3/.Launcher t513}\n'
    const calls = fake((args) => (args[2] === 'get-state' ? 'device' : args[0] === 'connect' ? 'connected' : out))
    const s = await ugoos.getStatus(true)
    assert.equal(s.awake, true)
    assert.deepEqual(s.app, { package: 'com.android.launcher3', title: 'Главный экран' })
    assert.equal(calls.filter((c) => c.args[2] === 'shell').length, 1)
    assert.deepEqual(ugoos.parseState('mWakefulness=Asleep\n'), { awake: false, app: null })
    assert.deepEqual(ugoos.parseState('mWakefulness=Dreaming\n topResumedActivity=ActivityRecord{1 u0 org.videolan.vlc/.Main t1}'), { awake: true, app: { package: 'org.videolan.vlc', title: 'VLC' } })
    assert.equal(ugoos.parseState('topResumedActivity=ActivityRecord{1 u0 com.example.someapp/.M t1}').awake, null)
    assert.equal(ugoos.appTitle('com.example.someapp'), 'Someapp')
  })
  it('бокс не в сети — без вызова dumpsys, сон и приложение неизвестны', async () => {
    const calls = fake((args) => (args[2] === 'get-state' ? 'offline' : 'connected'))
    const s = await ugoos.getStatus(true)
    assert.deepEqual([s.online, s.awake, s.app], [false, null, null])
    assert.ok(!calls.some((c) => c.args[2] === 'shell'))
  })
  it('adb — со своим HOME в каталоге данных панели', () => {
    assert.equal(ugoos.ADB_HOME, path.join(process.env.DATA_DIR!, 'adb'))
  })
})
