// Marantz NR1604: пульт по telnet (порт 23). Ресивер держит всего 2 соединения (третье — Connection refused), поэтому у панели
// максимум одно: общий короткоживущий сеанс (закрывается после timing.idleMs простоя). Все команды идут строго по одной,
// между разными соединениями пауза ≥ gapSessionMs. Записывать можно только команды из белого списка (FIXED, SI<вход>, WRITABLE, LEVELS);
// абсолютная громкость MV<число> в белый список не входит и доступна ровно через setVolume (см. конец файла).
import net from 'node:net'
import { config } from '../config.js'
import { http } from '../http.js'

export type InputDef = { code: string; name: string }

export type ReceiverState = {
  power: 'ON' | 'STANDBY' | null
  volume: number | null // шкала ресивера MV (абсолютная), dB = volume − 80
  volumeDb: number | null
  maxVolume: number
  mute: boolean | null
  input: { code: string | null; name: string | null } | null
  inputs: InputDef[]
  mode: string | null
  dynEq: string | null
  dynVol: string | null
  refLev: string | null
  tone: string | null
  multEq: string | null // только чтение
  mdax: string | null // M-DAX: OFF | LOW | MED | HI
  // Тонкая настройка (числа; null — ресивер не ответил). Dialog Level в веб-интерфейсе NR1604 — это уровень центрального
  // канала CVC (PSDIL этот ресивер не знает), Subwoofer Level — CVSW; код 50 = 0 дБ, «545» = +4,5 дБ
  dialog: number | null // дБ, −12…+12, шаг 0,5
  sub: number | null // дБ, −12…+12, шаг 0,5
  bass: number | null // дБ, −6…+6, шаг 1 (действует при включённом Tone)
  treble: number | null // дБ, −6…+6, шаг 1
  delay: number | null // Audio Delay, мс, 0…200
  lipSync: boolean | null // Auto Lip Sync (веб, HDMI Setup); при ON ресивер ограничивает задержку 100 мс
  at: number
}

export class ReceiverError extends Error {
  constructor(
    message: string,
    public code: 'busy' | 'offline' | 'timeout' | 'standby' | 'bad' | 'limit' | 'rate',
  ) {
    super(message)
  }
}

// ---------- белые списки ----------
// ключ → команда и допустимые значения (переключатели звука)
export const WRITABLE = {
  dynEq: { cmd: 'PSDYNEQ', values: ['ON', 'OFF'] },
  dynVol: { cmd: 'PSDYNVOL', values: ['HEV', 'MED', 'LIT', 'OFF'] },
  refLev: { cmd: 'PSREFLEV', values: ['0', '5', '10', '15'] },
  tone: { cmd: 'PSTONE CTRL', values: ['ON', 'OFF'] },
  mdax: { cmd: 'PSMDAX', values: ['OFF', 'LOW', 'MED', 'HI'] },
} as const
// Числовые параметры: значение — строка с числом (дБ или мс), допускается только в диапазоне и кратное шагу
export const LEVELS = {
  dialog: { cmd: 'CVC', min: -12, max: 12, step: 0.5, kind: 'db' },
  sub: { cmd: 'CVSW', min: -12, max: 12, step: 0.5, kind: 'db' },
  bass: { cmd: 'PSBAS', min: -6, max: 6, step: 1, kind: 'db' },
  treble: { cmd: 'PSTRE', min: -6, max: 6, step: 1, kind: 'db' },
  delay: { cmd: 'PSDELAY', min: 0, max: 200, step: 1, kind: 'ms' },
} as const
export type LevelKey = keyof typeof LEVELS
export type WritableKey = keyof typeof WRITABLE | LevelKey

/** дБ → код ресивера: 0 → «50», 4,5 → «545», −3,5 → «465» */
export const dbCode = (db: number) => {
  const c = 50 + db
  return Number.isInteger(c) ? String(c) : `${Math.floor(c)}5`
}
/** Код ресивера → дБ: «54» → 4, «545» → 4,5; что-то иное — null */
export const codeDb = (code: string | null): number | null => {
  if (!code || !/^\d{2,3}$/.test(code)) return null
  return (code.length === 3 ? Number(code) / 10 : Number(code)) - 50
}
const levelValue = (k: LevelKey, code: string | null): number | null => {
  if (LEVELS[k].kind === 'ms') return code && /^\d{3}$/.test(code) ? Number(code) : null
  return codeDb(code)
}

