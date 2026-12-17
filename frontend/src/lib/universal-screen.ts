// Экран UNIVERSAL по макету владельца universal-mockup.html (2026-12-17) — логика без React.
// Группы без заголовков: TV, Выключатели, Marantz, табло Sound mode, LED; порядок групп меняется в «Изменить раскладку»
// (layout.universal-screen). Состав и порядок кнопок TV/Marantz — из набора пульта (universal.remote.*) и прежней
// раскладки владельца (pad.universal: порядок в блоке, «Скрытые», цвета) — ничего из настроенного не теряется.
import type { PadSaved } from '@/lib/pad'
import { formatDb, type ReceiverFullState } from '@/lib/receiver-remote'
import { sceneHex, type ButtonLookDefault } from '@/lib/button-looks'
import type { UniButtonView, UniData } from '@/lib/universal-pad'
import { UNI_EXTRA, universalDef, uniItemId } from '@/features/universal/universal-layout'

export const UNIVERSAL_SCREEN_PAGE = 'universal-screen'
export const UNI_GROUPS = ['tv', 'sw', 'mz', 'snd', 'led'] as const
export type UniGroup = (typeof UNI_GROUPS)[number]
export const UNI_GROUP_TITLE: Record<UniGroup, string> = { tv: 'TV', sw: 'Выключатели', mz: 'Marantz', snd: 'Табло Sound mode', led: 'LED' }
/** Группы в половину ширины на планшете (TV и Marantz — рядом) */
const HALF: ReadonlySet<UniGroup> = new Set(['tv', 'mz'])

/** Сохранённый порядок групп → полный список (неизвестное отброшено, недостающее — в конец по умолчанию) */
export function groupOrder(saved: string[] | undefined): UniGroup[] {
  const known = (saved ?? []).filter((g): g is UniGroup => (UNI_GROUPS as readonly string[]).includes(g))
  const uniq = [...new Set(known)]
  return [...uniq, ...UNI_GROUPS.filter((g) => !uniq.includes(g))]
}

/** Ряды планшета: TV и Marantz — в одном ряду, на месте первой из них (порядок внутри ряда — как в списке); остальные — по ряду */
export function wideRows(order: UniGroup[]): UniGroup[][] {
  const halves = order.filter((g) => HALF.has(g))
  const rows: UniGroup[][] = []
  for (const g of order) {
    if (!HALF.has(g)) rows.push([g])
    else if (g === halves[0]) rows.push(halves)
  }
  return rows
}

