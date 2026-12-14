// Вид плиток «Входов» MARANTZ (2026-12-14): как плитки UNIVERSAL — цветная квадратная плитка, значок в кружке, подпись.
// Значок и цвет — у соответствующей плитки UNIVERSAL: сначала кнопка ресивера с той же командой входа (SI<код>), затем
// любая плитка, в подписи которой есть то же слово (PS4, Android…); если такой нет — по типу входа.
import type { SceneColor, SceneIcon } from './smarthome'

export type InputLook = { icon: SceneIcon; color: SceneColor; from: 'universal' | 'name' | 'type' }
type UniLike = { label: string; icon: SceneIcon; color: SceneColor; resolved: string | null; source: string }

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((w) => w.length >= 3)

// по типу входа (имя от ресивера или его код)
const BY_TYPE: [RegExp, SceneIcon, SceneColor][] = [
  [/ipad|tablet/, 'smartphone', 'slate'],
  [/android|iphone|phone/, 'smartphone', 'orange'],
  [/game|ps\d|xbox|nintendo|switch/, 'gamepad', 'violet'],
  [/mac|mini|pc|mplay|media|player|laptop/, 'laptop', 'green'],
  [/radio|tuner|fm|am\b/, 'radio', 'emerald'],
  [/\btv\b|tv\b/, 'tv', 'green'],
  [/dvd|bd|blu|cd\b|disc/, 'clapperboard', 'magenta'],
  [/front|aux|usb|phono|in\b/, 'socket', 'cyan'],
  [/sat|cbl|cable/, 'monitor', 'blue'],
]

export function inputLook(input: { code: string; name: string }, uni: UniLike[]): InputLook {
  const exact = uni.find((b) => b.source === 'receiver' && b.resolved === `SI${input.code}`)
  if (exact) return { icon: exact.icon, color: exact.color, from: 'universal' }
  const mine = words(input.name)
  const byName = uni.find((b) => b.resolved !== null && words(b.label).some((w) => mine.includes(w)))
  if (byName) return { icon: byName.icon, color: byName.color, from: 'name' }
  const key = `${input.name} ${input.code}`.toLowerCase()
  const t = BY_TYPE.find(([re]) => re.test(key))
  return t ? { icon: t[1], color: t[2], from: 'type' } : { icon: 'socket', color: 'slate', from: 'type' }
}