export type CmdClass = 'power' | 'volume' | 'mute' | 'nav' | 'mode' | 'quick' | 'input' | 'zone' | 'eco' | 'sleep' | 'tune'
// Ровно эти команды пульта (абсолютная громкость MV<число> не допускается)
export const FIXED: Record<string, CmdClass> = {
  PWON: 'power',
  PWSTANDBY: 'power',
  MVUP: 'volume',
  MVDOWN: 'volume',
  MUON: 'mute',
  MUOFF: 'mute',
  MNCUP: 'nav',
  MNCDN: 'nav',
  MNCLT: 'nav',
  MNCRT: 'nav',
  MNENT: 'nav',
  MNRTN: 'nav',
  'MNMEN ON': 'nav',
  'MNMEN OFF': 'nav',
  MNINF: 'nav',
  MNOPT: 'nav',
  MSQUICK1: 'quick',
  MSQUICK2: 'quick',
  MSQUICK3: 'quick',
  MSQUICK4: 'quick', // по документации Denon/Marantz семейство MSQUICK1..5; на ресивере в режиме ожидания не проверялось
  MSSMART1: 'quick', // вариант названия для Marantz; в пульте по умолчанию не используется, выбирается в «Настроить пульт»
  MSSMART2: 'quick',
  MSSMART3: 'quick',
  MSSMART4: 'quick',
  ZMON: 'zone',
  ZMOFF: 'zone',
  Z2ON: 'zone',
  Z2OFF: 'zone',
  ECOON: 'eco',
  ECOAUTO: 'eco',
  ECOOFF: 'eco',
  SLPOFF: 'sleep',
  SLP010: 'sleep',
  SLP020: 'sleep',
  SLP030: 'sleep',
  SLP060: 'sleep',
  SLP090: 'sleep',
  SLP120: 'sleep',
  // Тюнер: ресивер отвечает на TFAN?/TPAN? (проверено чтением), шаг частоты и предустановки; действуют, когда источник — тюнер
  TFANUP: 'tune',
  TFANDOWN: 'tune',
  TPANUP: 'tune',
  TPANDOWN: 'tune',
  MSMOVIE: 'mode',
  MSMUSIC: 'mode',
  MSGAME: 'mode',
  MSDIRECT: 'mode',
  'MSPURE DIRECT': 'mode',
  MSSTEREO: 'mode',
  'MSMCH STEREO': 'mode',
  MSAUTO: 'mode', // Auto: ресивер сам выбирает режим по входному сигналу; MS? затем отвечает реальным режимом (DOLBY DIGITAL, STEREO…)
  // Полный список режимов вкладки MARANTZ («все режимы» мелким шрифтом): Marantz AVR Control Protocol (FY13/FY14, NR16xx) и
  // мануал NR1604. Какие из них ресивер примет — зависит от входного сигнала (Dolby/DTS-декодеры — только для своего
  // потока, PLII/Neo:6 — для стерео/PCM); неподходящую команду ресивер не выполняет, и пульт честно пишет «не принял».
  MSVIRTUAL: 'mode',
  'MSDOLBY DIGITAL': 'mode',
  'MSDOLBY PL2 C': 'mode',
  'MSDOLBY PL2 M': 'mode',
  'MSDOLBY PL2 G': 'mode',
  'MSDOLBY PL2X C': 'mode',
  'MSDOLBY PL2X M': 'mode',
  'MSDOLBY PL2X G': 'mode',
  'MSDOLBY PL2Z H': 'mode',
  'MSDTS SURROUND': 'mode',
  'MSDTS NEO:6 C': 'mode',
  'MSDTS NEO:6 M': 'mode',
  'MSMULTI CH IN': 'mode',
  MSLEFT: 'mode', // предыдущий режим (как поворот ручки SURROUND MODE влево)
  MSRIGHT: 'mode', // следующий режим
}
// Коды входов (SI<код>); реально доступны только те, что есть в списке самого ресивера (loadInputs)
export const INPUT_CODES = ['SAT/CBL', 'DVD', 'BD', 'GAME', 'AUX1', 'AUX2', 'MPLAY', 'CD', 'TV', 'TUNER', 'IRADIO'] as const

// Переключатели «по состоянию»: сервер сам читает состояние и выбирает конкретную команду из FIXED (одна кнопка пульта — одно нажатие)
export const TOGGLES: Record<string, CmdClass> = {
  PWTOGGLE: 'power', // PWON ↔ PWSTANDBY
  MUTOGGLE: 'mute', // MUON ↔ MUOFF
  ZMTOGGLE: 'zone', // ZMON ↔ ZMOFF
  Z2TOGGLE: 'zone', // Z2ON ↔ Z2OFF
  MENUTOGGLE: 'nav', // MNMEN ON ↔ MNMEN OFF (состояние меню запоминает сервер)
  ECOCYCLE: 'eco', // ECOON → ECOAUTO → ECOOFF
  SLPCYCLE: 'sleep', // SLP010 → 030 → 060 → 090 → 120 → OFF
}

export function classify(command: string): CmdClass {
  if (Object.hasOwn(FIXED, command)) return FIXED[command]
  if (Object.hasOwn(TOGGLES, command)) return TOGGLES[command]
  const m = /^SI(.+)$/.exec(command)
  if (m && (INPUT_CODES as readonly string[]).includes(m[1])) return 'input'
  throw new ReceiverError('Эта команда недопустима', 'bad')
}

const QUERY = { dynEq: 'PSDYNEQ ?', dynVol: 'PSDYNVOL ?', refLev: 'PSREFLEV ?', tone: 'PSTONE CTRL ?', multEq: 'PSMULTEQ: ?', mdax: 'PSMDAX ?' } as const
const PREFIX: Record<keyof typeof QUERY, string> = { dynEq: 'PSDYNEQ ', dynVol: 'PSDYNVOL ', refLev: 'PSREFLEV ', tone: 'PSTONE CTRL ', multEq: 'PSMULTEQ:', mdax: 'PSMDAX ' }
// Чтение числовых: уровни каналов приходят все разом на «CV?» (на «CVC ?» ресивер отвечает тем же списком, «CVSW ?» молчит)
const LEVEL_QUERY: Record<LevelKey, string> = { dialog: 'CV?', sub: 'CV?', bass: 'PSBAS ?', treble: 'PSTRE ?', delay: 'PSDELAY ?' }
const levelPrefix = (k: LevelKey) => `${LEVELS[k].cmd} `
const starts = (p: string) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)

