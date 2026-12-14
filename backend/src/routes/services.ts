import type { FastifyInstance, FastifyRequest } from 'fastify'
import { audit } from '../audit.js'
import { requireAuth } from '../auth.js'
import * as adguard from '../services/adguard.js'
import * as docker from '../services/docker.js'
import * as media from '../services/media.js'
import * as qbt from '../services/qbittorrent.js'
import * as receiver from '../services/receiver.js'
import * as remote from '../services/receiverRemote.js'
import { panelStoppedInfo, startPanelStopped, stopAllTorrents } from '../services/torrentControl.js'
import { noteVolumeSeries } from '../services/volumeLog.js'
import { SCENE_COLORS, type SceneColor } from '../services/smarthomeScenes.js'
import { getSetting, setSetting } from '../settings.js'

// Скины регулятора громкости: «Крутилка», «Пульт», «Капсула», «DJ-фейдер», «Лесенка» (выбор общий для всех устройств)
export const VOLUME_SKINS = ['knob', 'mixer', 'capsule', 'dj', 'ladder'] as const
export const VOLUME_SKIN_KEY = 'receiver.volumeSkin'
// Прежние виды (fader, bar, led, dial) заменены новыми: сохранённое значение отдаём как вид по умолчанию,
// чтобы фронт не получил неизвестный скин; PUT со старым именем — 400 (список выше).
// Вид по умолчанию — «Капсула» (capsule), не первый элемент списка
const DEFAULT_SKIN = 'capsule'
const readSkin = () => {
  const saved = getSetting<string>(VOLUME_SKIN_KEY, DEFAULT_SKIN)
  return (VOLUME_SKINS as readonly string[]).includes(saved) ? saved : DEFAULT_SKIN
}

// Скины блока «Тонкая настройка» MARANTZ: «1» — крутилки, «2» — «Микшер» (фейдеры), «3» — «Рэк / DJ» (LED-шкалы).
// Общий для устройств; пока не выбирали — null (вид по умолчанию решает интерфейс, lib/fine-skin.ts)
export const FINE_SKINS = ['1', '2', '3'] as const
export const FINE_SKIN_KEY = 'receiver.fineSkin'
const readFineSkin = () => {
  const saved = getSetting<string | null>(FINE_SKIN_KEY, null)
  return saved !== null && (FINE_SKINS as readonly string[]).includes(saved) ? saved : null
}

