// Хуки экранов «Пульта» (UNIVERSAL, SAMSUNG): пауза анимаций при скрытой вкладке, метка экрана на <html> (плавающая
// кнопка меню не нужна — «Меню» в сетке кнопок), громкость Marantz (полоса с протяжкой, приглушить, без звука).
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { volumeAt } from '@/lib/universal-screen'
import { knobDisabled } from '@/lib/volume-drag'
import { useReceiver } from '@/features/receiver/use-receiver'
import { useVolumeSend } from '@/features/receiver/volume-control/use-volume'
import { useDuck } from '@/features/receiver/volume-control/use-duck'

/** Вкладка браузера скрыта — анимации на паузе */
export function useHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.visibilityState === 'hidden')
  useEffect(() => {
    const f = () => setHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [])
  return hidden
}

/** Пока открыт экран — html[data-rc-screen]: плавающая кнопка меню панели скрыта (remote-screen.css) */
export function useScreenFlag() {
  useLayoutEffect(() => {
    document.documentElement.dataset.rcScreen = ''
    window.dispatchEvent(new Event('resize'))
    return () => {
      delete document.documentElement.dataset.rcScreen
      window.dispatchEvent(new Event('resize'))
    }
  }, [])
}

export type Vol = ReturnType<typeof useVolume>
/** Громкость Marantz: протяжка (только последнее значение уходит на сервер), без звука, приглушить (−12 пока нажато) */
export function useVolume() {
  const { q, send, patch } = useReceiver()
  const st = q.data
  const push = useVolumeSend()
  const [drag, setDrag] = useState<number | null>(null)
  const pidRef = useRef(-1)
  const disabled = knobDisabled(st) || q.isError
  const max = st?.maxVolume ?? 98
  const value = drag ?? st?.volume ?? null
  const mute = st?.mute === true
  const toggleMute = () => {
    if (!st || st.power !== 'ON') return
    patch((s) => ({ ...s, mute: !mute }))
    void send(mute ? 'MUOFF' : 'MUON')
  }
  const duck = useDuck(st?.volume ?? null, disabled, push)
  /** протяжка: dir — 'x' (полоса-строка) или 'y' (колонна iPad UNIVERSAL) */
  const dragHandlers = (dir: 'x' | 'y') => {
    const at = (e: React.PointerEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect()
      return volumeAt(dir === 'x' ? (e.clientX - r.left) / r.width : (r.bottom - e.clientY) / r.height, max)
    }
    return {
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (disabled) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        pidRef.current = e.pointerId
        const v = at(e)
        setDrag(v)
        push(v, false)
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (pidRef.current !== e.pointerId) return
        const v = at(e)
        setDrag(v)
        push(v, false)
      },
      onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
        if (pidRef.current !== e.pointerId) return
        pidRef.current = -1
        const v = at(e)
        push(v, true)
        setDrag(null)
        patch((s) => ({ ...s, volume: v, volumeDb: v - 80 }))
      },
      onPointerCancel: () => {
        pidRef.current = -1
        setDrag(null)
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        const by: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }
        if (disabled || st?.volume == null || !(e.key in by)) return
        e.preventDefault()
        const v = Math.min(max, Math.max(0, st.volume + by[e.key]))
        push(v, true)
        patch((s) => ({ ...s, volume: v, volumeDb: v - 80 }))
      },
    }
  }
  return { st, isError: q.isError, send, disabled, max, value, mute, toggleMute, duck, dragging: drag !== null, dragHandlers }
}