export const timing = {
  connectMs: 3000,
  replyMs: 700, // ждём ответ на запрос
  settleMs: 250, // после записи: ждём любую ответную строку
  powerMs: 2000,
  quietMs: 40,
  gapWriteMs: 60, // минимум между командами внутри сеанса
  gapSessionMs: 300, // между разными соединениями
  idleMs: 8000, // простой, после которого соединение закрывается
  cacheMs: 5000,
  inputsCacheMs: 60_000,
  rateWindowMs: 1000,
  rateMax: 4, // громкость + навигация, команд в секунду
}

type Sock = Pick<net.Socket, 'write' | 'destroy' | 'on' | 'once' | 'removeListener'>
export type Connector = () => Promise<Sock>

const defaultConnector: Connector = () =>
  new Promise((resolve, reject) => {
    const s = net.createConnection({ host: config.marantz.host, port: 23 })
    const timer = setTimeout(() => {
      s.destroy()
      reject(new ReceiverError('Ресивер не ответил на подключение (таймаут 3 с)', 'timeout'))
    }, timing.connectMs)
    s.once('connect', () => {
      clearTimeout(timer)
      resolve(s)
    })
    s.once('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      reject(mapError(e))
    })
  })
let connector: Connector = defaultConnector
export const setConnector = (c: Connector | null) => void (connector = c ?? defaultConnector)

function mapError(e: NodeJS.ErrnoException): ReceiverError {
  if (e instanceof ReceiverError) return e
  if (e.code === 'ECONNREFUSED') return new ReceiverError('Ресивер занят: уже открыты 2 telnet-подключения (приложение или другая программа). Попробуйте позже', 'busy')
  if (e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH' || e.code === 'ETIMEDOUT') return new ReceiverError('Ресивер недоступен в сети', 'offline')
  return new ReceiverError(`Ошибка связи с ресивером: ${e.code ?? e.message}`, 'offline')
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Строки ответа без служебных «@ADE:2», «@VOL:-400» и пустых
export const parseLines = (raw: string) =>
  raw
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('@'))

class Session {
  private buf = ''
  private err: Error | null = null
  private wake: (() => void) | null = null
  private lastWrite = 0
  dead = false
  constructor(private s: Sock) {
    s.on('data', (d: Buffer) => {
      this.buf += d.toString('latin1')
      this.wake?.()
    })
    s.on('error', (e: Error) => {
      this.err = e
      this.dead = true
      this.wake?.()
    })
    s.on('close', () => {
      this.dead = true
      this.wake?.()
    })
  }
  private lines = () => parseLines(this.buf)
  private async waitFor(ms: number, done: () => boolean) {
    const end = Date.now() + ms
    while (!done()) {
      if (this.err) throw mapError(this.err as NodeJS.ErrnoException)
      if (this.dead) throw new ReceiverError('Ресивер закрыл соединение', 'offline')
      const left = end - Date.now()
      if (left <= 0) return
      await new Promise<void>((res) => {
        const t = setTimeout(res, left)
        this.wake = () => {
          clearTimeout(t)
          res()
        }
      })
      this.wake = null
    }
  }
  /** Отправить команду (с паузой gapWriteMs после предыдущей); буфер ответа очищается */
  async write(cmd: string) {
    const gap = this.lastWrite + timing.gapWriteMs - Date.now()
    if (gap > 0) await sleep(gap)
    if (this.dead) throw new ReceiverError('Ресивер закрыл соединение', 'offline')
    this.buf = ''
    this.lastWrite = Date.now()
    this.s.write(`${cmd}\r`)
  }
  /** Запрос: ответная строка, подходящая под re, или null, если ресивер молчит */
  async query(cmd: string, re: RegExp, ms = timing.replyMs): Promise<string | null> {
    await this.write(cmd)
    await this.waitFor(ms, () => this.lines().some((l) => re.test(l)))
    return this.lines().find((l) => re.test(l)) ?? null
  }
  /** Запрос, на который ресивер отвечает несколькими строками: ждать строку re, вернуть все */
  async queryAll(cmd: string, re: RegExp, ms = timing.replyMs): Promise<string[]> {
    await this.write(cmd)
    await this.waitFor(ms, () => this.lines().some((l) => re.test(l)))
    return this.lines()
  }
  /** После записи: ждать появления строки re (или любой, если re не задан) не дольше ms; вернуть все строки */
  async settle(ms: number, re?: RegExp): Promise<string[]> {
    await this.waitFor(ms, () => (re ? this.lines().some((l) => re.test(l)) : this.lines().length > 0))
    if (!re) await sleep(timing.quietMs)
    return this.lines()
  }
  destroy() {
    this.dead = true
    this.s.destroy()
  }
}

// ---------- общий сеанс и очередь ----------
let tail: Promise<unknown> = Promise.resolve()
let conn: Session | null = null
let lastClose = 0
let idleTimer: NodeJS.Timeout | null = null

export function closeSession() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  if (conn) {
    conn.destroy()
    conn = null
    lastClose = Date.now()
  }
}

async function withSession<T>(fn: (s: Session) => Promise<T>): Promise<T> {
  const run = async () => {
    if (idleTimer) clearTimeout(idleTimer)
    if (conn?.dead) closeSession()
    try {
      if (!conn) {
        const gap = lastClose + timing.gapSessionMs - Date.now()
        if (gap > 0) await sleep(gap)
        conn = new Session(await connector())
      }
      return await fn(conn)
    } catch (e) {
      const err = mapError(e as NodeJS.ErrnoException)
      // «занят/нет связи/закрыто» — соединение негодное; ошибки уровня команды (потолок, выключен) его не рвут
      if (!['standby', 'limit', 'bad', 'rate'].includes(err.code)) closeSession()
      throw err
    } finally {
      if (conn) {
        idleTimer = setTimeout(closeSession, timing.idleMs)
        idleTimer.unref()
      }
    }
  }
  const p = tail.then(run, run)
  tail = p.catch(() => undefined)
  return p
}