// Свободная раскладка карточки «Громкость» (эксперимент — только вид «Капсула», см. volume-canvas.tsx на
// фронте): позиции семи блоков в процентах от размера карточки — не в пикселях, чтобы не ломалось при
// ресайзе окна/на телефоне. title/number/capsule — надпись «Marantz», крупная цифра и сама пилюля (заливка).
// mute/duck/online — кнопки Mute/«Заглушить» и статус ONLINE/OFFLINE: раньше были жёстко прибиты к капсуле
// (cornerButtons в volume-knob.tsx), теперь отдельные блоки, VolumeKnob рисует их сам только когда снаружи
// (volume-canvas.tsx) их не прячут (showMute/showDuck/showOnline=false для блока 'capsule' там). power —
// индикатор реального питания ресивера (PW?/PWON/PWSTANDBY, receiver.ts), не статус связи с панелью (online)
// и не Mute — просто показывает уже опрашиваемое st.power. h — только у capsule (высота пилюли, аналог
// прежнего h-80/flex-1), w — тоже только у capsule: ширина, независимая от h — у CapsuleSkin ширина по
// умолчанию считается из высоты через aspect-ratio (см. skins.tsx), но для этого свободного блока VolumeKnob
// получает capsuleFillWidth и рисует пилюлю НА ВСЮ ширину/высоту своей обёртки без этой пропорции, поэтому
// w/h здесь управляют формой независимо. fontSize — у title/number/online/power, color — только у number
// (ручной цвет поверх VU-раскраски; null — сброс на VU). Хранится как общая настройка панели, тот же
// settings.ts, что и receiver.volumeSkin/led.view
export const VOLUME_LAYOUT_KEY = 'receiver.volumeLayout'
export const VOLUME_BLOCK_IDS = ['title', 'number', 'capsule', 'mute', 'duck', 'online', 'power'] as const
export type VolumeBlockId = (typeof VOLUME_BLOCK_IDS)[number]
export type VolumeBlockLayout = { x: number; y: number; w?: number; h?: number; fontSize?: number; color?: SceneColor | null }
export type VolumeLayoutMap = Partial<Record<VolumeBlockId, VolumeBlockLayout>>
// Тот же приём валидации «необязательное поле, null — явный сброс», что у ScenePatch в smarthomeScenes.ts
function validateVolumeBlockPatch(body: unknown): { ok: true; value: VolumeBlockLayout } | { ok: false; message: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
  if (!num(b.x, 0, 100) || !num(b.y, 0, 100)) return { ok: false, message: 'Нужны x и y (0..100)' }
  const v: VolumeBlockLayout = { x: b.x as number, y: b.y as number }
  if (b.w !== undefined) {
    if (!num(b.w, 5, 100)) return { ok: false, message: 'w: число 5..100' }
    v.w = b.w as number
  }
  if (b.h !== undefined) {
    if (!num(b.h, 5, 100)) return { ok: false, message: 'h: число 5..100' }
    v.h = b.h as number
  }
  if (b.fontSize !== undefined) {
    if (!num(b.fontSize, 10, 96)) return { ok: false, message: 'fontSize: число 10..96' }
    v.fontSize = b.fontSize as number
  }
  if (b.color !== undefined) {
    if (b.color === null || (typeof b.color === 'string' && (SCENE_COLORS as readonly string[]).includes(b.color))) v.color = b.color as SceneColor | null
    else return { ok: false, message: 'Неизвестный цвет' }
  }
  return { ok: true, value: v }
}

// Результат подисточника: данные или причина «нет данных» — страница не падает целиком
type Part<T> = { data: T; error: null } | { data: null; error: string }
async function part<T>(fn: () => Promise<T>): Promise<Part<T>> {
  try {
    return { data: await fn(), error: null }
  } catch (e) {
    return { data: null, error: (e as Error).message }
  }
}

const who = (req: FastifyRequest) => ({ ip: req.clientIp, user: 'admin' })

async function containerByName(name: string) {
  return part(async () => {
    const c = await docker.getContainer(name)
    if (!c) throw new Error('контейнер не найден')
    return c
  })
}

