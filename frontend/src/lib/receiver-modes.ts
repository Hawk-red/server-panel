// Режимы звука Marantz NR1604 для вкладки MARANTZ: крупные кнопки (выбор владельца) и остальные — обычными плитками
// блока «Другие режимы» (EXTRA_MODES; один режим — одна кнопка, без повторов с крупными).
// Команды — те же, что в белом списке сервера (backend/src/services/receiver.ts, FIXED, класс 'mode'). Источник списка —
// Marantz AVR Control Protocol (NR16xx) и мануал NR1604; что из этого ресивер примет, зависит от входного сигнала.
import { modeName } from './receiver-remote'

export type ModeButton = { cmd: string; label: string; color: 'blue' | 'violet' | 'orange' | 'magenta' | 'cyan' | 'slate' | 'emerald' | 'brown' }
/** Режимы, видимые по умолчанию (решение владельца 2026-12-14, редакция 3). Остальные (EXTRA_MODES) — в «Скрытых»
 *  блока, владелец возвращает их касанием. «Dolby SUR» / «DTS SUR» — декодеры семейства: по протоколу Denon/Marantz
 *  (NR16xx) это MSDOLBY DIGITAL и MSDTS SURROUND — ресивер включает Dolby Digital / TrueHD / D+ или DTS / DTS-HD по
 *  входному сигналу (мануал NR1604, с. 74–75, 144). Отдельного «Dolby Surround» (апмиксера Atmos) у NR1604 нет. */
export const BIG_MODES: ModeButton[] = [
  { cmd: 'MSSTEREO', label: 'Stereo', color: 'magenta' },
  { cmd: 'MSMCH STEREO', label: 'Multi Ch Stereo', color: 'cyan' },
  { cmd: 'MSVIRTUAL', label: 'Virtual', color: 'slate' },
  { cmd: 'MSAUTO', label: 'Auto', color: 'emerald' },
  { cmd: 'MSPURE DIRECT', label: 'Pure Direct', color: 'brown' },
  { cmd: 'MSDIRECT', label: 'Direct', color: 'violet' },
  { cmd: 'MSDOLBY DIGITAL', label: 'Dolby SUR', color: 'blue' },
  { cmd: 'MSDTS SURROUND', label: 'DTS SUR', color: 'orange' },
]

export type ModeEntry = { cmd: string; label: string; hint?: string }
/** Полный список (мелким шрифтом): группы как в меню ресивера */
export const ALL_MODES: { group: string; modes: ModeEntry[] }[] = [
  {
    group: 'Основные',
    modes: [
      { cmd: 'MSDIRECT', label: 'Direct' },
      { cmd: 'MSPURE DIRECT', label: 'Pure Direct' },
      { cmd: 'MSSTEREO', label: 'Stereo' },
      { cmd: 'MSMCH STEREO', label: 'Multi Ch Stereo' },
      { cmd: 'MSVIRTUAL', label: 'Virtual' },
      { cmd: 'MSAUTO', label: 'Auto', hint: 'ресивер выбирает режим по сигналу' },
      // Movie / Music / Game — не режимы, а кнопки пульта NR1604: включают последний режим своей группы (мануал, с. 74)
      { cmd: 'MSMOVIE', label: 'Movie', hint: 'кнопка MOVIE пульта: последний режим группы «кино»' },
      { cmd: 'MSMUSIC', label: 'Music', hint: 'кнопка MUSIC пульта: последний режим группы «музыка»' },
      { cmd: 'MSGAME', label: 'Game', hint: 'кнопка GAME пульта: последний режим группы «игры»' },
    ],
  },
  {
    group: 'Dolby',
    modes: [
      { cmd: 'MSDOLBY DIGITAL', label: 'Dolby SUR', hint: 'декодер Dolby (Digital / TrueHD / Digital Plus — по сигналу)' },
      { cmd: 'MSDOLBY PL2 C', label: 'PLII Cinema' },
      { cmd: 'MSDOLBY PL2 M', label: 'PLII Music' },
      { cmd: 'MSDOLBY PL2 G', label: 'PLII Game' },
      { cmd: 'MSDOLBY PL2X C', label: 'PLIIx Cinema', hint: 'нужны тыловые (surround back) колонки' },
      { cmd: 'MSDOLBY PL2X M', label: 'PLIIx Music' },
      { cmd: 'MSDOLBY PL2X G', label: 'PLIIx Game' },
      { cmd: 'MSDOLBY PL2Z H', label: 'PLIIz Height', hint: 'нужны фронтальные верхние (front height) колонки' },
    ],
  },
  {
    group: 'DTS',
    modes: [
      { cmd: 'MSDTS SURROUND', label: 'DTS SUR', hint: 'декодер DTS (DTS / DTS-HD — по сигналу)' },
      { cmd: 'MSDTS NEO:6 C', label: 'Neo:6 Cinema' },
      { cmd: 'MSDTS NEO:6 M', label: 'Neo:6 Music' },
    ],
  },
  { group: 'Многоканальный вход', modes: [{ cmd: 'MSMULTI CH IN', label: 'Multi Ch In', hint: 'только при многоканальном PCM на входе' }] },
]