export const moveGroup = (order: UniGroup[], g: UniGroup, by: -1 | 1): UniGroup[] => {
  const i = order.indexOf(g)
  const j = i + by
  if (i < 0 || j < 0 || j >= order.length) return order
  const next = [...order]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

// ---------- кнопки TV / Marantz ----------
export type UniTileDef = {
  /** id элемента прежней раскладки («tv.uni-6», «rx.av-power», «rx.x-auto») — он же ключ названия и цвета */
  id: string
  /** кнопка набора пульта; у AUTO её нет — команда MSAUTO */
  b: UniButtonView | null
  command: string | null
  def: ButtonLookDefault
}

const SLATE = '#475569'

/** Кнопки блока (tv | rx) по прежней раскладке владельца: её порядок, без «Скрытых»; новые кнопки набора — в конце */
export function uniTiles(data: UniData | undefined, pad: PadSaved | null | undefined, block: 'tv' | 'rx'): UniTileDef[] {
  if (!data) return []
  const column = block === 'tv' ? 'tv' : 'receiver'
  const prefix = `${block}.`
  const def = universalDef(data)
  const hidden = new Set(pad?.hidden ?? def.hidden ?? [])
  const defaultIds = def.items.filter((i) => i.home === block).map((i) => i.id)
  const saved = pad?.blocks?.find((b) => b.id === block)?.items.filter((id) => id.startsWith(prefix))
  const savedElsewhere = new Set((pad?.blocks ?? []).filter((b) => b.id !== block).flatMap((b) => b.items))
  const ids = saved ? [...saved, ...defaultIds.filter((id) => !saved.includes(id) && !savedElsewhere.has(id))] : defaultIds
  const look = pad?.look ?? {}
  const out: UniTileDef[] = []
  for (const id of ids) {
    if (hidden.has(id) || out.some((t) => t.id === id)) continue
    const extra = UNI_EXTRA.find((x) => x.id === id)
    if (extra) {
      out.push({ id, b: null, command: extra.command, def: { label: look[id]?.label ?? extra.title, color: sceneHex(look[id]?.color) ?? '#3b5bfd' } })
      continue
    }
    const b = data.columns[column]?.buttons.find((x) => uniItemId(column, x.id) === id)
    if (!b) continue
    out.push({ id, b, command: b.resolved, def: { label: look[id]?.label ?? b.label, color: sceneHex(look[id]?.color) ?? sceneHex(b.color) ?? SLATE } })
  }
  return out
}

/** Кнопка Marantz «горит»: выбранный вход или звуковой режим (как на прежней вкладке) */
export function rxActive(t: UniTileDef, rx: ReceiverFullState | undefined): boolean {
  if (!rx || rx.power !== 'ON' || !t.command) return false
  if (t.command === 'MSAUTO') return rx.mode === 'AUTO'
  return t.command === `SI${rx.input?.code}` || t.command === `MS${rx.mode}`
}

/** Чего ждать от ресивера после нажатия: вход или питание; null — команда без проверяемого состояния */
export function rxExpect(command: string | null, rx: ReceiverFullState | undefined): { key: string; value: string } | null {
  if (!command) return null
  if (command.startsWith('SI')) return { key: 'input', value: command.slice(2) }
  // звуковой режим не ждём: ресивер сообщает фактический режим (MOVIE → «DOLBY DIGITAL»), подтверждение — его ответ на команду
  if (command === 'PWON') return { key: 'power', value: 'ON' }
  if (command === 'PWSTANDBY') return { key: 'power', value: 'STANDBY' }
  if (command === 'PWTOGGLE') return rx?.power ? { key: 'power', value: rx.power === 'ON' ? 'STANDBY' : 'ON' } : null
  return null
}
export const rxLive = (rx: ReceiverFullState | undefined, key: string): string | undefined =>
  key === 'input' ? (rx?.input?.code ?? undefined) : key === 'power' ? (rx?.power ?? undefined) : undefined

// ---------- табло Sound mode ----------
export type SoundBoard = {
  /** вход (как его назвал владелец на ресивере); null — неизвестен, поле скрыто */
  src: string | null
  /** звуковой режим крупно; «STANDBY», когда ресивер в дежурном режиме */
  mode: string
  /** громкость в дБ или «MUTE»; null — скрыто */
  level: string | null
  /** идёт звук: полоски-эквалайзер двигаются (стоп при mute, standby и без связи) */
  playing: boolean
}
// Формат сигнала, каналы и частоту ресивер NR1604 не сообщает (ни telnet, ни веб-интерфейс) — этих полей на табло нет.
export function soundBoard(rx: ReceiverFullState | undefined, error: boolean): SoundBoard {
  if (error || !rx) return { src: null, mode: 'НЕТ СВЯЗИ', level: null, playing: false }
  if (rx.power !== 'ON') return { src: null, mode: 'STANDBY', level: null, playing: false }
  const mode = (rx.mode ?? '').trim().toUpperCase() || '—'
  const src = rx.input?.name?.trim() || rx.input?.code?.trim() || null
  const level = rx.mute ? 'MUTE' : rx.volume !== null ? formatDb(rx.volume) : null
  return { src, mode, level, playing: !rx.mute && rx.volume !== null }
}

// ---------- громкость ----------
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
/** Значение громкости по доле полосы: шаг ресивера 0,5, не выше потолка */
export const volumeAt = (frac: number, max: number) => Math.round(clamp01(frac) * max * 2) / 2