export async function serviceRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth)

  // ---------- Docker ----------
  app.get('/api/docker', async () => {
    const [version, containers, images] = await Promise.all([
      part(docker.dockerVersion),
      part(() => docker.listContainers(true)),
      part(docker.listImages),
    ])
    return { version, containers, images }
  })

  app.post<{ Params: { name: string; action: string } }>('/api/docker/containers/:name/:action', async (req, reply) => {
    const { name, action } = req.params
    if (!['start', 'stop', 'restart'].includes(action)) return reply.code(400).send({ message: 'недопустимое действие' })
    try {
      await docker.containerAction(name, action as docker.ContainerAction)
      audit({ ...who(req), action: `container.${action}`, target: name, result: 'ok' })
      return { ok: true }
    } catch (e) {
      const err = e as Error & { statusCode?: number }
      audit({ ...who(req), action: `container.${action}`, target: name, result: err.statusCode === 403 ? 'denied' : 'error', details: { message: err.message } })
      return reply.code(err.statusCode ?? 500).send({ message: err.message })
    }
  })

  // Номер окружения Portainer для прямых ссылок #!/<id>/docker/containers/<containerId>
  app.get('/api/settings/portainer', async () => ({ endpointId: getSetting<number | null>('portainer.endpointId', null) }))
  app.put<{ Body: { endpointId: number } }>(
    '/api/settings/portainer',
    { schema: { body: { type: 'object', required: ['endpointId'], properties: { endpointId: { type: 'integer', minimum: 1, maximum: 9999 } } } } },
    async (req) => {
      setSetting('portainer.endpointId', req.body.endpointId)
      audit({ ...who(req), action: 'settings.portainer', details: { endpointId: req.body.endpointId }, result: 'ok' })
      return { ok: true }
    }
  )

  // ---------- Медиа ----------
  app.get('/api/media', async () => {
    const [jfContainer, jfInfo, jfSessions, minim, bubble, marantz] = await Promise.all([
      containerByName('jellyfin'),
      part(media.jellyfinInfo),
      part(media.jellyfinSessions),
      containerByName('minimserver'),
      containerByName('bubbleupnpserver'),
      part(media.marantz),
    ])
    return {
      jellyfin: { container: jfContainer, info: jfInfo, sessions: jfSessions },
      minimserver: { container: minim },
      bubbleupnpserver: { container: bubble },
      marantz,
    }
  })

  // Marantz по telnet: чтение состояния и запись параметров из белого списка (receiver.WRITABLE)
  const receiverFail = (e: unknown, reply: import('fastify').FastifyReply) => {
    const err = e as receiver.ReceiverError
    const code = err.code === 'bad' ? 400 : err.code === 'standby' || err.code === 'limit' ? 409 : err.code === 'rate' ? 429 : err.code === 'busy' ? 503 : 502
    return reply.code(code).send({ message: err.message, code: err.code ?? 'offline' })
  }
  app.get('/api/receiver', async (_req, reply) => {
    try {
      return { ...(await receiver.getState()), stats: receiver.getStats(), quick: getSetting<Record<string, receiver.QuickSnap>>(receiver.QUICK_SNAP_KEY, {}) }
    } catch (e) {
      return receiverFail(e, reply)
    }
  })
  // Пульт: команда из белого списка (receiver.FIXED и SI<вход>), всё остальное — 400 без открытия сеанса.
  // В журнал: питание, вход, режим, Quick Select, mute; громкость и навигация — нет (шум), но считаются в stats
  const AUDITED = new Set(['power', 'input', 'mode', 'quick', 'mute', 'zone', 'eco', 'sleep'])
  app.post<{ Body: { command?: unknown } }>('/api/receiver/command', async (req, reply) => {
    const command = typeof req.body?.command === 'string' ? req.body.command : ''
    let cls: receiver.CmdClass
    try {
      cls = receiver.classify(command)
    } catch (e) {
      return receiverFail(e, reply)
    }
    try {
      const r = await receiver.sendCommand(command)
      const slot = receiver.quickSlot(command)
      if (slot !== null && r.accepted)
        receiver.scheduleQuickSnap(slot, (n, snap) => setSetting(receiver.QUICK_SNAP_KEY, { ...getSetting<Record<string, receiver.QuickSnap>>(receiver.QUICK_SNAP_KEY, {}), [n]: snap }))
      if (AUDITED.has(cls)) audit({ ...who(req), action: `receiver.${cls}`, target: command, result: r.accepted ? 'ok' : 'error', details: { from: r.before, to: r.after } })
      return r
    } catch (e) {
      if (AUDITED.has(cls)) audit({ ...who(req), action: `receiver.${cls}`, target: command, result: 'error', details: { message: (e as Error).message } })
      return receiverFail(e, reply)
    }
  })
  // Абсолютная громкость для регулятора-протяжки: единственный путь к MV<число> (в общем белом списке его нет).
  // Все защиты — на сервере (потолок, ограничение роста, коалесинг, лимит 12/с); в ответе фактическое итоговое значение
  app.post<{ Body: { value?: unknown } }>('/api/receiver/volume', async (req, reply) => {
    try {
      const r = await receiver.setVolume(req.body?.value)
      noteVolumeSeries(req.clientIp, r.from, r.volume)
      return r
    } catch (e) {
      return receiverFail(e, reply)
    }
  })
  // Скин регулятора громкости (общий для устройств, настройка receiver.volumeSkin)
  app.get('/api/receiver/volume/skin', async () => ({ skin: readSkin(), skins: VOLUME_SKINS }))
  app.put<{ Body: { skin?: unknown } }>('/api/receiver/volume/skin', async (req, reply) => {
    const skin = req.body?.skin
    if (typeof skin !== 'string' || !(VOLUME_SKINS as readonly string[]).includes(skin)) return reply.code(400).send({ message: 'Неизвестный скин регулятора', code: 'bad' })
    setSetting(VOLUME_SKIN_KEY, skin)
    audit({ ...who(req), action: 'receiver.volumeSkin', target: skin, result: 'ok' })
    return { skin, skins: VOLUME_SKINS }
  })
  // Скин «Тонкой настройки» MARANTZ (receiver.fineSkin) — тот же паттерн, что у скина громкости
  app.get('/api/receiver/fine/skin', async () => ({ skin: readFineSkin(), skins: FINE_SKINS }))
  app.put<{ Body: { skin?: unknown } }>('/api/receiver/fine/skin', async (req, reply) => {
    const skin = req.body?.skin
    if (typeof skin !== 'string' || !(FINE_SKINS as readonly string[]).includes(skin)) return reply.code(400).send({ message: 'Неизвестный вид тонкой настройки', code: 'bad' })
    setSetting(FINE_SKIN_KEY, skin)
    audit({ ...who(req), action: 'receiver.fineSkin', target: skin, result: 'ok' })
    return { skin, skins: FINE_SKINS }
  })
  // Свободная раскладка карточки «Громкость» (receiver.volumeLayout) — тот же паттерн, что led.view (GET
  // возвращает всю карту, PUT одного блока мёрджится в неё и возвращает карту целиком; пустой блок — дефолты
  // на фронте, см. DEFAULT_VOLUME_LAYOUT в volume-layout.ts). DELETE — сброс к дефолтам одним действием.
  app.get('/api/receiver/volume/layout', async () => getSetting<VolumeLayoutMap>(VOLUME_LAYOUT_KEY, {}))
  app.put<{ Params: { id: string }; Body: unknown }>('/api/receiver/volume/layout/:id', async (req, reply) => {
    const { id } = req.params
    if (!(VOLUME_BLOCK_IDS as readonly string[]).includes(id)) return reply.code(400).send({ message: 'Неизвестный блок' })
    const r = validateVolumeBlockPatch(req.body)
    if (!r.ok) return reply.code(400).send({ message: r.message })
    const map = getSetting<VolumeLayoutMap>(VOLUME_LAYOUT_KEY, {})
    map[id as VolumeBlockId] = r.value
    setSetting(VOLUME_LAYOUT_KEY, map)
    audit({ ...who(req), action: 'receiver.volumeLayout', target: id, result: 'ok', details: r.value })
    return map
  })
  app.delete('/api/receiver/volume/layout', async (req) => {
    setSetting(VOLUME_LAYOUT_KEY, {})
    audit({ ...who(req), action: 'receiver.volumeLayout', target: 'reset', result: 'ok' })
    return {}
  })
  // Экранный пульт: привязки кнопок (общие для всех устройств, настройка receiver.remote) и список допустимых команд
  app.get('/api/receiver/remote', async () => ({ defaults: remote.REMOTE_DEFAULTS, bindings: remote.getBindings(), commands: remote.commandCatalog() }))
  // command: строка из белого списка | null (без команды) | "default" (вернуть по умолчанию)
  app.put<{ Params: { button: string }; Body: { command?: unknown } }>('/api/receiver/remote/:button', async (req, reply) => {
    const c = req.body?.command
    if (!(typeof c === 'string' || c === null)) return reply.code(400).send({ message: 'Нужна команда, null или "default"', code: 'bad' })
    try {
      remote.setBinding(req.params.button, c === 'default' ? undefined : c)
    } catch (e) {
      return receiverFail(e, reply)
    }
    audit({ ...who(req), action: 'receiver.remote', target: req.params.button, result: 'ok', details: { command: c } })
    return { defaults: remote.REMOTE_DEFAULTS, bindings: remote.getBindings() }
  })
  app.post<{ Params: { key: string }; Body: { value?: unknown } }>('/api/receiver/:key', async (req, reply) => {
    const { key } = req.params
    const value = typeof req.body?.value === 'string' ? req.body.value : ''
    try {
      receiver.validate(key, value)
    } catch (e) {
      return receiverFail(e, reply)
    }
    try {
      const r = await receiver.setValue(key, value)
      audit({ ...who(req), action: 'receiver.set', target: key, result: 'ok', details: { command: r.command, from: r.before, to: r.after } })
      return r.state
    } catch (e) {
      audit({ ...who(req), action: 'receiver.set', target: key, result: 'error', details: { value, message: (e as Error).message } })
      return receiverFail(e, reply)
    }
  })

  // ---------- Торренты ----------
  app.get('/api/torrents', async () => {
    const [container, summary, guard] = await Promise.all([containerByName('qbittorrent'), part(qbt.summary), part(qbt.spaceGuard)])
    return { container, summary, guard }
  })

  // Что вернёт «Запустить все»: только торренты, остановленные панелью (список хранится в panel.db)
  app.get('/api/torrents/panel-stopped', async (_req, reply) => {
    try {
      return await panelStoppedInfo()
    } catch (e) {
      return reply.code(502).send({ message: (e as Error).message })
    }
  })

  app.post<{ Params: { action: string } }>('/api/torrents/:action', async (req, reply) => {
    const { action } = req.params
    if (action !== 'stop-all' && action !== 'start-all') return reply.code(400).send({ message: 'недопустимое действие' })
    try {
      // stop-all останавливает только ещё работающие и запоминает их; start-all возобновляет только запомненные (вручную остановленные не трогает)
      const result = action === 'stop-all' ? await stopAllTorrents() : await startPanelStopped()
      audit({ ...who(req), action: `torrents.${action}`, result: 'ok', details: result })
      return { ok: true, ...result }
    } catch (e) {
      audit({ ...who(req), action: `torrents.${action}`, result: 'error', details: { message: (e as Error).message } })
      return reply.code(502).send({ message: (e as Error).message })
    }
  })

  // ---------- AdGuard ----------
  app.get('/api/adguard', async () => {
    const [container, status, stats, interval, querylogSize] = await Promise.all([
      containerByName('adguardhome'),
      part(adguard.status),
      part(adguard.stats),
      part(adguard.statsInterval),
      part(adguard.querylogSize),
    ])
    return { container, status, stats, interval, querylogSize }
  })

  app.post<{ Body: { enabled: boolean; minutes?: number } }>(
    '/api/adguard/protection',
    {
      schema: {
        body: {
          type: 'object',
          required: ['enabled'],
          properties: { enabled: { type: 'boolean' }, minutes: { type: 'integer', minimum: 1, maximum: 1440 } },
        },
      },
    },
    async (req, reply) => {
      const { enabled, minutes } = req.body
      const action = enabled ? 'adguard.protection-on' : 'adguard.protection-off'
      try {
        await adguard.setProtection(enabled, minutes ? minutes * 60_000 : undefined)
        audit({ ...who(req), action, details: minutes ? { minutes } : undefined, result: 'ok' })
        return { ok: true }
      } catch (e) {
        audit({ ...who(req), action, result: 'error', details: { message: (e as Error).message } })
        return reply.code(502).send({ message: (e as Error).message })
      }
    }
  )
}