/** Цвет плиток «Другие режимы» по семейству (Dolby, DTS…) — чтобы группы читались без подзаголовков */
const GROUP_LOOK: Record<string, { color: ModeButton['color']; note?: string }> = {
  Основные: { color: 'slate' },
  Dolby: { color: 'blue', note: 'Dolby' },
  DTS: { color: 'orange', note: 'DTS' },
  'Многоканальный вход': { color: 'emerald' },
}
export type ExtraMode = ModeEntry & { group: string; color: ModeButton['color']; note?: string }
/** Все режимы, которых нет среди крупных, — плитками в порядке групп меню ресивера */
export const EXTRA_MODES: ExtraMode[] = ALL_MODES.flatMap((g) =>
  g.modes.filter((m) => !BIG_MODES.some((b) => b.cmd === m.cmd)).map((m) => ({ ...m, group: g.group, ...(GROUP_LOOK[g.group] ?? { color: 'slate' as const }) })),
)

const norm = (s: string) => s.trim().toUpperCase().replace(/\s+/g, ' ')
// Ответ MS? у части режимов не совпадает с командой: «MULTI CH STEREO» вместо «MCH STEREO», «DOLBY PLII C»…
const ALIAS: Record<string, string> = { 'MULTI CH STEREO': 'MCH STEREO', 'DOLBY PLII C': 'DOLBY PL2 C', 'DOLBY PLII M': 'DOLBY PL2 M', 'DOLBY PLII G': 'DOLBY PL2 G' }
const canon = (mode: string) => ALIAS[norm(mode)] ?? norm(mode)

/** Горит ли кнопка/строка cmd при ответе ресивера mode (точное совпадение; Dolby и DTS — весь декодер семейства) */
export function isModeActive(mode: string | null | undefined, cmd: string): boolean {
  if (!mode) return false
  const m = canon(mode)
  const c = norm(cmd.replace(/^MS/, ''))
  if (m === c) return true
  if (c === 'DOLBY DIGITAL') return /^DOLBY (DIGITAL|D\+|D EX|HD|TRUEHD|SURROUND)/.test(m) && !/\+(PL|NEO|DS)/.test(m)
  if (c === 'DTS SURROUND') return /^DTS( SURROUND| HD| ES|96| EXPRESS)/.test(m) && !/\+(PL|NEO|DS)/.test(m)
  return false
}

/** Заголовок блока: «Режим звука: Dolby Digital» (то, что реально играет, по ответу MS?) */
export function modeTitle(mode: string | null | undefined, power: string | null | undefined): string {
  if (power === 'STANDBY') return 'Режим звука · ресивер выключен'
  if (!mode) return 'Режим звука'
  return `Режим звука: ${prettyMode(mode)}`
}

/** «DOLBY D+PL2X C» → «Dolby D + PLIIx Cinema», «DTS NEO:6 M» → «DTS Neo:6 Music», остальное — modeName */
export function prettyMode(mode: string): string {
  const m = canon(mode)
  const entry = ALL_MODES.flatMap((g) => g.modes).find((e) => norm(e.cmd.slice(2)) === m)
  if (entry && !['MSDOLBY DIGITAL', 'MSDTS SURROUND'].includes(entry.cmd)) return entry.label.startsWith('PL') ? `Dolby ${entry.label}` : entry.label.startsWith('Neo') ? `DTS ${entry.label}` : entry.label
  return modeName(
    m
      .replace(/\bPL2X\b/g, 'PLIIX')
      .replace(/\bPL2Z\b/g, 'PLIIZ')
      .replace(/\bPL2\b/g, 'PLII')
      .replace(/\+/g, ' + ')
      .replace(/\s+/g, ' '),
  )
    .replace(/PLIIX/g, 'PLIIx')
    .replace(/PLIIZ/g, 'PLIIz')
    .replace(/ \+ /g, ' + ')
    .replace(/\b(C|M|G|H)$/, (x) => ({ C: 'Cinema', M: 'Music', G: 'Game', H: 'Height' })[x] ?? x)
}

/** Один блок «Режим звука» (2026-12-14): все режимы одинаковыми плитками — сначала частые (крупные раньше), затем
 *  остальные по семействам; каждый режим один раз */
export type ModeTile = { cmd: string; label: string; color: ModeButton['color']; note?: string; hint?: string }
export const MODE_TILES: ModeTile[] = [...BIG_MODES, ...EXTRA_MODES].filter((m, i, a) => a.findIndex((x) => x.cmd === m.cmd) === i)

/** Режимы, которые по умолчанию лежат в «Скрытых» блока «Режим звука» (всё, кроме BIG_MODES) */
export const HIDDEN_MODES: string[] = EXTRA_MODES.map((m) => m.cmd)