// ---------- разбор ответов ----------
const pick = (line: string | null, prefix: string) => (line && line.startsWith(prefix) ? line.slice(prefix.length).trim() : null)
const RE = { pw: /^PW(ON|STANDBY)$/, mv: /^MV\d{2,3}$/, mu: /^MU(ON|OFF)$/, si: /^SI\S/, ms: /^MS\S/, zm: /^ZM(ON|OFF)$/, z2: /^Z2(ON|OFF)$/, slp: /^SLP(OFF|\d{3})$/, eco: /^ECO(ON|AUTO|OFF)$/ }

export const parsePower = (lines: string[]): 'ON' | 'STANDBY' | null => {
  const l = lines.find((x) => RE.pw.test(x))
  return l ? (l.slice(2) as 'ON' | 'STANDBY') : null
}
/** «MV40» → 40, «MV455» → 45.5 */
export const parseVolume = (line: string | null): number | null => {
  if (!line || !RE.mv.test(line)) return null
  const d = line.slice(2)
  return d.length === 3 ? Number(d) / 10 : Number(d)
}
export const maxVolume = () => (Number.isFinite(config.marantz.maxVolume) ? config.marantz.maxVolume : 60)

// ---------- список входов и имя текущего (веб-интерфейс ресивера, GET) ----------
let inputsCache: { at: number; list: InputDef[] } | null = null
export function parseInputs(rename: string, hide: string): InputDef[] {
  const names = new Map<string, string>()
  for (const m of rename.matchAll(/name='textFuncRename(\w+)'\s+value="([^"]*)"/gi)) names.set(m[1] === 'SATCBL' ? 'SAT/CBL' : m[1], m[2].trim())
  const hidden = new Set<string>()
  for (const m of hide.matchAll(/<INPUT type='radio' name='([^']+)' value='DEL'[^>]*checked/gi)) hidden.add(m[1])
  const present = new Set([...hide.matchAll(/<INPUT type='radio' name='([^']+)'/gi)].map((m) => m[1]))
  const list: InputDef[] = []
  for (const code of INPUT_CODES) {
    if (hidden.has(code)) continue
    // у TUNER и сетевых источников нет переименования; Internet Radio берём, только если страница скрытия источников его знает
    const name = names.get(code) ?? (code === 'TUNER' ? 'TUNER' : code === 'IRADIO' && present.has('IRADIO') ? 'Internet Radio' : null)
    if (name) list.push({ code, name })
  }
  return list
}
export async function loadInputs(force = false): Promise<InputDef[]> {
  if (!force && inputsCache && Date.now() - inputsCache.at < timing.inputsCacheMs) return inputsCache.list
  const base = `http://${config.marantz.host}:${config.marantz.webPort}/SETUP/INPUTS`
  const [rename, hide] = await Promise.all([
    http(`${base}/SOURCERENAME/d_Rename.asp`, { timeoutMs: 3000 }).then((r) => r.text()),
    http(`${base}/HIDESOURCES/d_Delete.asp`, { timeoutMs: 3000 }).then((r) => r.text()),
  ])
  const list = parseInputs(rename, hide)
  if (list.length === 0) throw new ReceiverError('Не удалось получить список входов ресивера', 'offline')
  inputsCache = { at: Date.now(), list }
  return list
}
export const resetInputsCache = () => void (inputsCache = null)
/** Список входов из кэша, без обращения к ресиверу (null — кэш ещё пуст). Нужен универсальному пульту: его набор по умолчанию берёт живые входы */
export const cachedInputs = (): InputDef[] | null => inputsCache?.list ?? null

// Auto Lip Sync: по telnet не проверено (второй слот ресивера был занят), читается со страницы HDMI Setup веб-интерфейса
let lipCache: { at: number; on: boolean | null } | null = null
export const parseLipSync = (html: string): boolean | null => {
  const m = /name='radioAutoLipSync' value='(ON|OFF)'[^>]*checked/i.exec(html)
  return m ? m[1].toUpperCase() === 'ON' : null
}
async function loadLipSync(): Promise<boolean | null> {
  if (lipCache && Date.now() - lipCache.at < timing.inputsCacheMs) return lipCache.on
  try {
    const html = await (await http(`http://${config.marantz.host}:${config.marantz.webPort}/SETUP/VIDEO/HDMISETUP/d_video.asp`, { timeoutMs: 3000 })).text()
    lipCache = { at: Date.now(), on: parseLipSync(html) }
  } catch {
    return lipCache?.on ?? null
  }
  return lipCache.on
}
export const resetLipSyncCache = () => void (lipCache = null)

// Имя текущего входа — как его показывает сам ресивер (InputFuncSelect в XML); не из таблицы кодов: код telnet и имя не всегда совпадают
async function currentInputName(): Promise<string | null> {
  try {
    const xml = await (await http(`http://${config.marantz.host}:${config.marantz.webPort}/goform/formMainZone_MainZoneXml.xml`, { timeoutMs: 1500 })).text()
    return xml.match(/<InputFuncSelect><value>([^<]*)<\/value>/)?.[1]?.replace(/&amp;/g, '&').trim() || null
  } catch {
    return null
  }
}

// ---------- чтение состояния ----------
async function readState(s: Session): Promise<ReceiverState> {
  const st: ReceiverState = { power: null, volume: null, volumeDb: null, maxVolume: maxVolume(), mute: null, input: null, inputs: [], mode: null, dynEq: null, dynVol: null, refLev: null, tone: null, multEq: null, mdax: null, dialog: null, sub: null, bass: null, treble: null, delay: null, lipSync: null, at: Date.now() }
  st.power = parsePower([(await s.query('PW?', RE.pw)) ?? ''])
  if (st.power !== 'ON') return st // в режиме ожидания остальное не отвечает
  st.volume = parseVolume(await s.query('MV?', RE.mv))
  noteVolume(st.volume)
  if (st.volume === null) return st // ресивер ещё не готов (включается) — не ждём таймауты остальных запросов
  st.volumeDb = st.volume - 80
  const mu = await s.query('MU?', RE.mu)
  st.mute = mu ? mu === 'MUON' : null
  const si = await s.query('SI?', RE.si)
  st.input = { code: si ? si.slice(2) : null, name: null }
  const ms = await s.query('MS?', RE.ms)
  st.mode = ms ? ms.slice(2) : null
  for (const k of Object.keys(QUERY) as (keyof typeof QUERY)[]) st[k] = pick(await s.query(QUERY[k], starts(PREFIX[k])), PREFIX[k])
  const cv = await s.queryAll('CV?', /^CVSW /)
  for (const k of ['dialog', 'sub'] as const) st[k] = levelValue(k, pick(cv.find((l) => l.startsWith(levelPrefix(k))) ?? null, levelPrefix(k)))
  for (const k of ['bass', 'treble', 'delay'] as const) st[k] = levelValue(k, pick(await s.query(LEVEL_QUERY[k], starts(levelPrefix(k))), levelPrefix(k)))
  return st
}

async function withNames(st: ReceiverState): Promise<ReceiverState> {
  const [inputs, name, lip] = await Promise.all([loadInputs().catch(() => [] as InputDef[]), st.power === 'ON' ? currentInputName() : null, st.power === 'ON' ? loadLipSync() : null])
  st.inputs = inputs
  st.lipSync = lip
  if (st.input) st.input.name = name ?? inputs.find((i) => i.code === st.input?.code)?.name ?? null
  return st
}

let cache: ReceiverState | null = null

/** Текущее состояние; кэш 5 с, чтобы опрос из нескольких вкладок не занимал telnet */
export async function getState(force = false): Promise<ReceiverState> {
  if (!force && cache && Date.now() - cache.at < timing.cacheMs) return cache
  const st = await withNames(await withSession(readState))
  cache = st
  return st
}

// ---------- запись: звук (ключ+значение) ----------
export type SetResult = { key: WritableKey; command: string; raw: string[]; before: string | null; after: string | null; state: ReceiverState }

export function validate(key: string, value: string): { key: WritableKey; command: string } {
  if (Object.hasOwn(LEVELS, key)) {
    const l = LEVELS[key as LevelKey]
    const n = /^-?\d{1,3}(\.\d)?$/.test(value) ? Number(value) : NaN
    if (!Number.isFinite(n) || n < l.min || n > l.max || !Number.isInteger(n / l.step)) throw new ReceiverError('Недопустимое значение', 'bad')
    const code = l.kind === 'ms' ? String(n).padStart(3, '0') : dbCode(n)
    return { key: key as LevelKey, command: `${l.cmd} ${code}` }
  }
  if (!Object.hasOwn(WRITABLE, key)) throw new ReceiverError('Этот параметр менять нельзя', 'bad')
  const w = WRITABLE[key as keyof typeof WRITABLE]
  if (!(w.values as readonly string[]).includes(value)) throw new ReceiverError('Недопустимое значение', 'bad')
  return { key: key as WritableKey, command: `${w.cmd} ${value}` }
}

/** Запись из белого списка: PW? → значение «до» → команда → значение «после» (реальное, с ресивера) */
export async function setValue(key: string, value: string): Promise<SetResult> {
  const { key: k, command } = validate(key, value)
  cache = null
  const res = await withSession(async (s) => {
    const power = parsePower([(await s.query('PW?', RE.pw)) ?? ''])
    if (power !== 'ON') throw new ReceiverError('Ресивер выключен — настройки недоступны', 'standby')
    const [query, prefix] = Object.hasOwn(LEVELS, k) ? [LEVEL_QUERY[k as LevelKey], levelPrefix(k as LevelKey)] : [QUERY[k as keyof typeof WRITABLE], PREFIX[k as keyof typeof WRITABLE]]
    const re = starts(prefix)
    const before = pick(await s.query(query, re), prefix)
    await s.write(command)
    const raw = await s.settle(timing.settleMs)
    const after = pick(await s.query(query, re), prefix)
    return { raw, before, after }
  })
  cache = null
  return { key: k, command, ...res, state: await getState(true) }
}

// ---------- запись: пульт ----------
const stats = { ok: 0, notAccepted: 0, rate: 0, busy: 0, other: 0 }
export const getStats = () => ({ ...stats })
const recent: number[] = [] // метки времени команд громкости/навигации
export const resetRate = () => void (recent.length = 0)
export const resetMemory = () => {
  ecoLast = null
  menuOpen = false
}

function rateCheck() {
  const now = Date.now()
  while (recent.length && now - recent[0] >= timing.rateWindowMs) recent.shift()
  if (recent.length >= timing.rateMax) {
    stats.rate++
    throw new ReceiverError('Слишком часто: не больше 4 команд в секунду', 'rate')
  }
  recent.push(now)
}

export type CmdResult = {
  command: string
  cls: CmdClass
  accepted: boolean
  message: string | null
  before: string | null
  after: string | null
  volume: number | null // для громкости: значение, которое сообщил ресивер (или оценка +/−0,5)
  state: ReceiverState | null // после команд с подтверждением
}

const notAccepted = (command: string) => `Ресивер не принял команду ${command}`

const SLEEP_STEPS = ['SLPOFF', 'SLP010', 'SLP030', 'SLP060', 'SLP090', 'SLP120']
const ECO_STEPS = ['ECOON', 'ECOAUTO', 'ECOOFF']
let ecoLast: string | null = null // ECO? не отвечает надёжно — помним последнее принятое
let menuOpen = false // меню ресивер не сообщает — помним последнее отправленное

/** «Переключатель по состоянию» → конкретная команда из FIXED (читает состояние ресивера, ничего не пишет) */
async function resolveToggle(name: string, s: Session): Promise<string> {
  const need = async (q: string, re: RegExp, what: string) => {
    const v = await s.query(q, re)
    if (v) return v
    const pw = parsePower([(await s.query('PW?', RE.pw)) ?? ''])
    throw pw === 'STANDBY' ? new ReceiverError('Ресивер выключен — команды недоступны', 'standby') : new ReceiverError(`Ресивер не сообщил ${what}`, 'timeout')
  }
  switch (name) {
    case 'PWTOGGLE':
      return (await need('PW?', RE.pw, 'питание')) === 'PWON' ? 'PWSTANDBY' : 'PWON'
    case 'MUTOGGLE':
      return (await need('MU?', RE.mu, 'состояние звука')) === 'MUON' ? 'MUOFF' : 'MUON'
    case 'ZMTOGGLE':
      return (await need('ZM?', RE.zm, 'состояние главной зоны')) === 'ZMON' ? 'ZMOFF' : 'ZMON'
    case 'Z2TOGGLE':
      return (await need('Z2?', RE.z2, 'состояние зоны 2')) === 'Z2ON' ? 'Z2OFF' : 'Z2ON'
    case 'MENUTOGGLE':
      return menuOpen ? 'MNMEN OFF' : 'MNMEN ON'
    case 'ECOCYCLE': {
      const cur = (await s.query('ECO?', RE.eco)) ?? ecoLast
      return ECO_STEPS[(ECO_STEPS.indexOf(cur ?? '') + 1) % ECO_STEPS.length]
    }
    default: {
      // SLPCYCLE: нет данных — начинаем с первого шага таймера
      const cur = await need('SLP?', RE.slp, 'таймер сна')
      return SLEEP_STEPS[(SLEEP_STEPS.indexOf(cur) + 1) % SLEEP_STEPS.length]
    }
  }
}

export async function sendCommand(command: string): Promise<CmdResult> {
  const cls = classify(command)
  if (Object.hasOwn(TOGGLES, command)) {
    const concrete = await withSession((s) => resolveToggle(command, s))
    const r = await sendCommand(concrete)
    if (command === 'MENUTOGGLE' && r.accepted) menuOpen = concrete === 'MNMEN ON'
    return r
  }
  let target: InputDef | undefined
  if (cls === 'input') {
    const code = command.slice(2)
    target = (await loadInputs()).find((i) => i.code === code)
    if (!target) throw new ReceiverError('Этого входа нет в списке ресивера', 'bad')
  }
  if (cls === 'volume' || cls === 'nav' || cls === 'tune') rateCheck()
  const r: CmdResult = { command, cls, accepted: true, message: null, before: null, after: null, volume: null, state: null }
  try {
    await withSession(async (s) => {
      if (cls === 'nav' || cls === 'tune') {
        await s.write(command)
        return
      }
      if (cls === 'volume') {
        // потолок: свежее MV? перед каждым MVUP, кэш не используется
        if (command === 'MVUP') {
          const cur = parseVolume(await s.query('MV?', RE.mv))
          if (cur === null) {
            const pw = parsePower([(await s.query('PW?', RE.pw)) ?? ''])
            throw new ReceiverError(pw === 'STANDBY' ? 'Ресивер выключен' : 'Ресивер не ответил на запрос громкости', pw === 'STANDBY' ? 'standby' : 'timeout')
          }
          if (cur >= maxVolume()) throw new ReceiverError(`Достигнут потолок громкости (${maxVolume() - 80} dB)`, 'limit')
          r.before = String(cur)
          await s.write(command)
          const lines = await s.settle(200, RE.mv)
          r.volume = parseVolume(lines.find((l) => RE.mv.test(l)) ?? null) ?? cur + 0.5
          noteVolume(r.volume)
        } else {
          await s.write(command)
          const lines = await s.settle(200, RE.mv)
          r.volume = parseVolume(lines.find((l) => RE.mv.test(l)) ?? null)
          noteVolume(r.volume)
        }
        return
      }
      // команды с подтверждением: «до», запись, ожидание, «после»
      const pw = parsePower([(await s.query('PW?', RE.pw)) ?? ''])
      r.before = pw
      if (cls === 'power') {
        const want = command === 'PWON' ? 'ON' : 'STANDBY'
        await s.write(command)
        await s.settle(timing.powerMs, new RegExp(`^PW${want}$`))
        r.after = parsePower([(await s.query('PW?', RE.pw)) ?? ''])
        r.accepted = r.after === want
      } else {
        if (cls !== 'zone' && pw !== 'ON') throw new ReceiverError('Ресивер выключен — команды недоступны', 'standby')
        if (cls === 'zone') {
          const re = command.startsWith('Z2') ? RE.z2 : RE.zm
          const q = command.startsWith('Z2') ? 'Z2?' : 'ZM?'
          r.before = (await s.query(q, re)) ?? null
          await s.write(command)
          await s.settle(timing.settleMs)
          r.after = (await s.query(q, re)) ?? null
          r.accepted = r.after === command
        } else if (cls === 'mute') {
          r.before = (await s.query('MU?', RE.mu)) ?? null
          await s.write(command)
          await s.settle(timing.settleMs)
          r.after = (await s.query('MU?', RE.mu)) ?? null
          r.accepted = r.after === command
        } else if (cls === 'mode') {
          r.before = (await s.query('MS?', RE.ms)) ?? null
          await s.write(command)
          await s.settle(timing.settleMs)
          r.after = (await s.query('MS?', RE.ms)) ?? null
          // «Movie» может превратиться в конкретный декодер, поэтому достаточно, что режим изменился
          r.accepted = r.after !== null && (r.after === command || r.after !== r.before)
        } else if (cls === 'input') {
          r.before = (await s.query('SI?', RE.si)) ?? null
          await s.write(command)
          await s.settle(timing.settleMs)
          r.after = (await s.query('SI?', RE.si)) ?? null
          r.accepted = r.after === command
        } else if (cls === 'eco') {
          // ECO? в режиме ожидания молчит, а в рабочем ответ не проверялся: принимаем, если ресивер что-то ответил
          await s.write(command)
          r.accepted = (await s.settle(600)).length > 0
          if (r.accepted) ecoLast = command
        } else if (cls === 'sleep') {
          r.before = (await s.query('SLP?', RE.slp)) ?? null
          await s.write(command)
          await s.settle(timing.settleMs)
          r.after = (await s.query('SLP?', RE.slp)) ?? null
          r.accepted = r.after === command
        } else {
          // Quick Select: прочитать результат нечем — считаем принятой, если ресивер что-то ответил
          await s.write(command)
          r.accepted = (await s.settle(600)).length > 0
        }
      }
      if ((cls !== 'quick' && cls !== 'eco') || r.accepted) r.state = await readState(s)
    })
  } catch (e) {
    if ((e as ReceiverError).code === 'busy') stats.busy++
    else if (!['rate'].includes((e as ReceiverError).code)) stats.other++
    throw e
  }
  cache = null
  if (r.state) {
    r.state = await withNames(r.state)
    cache = r.state
    // имя входа от самого ресивера надёжнее кода: «ANDROID» может приходить как SIBD
    if (cls === 'input' && !r.accepted && target && r.state.input?.name === target.name) r.accepted = true
  }
  if (!r.accepted) {
    r.message = notAccepted(command)
    stats.notAccepted++
  } else stats.ok++
  return r
}

// ---------- «★» быстрого выбора: что изменилось ----------
// После MSQUICK<n> ресивер ещё секунду-две переключает режим и уровни; через quickSnapMs сервер сам перечитывает
// состояние и запоминает, что увидел, — вкладка показывает это мелко под звёздочкой (последнее увиденное для каждой).
export const QUICK_SNAP_KEY = 'receiver.quickSnap'
export const quickTiming = { snapMs: 1500 }
export type QuickSnap = { mode: string | null; dialog: number | null; sub: number | null; tone: string | null; bass: number | null; treble: number | null; dynEq: string | null; at: number }
export const quickSlot = (command: string): number | null => {
  const m = /^MS(?:QUICK|SMART)([1-5])$/.exec(command)
  return m ? Number(m[1]) : null
}
export const snapOf = (st: ReceiverState): QuickSnap => ({
  mode: st.mode,
  dialog: st.dialog,
  sub: st.sub,
  tone: st.tone,
  bass: st.tone === 'ON' ? st.bass : null,
  treble: st.tone === 'ON' ? st.treble : null,
  dynEq: st.dynEq,
  at: Date.now(),
})
/** Перечитать состояние после «★n» и запомнить (ошибки молча: снимок — подсказка, не команда) */
export function scheduleQuickSnap(n: number, save: (n: number, snap: QuickSnap) => void): void {
  const t = setTimeout(() => {
    getState(true)
      .then((st) => {
        if (st.power === 'ON') save(n, snapOf(st))
      })
      .catch(() => undefined)
  }, quickTiming.snapMs)
  t.unref?.()
}

// ---------- абсолютная громкость (регулятор-протяжка) ----------
// Отдельный путь: MV<число> в общий белый список не входит (там только MVUP/MVDOWN) и доступен ровно через setVolume,
// где все проверки делает сервер: потолок config.marantz.maxVolume, ограничение роста, лимит частоты и коалесинг
// (копится не очередь, а одна последняя цель — пальцу на экране отвечает самое свежее значение).
export const volumeTiming = {
  stepGapMs: 80, // между шагами догона цели (рост больше VOLUME_RISE_LIMIT сервер проходит сам)
  knownMs: 2000, // пока последнее значение свежее, MV? перед шагом не спрашиваем (протяжка идёт без лишних запросов)
  rateWindowMs: 1000,
  rateMax: 12, // команд абсолютной громкости в секунду
}
/** Шкала ресивера: MV00…MV98 (0 dB = MV80). Потолок панели — maxVolume(), он всегда ниже */
export const VOLUME_SCALE_MAX = 98
/** За одну команду громкость растёт не больше чем на столько шкалы (вниз — без ограничения) */
export const VOLUME_RISE_LIMIT = 3
const VOLUME_MAX_STEPS = 24 // страховка от бесконечного догона, если ресивер отвечает одним и тем же значением

const halfStep = (v: number) => Math.round(v * 2) / 2
/** Значение шкалы → команда: 45 → «MV45», 45,5 → «MV455», 0 → «MV00» (половинные шаги ресивер отдаёт как MV455) */
export function volumeCommand(v: number): string {
  const half = halfStep(v)
  return half % 1 ? `MV${String(Math.round(half * 10)).padStart(3, '0')}` : `MV${String(half).padStart(2, '0')}`
}
/** Обрезка до [0; потолок] с округлением до половины шага */
export const clampVolume = (v: number) => Math.min(Math.max(halfStep(v), 0), halfStep(maxVolume()))
/** Значение из запроса: число шкалы в пределах MV00…MV98, иначе 400 (обрезку по потолку делает clampVolume, это не ошибка) */
export function validateVolume(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new ReceiverError('Нужно число — значение шкалы громкости', 'bad')
  if (raw < 0 || raw > VOLUME_SCALE_MAX) throw new ReceiverError(`Значение вне шкалы ресивера (0…${VOLUME_SCALE_MAX})`, 'bad')
  return halfStep(raw)
}

let known: { v: number; at: number } | null = null // последнее значение громкости от ресивера
const noteVolume = (v: number | null) => void (known = v === null ? null : { v, at: Date.now() })
const freshVolume = () => (known && Date.now() - known.at < volumeTiming.knownMs ? known.v : null)
/** Последнее известное значение громкости (для тестов и диагностики) */
export const lastKnownVolume = () => known?.v ?? null

const volRecent: number[] = []
export const resetVolume = () => {
  known = null
  volRecent.length = 0
  desired = null
}
function volumeRateCheck() {
  const now = Date.now()
  while (volRecent.length && now - volRecent[0] >= volumeTiming.rateWindowMs) volRecent.shift()
  if (volRecent.length >= volumeTiming.rateMax) {
    stats.rate++
    throw new ReceiverError(`Слишком часто: не больше ${volumeTiming.rateMax} изменений громкости в секунду`, 'rate')
  }
  volRecent.push(now)
}

export type VolumeResult = {
  from: number // откуда начали (последнее известное значение)
  volume: number // фактическое итоговое значение после обрезки
  target: number // цель после обрезки по потолку
  clamped: boolean // цель упиралась в потолок
  maxVolume: number
}

/** Догон цели: за одну команду не больше +VOLUME_RISE_LIMIT, дальше шагами не чаще stepGapMs; вниз — сразу */
async function driveTo(goal: number): Promise<{ from: number; volume: number }> {
  return withSession(async (s) => {
    let last = freshVolume()
    if (last === null) {
      last = parseVolume(await s.query('MV?', RE.mv))
      if (last === null) {
        const pw = parsePower([(await s.query('PW?', RE.pw)) ?? ''])
        throw pw === 'STANDBY'
          ? new ReceiverError('Ресивер выключен — громкость недоступна', 'standby')
          : new ReceiverError('Ресивер не сообщил текущую громкость — регулятор недоступен', 'standby')
      }
      noteVolume(last)
    }
    const from = last
    for (let i = 0; i < VOLUME_MAX_STEPS; i++) {
      const step = clampVolume(Math.min(goal, last + VOLUME_RISE_LIMIT))
      if (step === last) break
      if (i > 0) await sleep(volumeTiming.stepGapMs)
      await s.write(volumeCommand(step))
      const echo = parseVolume((await s.settle(timing.replyMs, RE.mv)).find((l) => RE.mv.test(l)) ?? null)
      if (echo === null) {
        // ресивер не подтвердил значение: считаем отправленное, но помечаем громкость неизвестной — следующий шаг спросит MV?
        last = step
        noteVolume(null)
        break
      }
      const moved = echo !== last
      last = echo
      noteVolume(last)
      if (!moved || last >= goal || desired !== null) break // ресивер не двинулся, цель достигнута или пришло более свежее значение
    }
    return { from, volume: last }
  })
}

// Коалесинг: вместо очереди — одна последняя цель; все ждущие запросы получают результат шага, который её применил
let desired: number | null = null
let waiting: { ok: (r: { from: number; volume: number }) => void; fail: (e: unknown) => void }[] = []
let driving = false

async function pump() {
  if (driving) return
  driving = true
  try {
    while (desired !== null) {
      const goal = desired
      desired = null
      const takers = waiting
      waiting = []
      try {
        const r = await driveTo(goal)
        for (const t of takers) t.ok(r)
      } catch (e) {
        for (const t of takers) t.fail(e)
      }
    }
  } finally {
    driving = false
  }
}

/** Абсолютная громкость: значение шкалы MV. Потолок и ограничение роста — на сервере, ответ — фактическое итоговое значение */
export async function setVolume(raw: unknown): Promise<VolumeResult> {
  const value = validateVolume(raw)
  volumeRateCheck()
  const target = clampVolume(value)
  desired = target
  const r = await new Promise<{ from: number; volume: number }>((ok, fail) => {
    waiting.push({ ok, fail })
    void pump()
  })
  if (cache) cache = { ...cache, volume: r.volume, volumeDb: r.volume - 80 }
  stats.ok++
  return { ...r, target, clamped: target < halfStep(value), maxVolume: maxVolume() }
}
