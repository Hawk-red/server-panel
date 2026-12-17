// «Ожидание…» после команды — до подтверждения прибором (общий приём экранов «Пульта»: TOWER держит так ступень
// скорости, UNIVERSAL — выключатели, вход/режим Marantz, питание, кнопки ленты). Логика без React — здесь, хук — ниже.
// Пока ждём, экран показывает ожидаемое состояние с пульсом; совпало с опросом — ожидание снимается; не дождались за
// timeoutMs — снимается тоже, а экран сообщает, что прибор не подтвердил.
import { useCallback, useEffect, useRef, useState } from 'react'

export type Pending<V> = { expected: V; until: number }
export type PendingMap<V> = Readonly<Record<string, Pending<V>>>

/** Какие ожидания снять: подтверждённые (живое значение совпало) и просроченные */
export function settlePending<V>(map: PendingMap<V>, live: (key: string) => V | undefined, now: number): { confirmed: string[]; expired: string[] } {
  const confirmed: string[] = []
  const expired: string[] = []
  for (const [k, p] of Object.entries(map)) {
    if (live(k) === p.expected) confirmed.push(k)
    else if (now >= p.until) expired.push(k)
  }
  return { confirmed, expired }
}

export const withoutKeys = <V>(map: PendingMap<V>, keys: string[]): PendingMap<V> => {
  if (!keys.length) return map
  const next = { ...map }
  for (const k of keys) delete next[k]
  return next
}

/** Хук: start(key, expected) — начать ждать; shown(key, live) — что показать сейчас; waiting(key) — идёт ли ожидание.
 *  live — функция живого значения по ключу (из опроса); onExpired — прибор не подтвердил за timeoutMs */
export function useConfirmPending<V>(live: (key: string) => V | undefined, opts: { timeoutMs?: number; onExpired?: (key: string) => void } = {}) {
  const timeout = opts.timeoutMs ?? 10_000
  const [map, setMap] = useState<PendingMap<V>>({})
  const liveRef = useRef(live)
  const expiredRef = useRef(opts.onExpired)
  useEffect(() => {
    liveRef.current = live
    expiredRef.current = opts.onExpired
  })
  // проверка на каждом новом живом значении (рендер после опроса) и раз в секунду для просрочки
  useEffect(() => {
    if (!Object.keys(map).length) return
    const check = () => {
      const { confirmed, expired } = settlePending(map, (k) => liveRef.current(k), Date.now())
      if (confirmed.length || expired.length) {
        setMap((m) => withoutKeys(m, [...confirmed, ...expired]))
        expired.forEach((k) => expiredRef.current?.(k))
      }
    }
    check()
    const id = setInterval(check, 1000)
    return () => clearInterval(id)
  })
  const start = useCallback((key: string, expected: V) => setMap((m) => ({ ...m, [key]: { expected, until: Date.now() + timeout } })), [timeout])
  const cancel = useCallback((key: string) => setMap((m) => withoutKeys(m, [key])), [])
  return {
    start,
    cancel,
    waiting: (key: string) => key in map,
    shown: (key: string, value: V | undefined): V | undefined => (key in map ? map[key].expected : value),
  }
}
