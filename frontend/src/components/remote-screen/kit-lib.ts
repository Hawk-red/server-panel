// Мелочи экранов «Пульта» без React: классы, текст ошибки сервера, доля и подпись громкости.
import { AxiosError } from 'axios'
import { clamp01 } from '@/lib/universal-screen'
import { volumeWhole } from '@/lib/volume-drag'

export const cls = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')
export const errText = (e: unknown, fallback: string) => (e instanceof AxiosError ? (e.response?.data as { message?: string } | undefined)?.message : null) ?? fallback

/** Состояние громкости Marantz для полосы: значение (во время протяжки — под пальцем), максимум, mute, недоступность */
export type VolView = { value: number | null; max: number; mute: boolean; disabled: boolean }
export const volFrac = (v: VolView) => (v.value === null ? 0 : clamp01(v.value / v.max))
export const volText = (v: VolView) => (v.disabled ? '—' : v.mute ? 'без звука' : volumeWhole(v.value))
