// Экран «UNIVERSAL» — по утверждённому макету владельца universal-mockup.html (17.12.2026), в стиле экранов TOWER и Deye:
// своя тёмная тема, всё в один экран без прокрутки (useFitHeight), раскладка — контейнерными запросами (телефон / iPad).
// Группы без заголовков, различаются тоном: TV (синеватый), выключатели (жёлтый), Marantz (фиолетовый), табло Sound mode
// (янтарный), LED (бирюзовый). Порядок групп — «Изменить раскладку» (layout.universal-screen).
// Команды и данные — те же, что у прежней вкладки: сцены и ТВ, ресивер (telnet), выключатели «Умного дома», лента (HA).
// После команды — «ожидание…» до подтверждения прибором (lib/confirm-pending.ts). Долгое нажатие на кнопку TV/Marantz —
// название и цвет (общий механизм, components/button-look-editor.tsx, хранение на сервере).
// Логика без React — lib/universal-screen.ts.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { ArrowDown, ArrowUp, EyeOff, Lightbulb, Menu, Moon, Pipette, Plus, RotateCcw, Volume1, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { resolveLook, tileBackground, type ButtonLookDefault } from '@/lib/button-looks'
import { useConfirmPending } from '@/lib/confirm-pending'
import type { LedCommand } from '@/lib/led'
import type { PadSaved } from '@/lib/pad'
import type { ReceiverFullState } from '@/lib/receiver-remote'
import { controlStateOf, withControlState, type ControlState, type SmartHomeData, type ToggleResult } from '@/lib/smarthome'
import { stripView, upsertButton, UNI_COLUMN_TITLE, type UniButton, type UniButtonView, type UniColumn, type UniData } from '@/lib/universal-pad'
import {
  clamp01,
  groupOrder,
  moveGroup,
  padWithHidden,
  rxActive,
  rxExpect,
  rxLive,
  soundBoard,
  UNI_GROUP_TITLE,
  uniTileSet,
  UNIVERSAL_SCREEN_PAGE,
  volumeAt,
  wideRows,
  type UniGroup,
  type UniTileDef,
} from '@/lib/universal-screen'
import { useAutoCollapseSidebar } from '@/lib/use-auto-collapse-sidebar'
import { useFitHeight } from '@/lib/use-fit-height'
import { useLongPress } from '@/lib/use-long-press'
import { knobDisabled, volumeWhole } from '@/lib/volume-drag'
import { useButtonLooks } from '@/lib/use-button-looks'
import { ButtonLookEditor, type LookTarget } from '@/components/button-look-editor'
import { useLayoutEdit } from '@/components/layout/layout-edit'
import { useSidebar } from '@/components/ui/sidebar'
import { SCENE_ICON } from '@/features/smarthome/scene-style'
import { useReceiver } from '@/features/receiver/use-receiver'
import { useVolumeSend } from '@/features/receiver/volume-control/use-volume'
import { useDuck } from '@/features/receiver/volume-control/use-duck'
import { useTvPress, useTvStatus } from '@/features/tv-remote/use-tv'
import { AddDialog, TileDialog } from './dialogs'
import { LED_COLOR_PRESETS, useLed, useLedColorOrder } from './led-card'
import './universal-screen.css'

const errText = (e: unknown, fallback: string) => (e instanceof AxiosError ? (e.response?.data as { message?: string } | undefined)?.message : null) ?? fallback
/** Ширина .uni-app, при которой кнопки iPad-раскладки не мельче ~80 px (подписи в две строки помещаются): уже — меню
 *  панели сворачивается само (как на TOWER и Deye; ручное открытие ≡ уважается, lib/use-auto-collapse-sidebar.ts) */
const WIDE_MIN = 1000
const cls = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

// ---------- данные ----------
const useUniData = () => useQuery({ queryKey: ['universal-remote'], queryFn: async () => (await api.get<UniData>('/universal/remote')).data, staleTime: 60_000 }).data
/** Прежняя раскладка владельца (pad.universal): порядок кнопок и цвета — только чтение; «Скрытые» — правятся здесь же
 *  (скрыть / вернуть в «Изменить раскладку»), остальное сохранённое не трогается */
function usePadSaved() {
  const qc = useQueryClient()
  const key = ['pad', 'universal']
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ pad: PadSaved | null }>('/pad/universal')).data.pad, staleTime: 5 * 60_000 })
  const put = useMutation({
    mutationFn: async (pad: PadSaved) => (await api.put<{ pad: PadSaved | null }>('/pad/universal', pad)).data.pad,
    onMutate: (pad) => qc.setQueryData(key, pad),
    onSuccess: (pad) => qc.setQueryData(key, pad),
    onError: (e) => {
      toast.error(errText(e, 'Не удалось сохранить «Скрытые»'))
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  return { pad: q.data, save: put.mutate }
}

/** Набор кнопок пульта (universal.remote.<столбец>) — как раньше: добавленная кнопка сохраняется весь столбец целиком */
function useColumnSave() {
  const qc = useQueryClient()
  const put = useMutation({
    mutationFn: async (v: { column: UniColumn; buttons: UniButton[] }) => (await api.put<UniData>(`/universal/remote/${v.column}`, { buttons: v.buttons })).data,
    onSuccess: (d) => qc.setQueryData(['universal-remote'], d),
    onError: (e) => toast.error(errText(e, 'Не удалось сохранить пульт')),
  })
  return { save: put.mutate, pending: put.isPending }
}

function useGroupOrder() {
  const qc = useQueryClient()
  const key = ['layout', UNIVERSAL_SCREEN_PAGE]
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ order: string[] }>(`/layout/${UNIVERSAL_SCREEN_PAGE}`)).data, staleTime: 5 * 60_000 })
  const save = useMutation({
    mutationFn: async (order: string[]) => (await api.put<{ order: string[] }>(`/layout/${UNIVERSAL_SCREEN_PAGE}`, { order })).data,
    onMutate: (order) => qc.setQueryData(key, { order }),
    onError: () => {
      toast.error('Порядок не сохранился')
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  return { order: groupOrder(q.data?.order), saved: (q.data?.order.length ?? 0) > 0, save: save.mutate }
}

/** Вкладка браузера скрыта — анимации на паузе */
function useHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.visibilityState === 'hidden')
  useEffect(() => {
    const f = () => setHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [])
  return hidden
}

// ---------- плитка TV / Marantz ----------
function Tile({ t, look, active, waiting, onPress, onLong }: { t: UniTileDef; look: ButtonLookDefault; active?: boolean; waiting?: boolean; onPress: () => void; onLong: () => void }) {
  const lp = useLongPress(onPress, onLong)
  const Icon = SCENE_ICON[t.b?.icon ?? 'sparkles'] ?? SCENE_ICON.sparkles
  const disabled = !t.command
  return (
    <button
      type='button'
      className={cls('u-tile', lp.pressed && 'pr', active && 'act', waiting && 'wait', disabled && 'dis')}
      data-tile={t.id}
      aria-label={look.label}
      aria-pressed={active || undefined}
      aria-busy={waiting || undefined}
      title={`${look.label}${t.b ? ` — ${t.b.title}` : ''} · долгое нажатие — название и цвет`}
      style={{ background: tileBackground(look.color) }}
      {...lp.handlers}
    >
      <Icon aria-hidden />
      <span>{look.label}</span>
    </button>
  )
}

type TileEdit = { hidden: UniTileDef[]; onHide: (t: UniTileDef) => void; onShow: (t: UniTileDef) => void; onAdd: () => void }
function Tiles({ tiles, looks, isActive, isWaiting, onPress, onEdit, menu, edit }: {
  tiles: UniTileDef[]
  looks: ReturnType<typeof useButtonLooks>['looks']
  isActive?: (t: UniTileDef) => boolean
  isWaiting: (t: UniTileDef) => boolean
  onPress: (t: UniTileDef, label: string) => void
  onEdit: (target: LookTarget) => void
  menu?: React.ReactNode
  /** режим «Изменить раскладку»: «скрыть» на кнопке, скрытые — полупрозрачные с «вернуть», «+» — добавить из набора пульта */
  edit?: TileEdit
}) {
  if (edit) {
    const one = (t: UniTileDef, hidden: boolean) => {
      const look = resolveLook(looks, t.id, t.def)
      const Icon = SCENE_ICON[t.b?.icon ?? 'sparkles'] ?? SCENE_ICON.sparkles
      return (
        <div key={t.id} className={cls('u-tile edit', hidden && 'hid')} data-tile={t.id} style={{ background: tileBackground(look.color) }}>
          <Icon aria-hidden />
          <span>{look.label}</span>
          <button
            type='button'
            className='u-tbadge'
            aria-label={hidden ? `Вернуть «${look.label}»` : `Скрыть «${look.label}»`}
            title={hidden ? 'Вернуть на экран' : 'Скрыть (останется в наборе пульта)'}
            onClick={() => (hidden ? edit.onShow(t) : edit.onHide(t))}
          >
            {hidden ? <RotateCcw aria-hidden /> : <EyeOff aria-hidden />}
          </button>
        </div>
      )
    }
    return (
      <div className='u-tiles'>
        {tiles.map((t) => one(t, false))}
        {edit.hidden.map((t) => one(t, true))}
        <button type='button' className='u-tile add' onClick={edit.onAdd} aria-label='Добавить кнопку из набора пульта' title='Добавить кнопку из набора пульта'>
          <Plus aria-hidden />
          <span>Добавить</span>
        </button>
      </div>
    )
  }
  return (
    <div className='u-tiles'>
      {tiles.map((t) => {
        const look = resolveLook(looks, t.id, t.def)
        return <Tile key={t.id} t={t} look={look} active={isActive?.(t)} waiting={isWaiting(t)} onPress={() => onPress(t, look.label)} onLong={() => onEdit({ id: t.id, def: t.def, current: look, saved: Boolean(looks?.[t.id]) })} />
      })}
      {menu}
    </div>
  )
}

// ---------- выключатели ----------
function Switches({ buttons }: { buttons: UniButtonView[] }) {
  const qc = useQueryClient()
  const key = useMemo(() => ['smarthome'], [])
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<SmartHomeData>('/smarthome/devices')).data, refetchInterval: 3000, enabled: buttons.length > 0 })
  const live = (id: string) => controlStateOf(q.data, id)
  const names = useRef<Record<string, string>>({})
  const pend = useConfirmPending<ControlState>(live, { timeoutMs: 12_000, onExpired: (id) => toast.error(`«${names.current[id] ?? id}» не подтвердил переключение`) })
  const toggle = async (b: UniButtonView) => {
    const id = b.resolved
    if (!id || pend.waiting(id)) return
    const target: ControlState = pend.shown(id, live(id)) === 'on' ? 'off' : 'on'
    names.current[id] = b.label
    pend.start(id, target)
    navigator.vibrate?.(10)
    try {
      const r = (await api.post<ToggleResult>('/smarthome/ha/toggle', { entity_id: id, action: target })).data
      // подтверждено Home Assistant — сразу в общий кэш (ожидание снимется), иначе ждём опрос
      if (r.confirmed) qc.setQueryData<SmartHomeData>(key, (d) => (d ? withControlState(d, id, r.state) : d))
    } catch (e) {
      pend.cancel(id)
      toast.error(errText(e, `Не удалось переключить «${b.label}»`))
    }
  }
  return (
    <div className='u-sws'>
      {buttons.map((b) => {
        const id = b.resolved ?? ''
        const st = pend.shown(id, live(id))
        const on = st === 'on'
        const known = st === 'on' || st === 'off'
        const waiting = pend.waiting(id)
        const Icon = SCENE_ICON[b.icon] ?? Lightbulb
        return (
          <button
            key={b.id}
            type='button'
            className={cls('u-sw', known ? (on ? 'on' : 'off') : 'unk', waiting && 'wait')}
            data-switch={b.id}
            aria-pressed={known ? on : undefined}
            aria-busy={waiting || undefined}
            disabled={!b.resolved || !b.available}
            title={`${b.label} — ${waiting ? 'ожидание…' : on ? 'включено' : known ? 'выключено' : 'нет данных'}`}
            onClick={() => void toggle(b)}
          >
            <Icon aria-hidden />
            <span className='nm'>{b.label}</span>
            <span className='st'>{waiting ? 'ЖДУ…' : on ? 'ВКЛ' : known ? 'ВЫКЛ' : '—'}</span>
          </button>
        )
      })}
    </div>
  )
}

// ---------- табло ----------
/** Текст режима меняется плавно: новый проявляется (ключ = текст, анимация u-fade в CSS) */
function FadeText({ text, className }: { text: string; className: string }) {
  return (
    <span key={text} className={`${className} fade`} data-sound-mode>
      {text}
    </span>
  )
}

function SoundLcd({ rx, error, level }: { rx: ReceiverFullState | undefined; error: boolean; level: string | null }) {
  const s = soundBoard(rx, error)
  const lv = level ?? s.level
  return (
    <div className='u-lcd' aria-label='Табло Marantz' role='status'>
      <div className='l1'>
        {s.src && <span className='src'>{s.src}</span>}
        <FadeText text={s.mode} className='mode' />
        <span className={cls('eq', !s.playing && 'stop')} aria-hidden data-eq={s.playing ? 'on' : 'off'}>
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      </div>
      {lv && (
        <div className='l2'>
          <span>{lv}</span>
        </div>
      )}
    </div>
  )
}

// ---------- громкость ----------
type Vol = ReturnType<typeof useVolume>
function useVolume() {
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
  /** протяжка: dir — 'x' (полоса телефона) или 'y' (колонна iPad) */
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

const volFrac = (v: Vol) => (v.value === null ? 0 : clamp01(v.value / v.max))
const volText = (v: Vol) => (v.disabled ? '—' : v.mute ? 'без звука' : volumeWhole(v.value))

function DuckBtn({ v, className }: { v: Vol; className?: string }) {
  return (
    <button type='button' className={cls('u-rb', className)} aria-label='Приглушить (пока нажато, −12)' title='Приглушить: пока нажато, −12' disabled={v.disabled} {...v.duck}>
      <Volume1 aria-hidden />
    </button>
  )
}
function MuteBtn({ v, className }: { v: Vol; className?: string }) {
  return (
    <button type='button' className={cls('u-rb mute', v.mute && 'act', className)} aria-label='Без звука' aria-pressed={v.mute} disabled={v.disabled} onClick={v.toggleMute}>
      <VolumeX aria-hidden />
    </button>
  )
}

/** Телефон: строка громкости в блоке Marantz — приглушить · полоса с числом · без звука */
function VolRow({ v }: { v: Vol }) {
  return (
    <div className='u-vrow'>
      <DuckBtn v={v} />
      <div
        className={cls('u-hvol', v.dragging && 'drag', v.disabled && 'dis')}
        role='slider'
        tabIndex={v.disabled ? -1 : 0}
        aria-label='Громкость Marantz'
        aria-valuemin={0}
        aria-valuemax={v.max}
        aria-valuenow={v.value ?? 0}
        aria-disabled={v.disabled}
        data-vol='row'
        {...v.dragHandlers('x')}
      >
        <div className='fill' style={{ width: `${volFrac(v) * 100}%` }} />
        <div className='lab'>
          <span>Marantz</span>
          <b data-vol-number>{volText(v)}</b>
          <span>громк.</span>
        </div>
      </div>
      <MuteBtn v={v} />
    </div>
  )
}

/** iPad: правая колонна — «Marantz», число по центру, STANDBY справа; полоса от верха до низа, приглушить/без звука в углах */
function VolColumn({ v, power, onPower, waiting }: { v: Vol; power: string | null; onPower: () => void; waiting: boolean }) {
  const f = volFrac(v)
  const standby = power !== 'ON'
  return (
    <div className='u-vol' data-vol='column'>
      <div className='vtop'>
        <div className='t'>Marantz</div>
        <div className='vnum'>
          <b data-vol-number>{v.disabled ? '—' : v.mute ? 'MUTE' : volumeWhole(v.value)}</b>
          <small>громкость</small>
        </div>
        <button
          type='button'
          className={cls('stby', standby && 'act', waiting && 'wait')}
          aria-pressed={standby}
          aria-busy={waiting || undefined}
          disabled={v.isError || power === null}
          title={standby ? 'Ресивер в дежурном режиме — включить' : 'Перевести ресивер в STANDBY'}
          onClick={onPower}
        >
          {waiting ? 'ЖДУ…' : 'STANDBY'}
        </button>
      </div>
      <div className='vmid'>
        <div
          className={cls('pill', v.dragging && 'drag', v.disabled && 'dis')}
          role='slider'
          tabIndex={v.disabled ? -1 : 0}
          aria-label='Громкость Marantz'
          aria-orientation='vertical'
          aria-valuemin={0}
          aria-valuemax={v.max}
          aria-valuenow={v.value ?? 0}
          aria-disabled={v.disabled}
          {...v.dragHandlers('y')}
        >
          <div className='fill' style={{ height: `${f * 100}%` }} />
          <div className='knob' style={{ bottom: `calc(${f * 100}% - 3px)` }} />
        </div>
        <DuckBtn v={v} className='vc l' />
        <MuteBtn v={v} className='vc r' />
      </div>
    </div>
  )
}

// ---------- LED ----------
const SENS = ['Low', 'Mid', 'High'] as const
const RAINBOW_LC = '#c084fc'
function LedGroup({ extraOpen, setExtraOpen }: { extraOpen: boolean; setExtraOpen: (v: boolean) => void }) {
  const { data, busy, send } = useLed()
  const { order } = useLedColorOrder()
  const off = !data?.available
  type LedKey = 'light' | 'dark' | 'sens' | 'bright' | 'color'
  const live = (k: string): string | undefined => {
    if (!data) return undefined
    const m: Record<LedKey, string | null | undefined> = {
      light: data.light.state,
      dark: data.darkScene.state,
      sens: data.sensitivity.current,
      bright: data.brightness.value === null ? null : String(data.brightness.value),
      color: data.color.hex?.toLowerCase(),
    }
    return m[k as LedKey] ?? undefined
  }
  const pend = useConfirmPending<string>(live, {
    timeoutMs: 10_000,
    onExpired: (k) => (k === 'light' || k === 'dark' || k === 'sens') && toast.error('Лента не подтвердила команду'),
  })
  const run = (k: LedKey, expected: string, cmd: LedCommand, label: string) => {
    pend.start(k, expected)
    navigator.vibrate?.(10)
    // успех — ответ сервера сразу в кэше ленты (ожидание снимется совпадением); ошибка — тост useLed, ожидание снимается
    void send(cmd, label).then((ok) => ok === false && pend.cancel(k))
  }
  const lightOn = pend.shown('light', live('light')) === 'on'
  const darkOn = pend.shown('dark', live('dark')) === 'on'
  const sens = pend.shown('sens', live('sens'))
  const colorHex = pend.shown('color', live('color')) ?? null
  const custom = colorHex !== null && !LED_COLOR_PRESETS.some((p) => p.hex === colorHex)
  const lc = colorHex && !custom ? (colorHex === '#000000' ? RAINBOW_LC : colorHex) : custom ? colorHex! : RAINBOW_LC
  const [drag, setDrag] = useState<number | null>(null)
  const br = data?.brightness
  const brMin = br?.min ?? 0
  const brMax = br?.max ?? 100
  const brShown = drag ?? (Number(pend.shown('bright', live('bright'))) || br?.value || 0)
  const brFrac = brMax > brMin ? clamp01((brShown - brMin) / (brMax - brMin)) : 0
  const pid = useRef(-1)
  const brAt = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.round((brMin + clamp01((e.clientX - r.left) / r.width) * (brMax - brMin)) / 5) * 5
  }
  const pickRef = useRef<HTMLInputElement>(null)
  const sendRef = useRef(run)
  useEffect(() => {
    sendRef.current = run
  })
  useEffect(() => {
    const el = pickRef.current
    if (!el) return
    const on = () => sendRef.current('color', el.value.toLowerCase(), { action: 'color', value: el.value }, 'Цвет ленты')
    el.addEventListener('change', on)
    return () => el.removeEventListener('change', on)
  }, [])
  const step = (k: 'saturation' | 'segments', by: number) => {
    const s = data?.[k]
    if (!s || s.value === null || busy.has(k)) return
    const v = Math.min(s.max, Math.max(s.min, s.value + by))
    if (v !== s.value) void send({ action: k, value: v }, k === 'saturation' ? 'Насыщенность' : 'Сегменты')
  }
  const colors = order.filter((id) => id !== 'pipette').map((id) => LED_COLOR_PRESETS.find((p) => p.hex === `#${id}`)).filter((p): p is (typeof LED_COLOR_PRESETS)[number] => !!p)
  return (
    <div className={cls('u-led', off && 'dis')} style={{ ['--lc' as string]: lc }}>
      <div className='lbtns'>
        <button
          type='button'
          className={cls('lb2 tog', lightOn ? 'on' : 'off', pend.waiting('light') && 'wait')}
          data-led='light'
          aria-pressed={lightOn}
          disabled={off}
          title={`AbyLight — ${lightOn ? 'включена' : 'выключена'}`}
          onClick={() => run('light', lightOn ? 'off' : 'on', { action: 'light', value: lightOn ? 'off' : 'on' }, 'AbyLight')}
        >
          <span className='ic'>
            <Lightbulb aria-hidden />
          </span>
          <span className='t'>AbyLight</span>
        </button>
        <button
          type='button'
          className={cls('lb2 tog', darkOn ? 'on' : 'off', pend.waiting('dark') && 'wait')}
          data-led='dark'
          aria-pressed={darkOn}
          disabled={off}
          title={`Dark screen — ${darkOn ? 'включён' : 'выключен'}`}
          onClick={() => run('dark', darkOn ? 'off' : 'on', { action: 'dark_scene', value: darkOn ? 'off' : 'on' }, 'Dark screen')}
        >
          <span className='ic'>
            <Moon aria-hidden />
          </span>
          <span className='t'>Dark</span>
        </button>
        {SENS.map((name, i) => {
          const opt = data?.sensitivity.options?.[i]
          const on = opt !== undefined && opt === sens
          return (
            <button
              key={name}
              type='button'
              role='radio'
              aria-checked={on}
              className={cls('lb2 sen', on && 'on', on && pend.waiting('sens') && 'wait')}
              data-led-sens={name.toLowerCase()}
              disabled={off || !opt}
              title={`Чувствительность к музыке: ${name}`}
              onClick={() => opt && run('sens', opt, { action: 'sensitivity', value: opt }, 'Чувствительность')}
            >
              <b>{name[0]}</b>
              <span className='t'>{name}</span>
            </button>
          )
        })}
      </div>
      <div
        className={cls('bright', drag !== null && 'drag', pend.waiting('bright') && 'wait')}
        role='slider'
        tabIndex={off ? -1 : 0}
        aria-label='Яркость ленты'
        aria-valuemin={brMin}
        aria-valuemax={brMax}
        aria-valuenow={brShown}
        aria-disabled={off}
        data-led-bright
        onPointerDown={(e) => {
          if (off) return
          e.preventDefault()
          e.currentTarget.setPointerCapture?.(e.pointerId)
          pid.current = e.pointerId
          setDrag(brAt(e))
        }}
        onPointerMove={(e) => pid.current === e.pointerId && setDrag(brAt(e))}
        onPointerUp={(e) => {
          if (pid.current !== e.pointerId) return
          pid.current = -1
          const v = brAt(e)
          setDrag(null)
          run('bright', String(v), { action: 'brightness', value: v }, 'Яркость')
        }}
        onPointerCancel={() => {
          pid.current = -1
          setDrag(null)
        }}
        onKeyDown={(e) => {
          const by: Record<string, number> = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }
          if (off || !(e.key in by)) return
          e.preventDefault()
          const v = Math.min(brMax, Math.max(brMin, brShown + by[e.key]))
          run('bright', String(v), { action: 'brightness', value: v }, 'Яркость')
        }}
      >
        <div className='fill' style={{ width: `${brFrac * 100}%` }} />
        <div className='lab'>
          <span>☀ яркость</span>
          <b>{brShown}%</b>
        </div>
      </div>
      <div className='cols'>
        {colors.map((p) => (
          <button
            key={p.hex}
            type='button'
            className={cls('cc', colorHex === p.hex && 'on')}
            aria-label={p.label}
            aria-pressed={colorHex === p.hex}
            data-led-color={p.hex}
            disabled={off}
            style={{ background: p.hex, ['--c' as string]: p.hex }}
            onClick={() => run('color', p.hex, { action: 'color', value: p.hex }, 'Цвет ленты')}
          />
        ))}
        <label className={cls('cc rbw', custom && 'on')} title='Свой цвет' style={{ ['--c' as string]: lc }}>
          <input ref={pickRef} type='color' aria-label='Свой цвет ленты' defaultValue={custom ? colorHex! : '#ffffff'} disabled={off} />
          <Pipette aria-hidden />
        </label>
        <button type='button' className='more' aria-expanded={extraOpen} onClick={() => setExtraOpen(!extraOpen)}>
          {extraOpen ? 'ещё ▴' : 'ещё ▾'}
        </button>
      </div>
      {extraOpen && (
        <div className='extra'>
          <div className='mini'>
            <span>Dream</span>
            <div className='ctl'>
              <button type='button' disabled={off || busy.has('activate')} onClick={() => void send({ action: 'activate' }, 'Light and Shadow Dream')} title='Light and Shadow Dream — запустить'>
                ЗАПУСК
              </button>
            </div>
          </div>
          {(['saturation', 'segments'] as const).map((k) => (
            <div className='mini' key={k}>
              <span>{k === 'saturation' ? 'Насыщенность' : 'Сегменты'}</span>
              <div className='ctl'>
                <button type='button' aria-label={`${k === 'saturation' ? 'Насыщенность' : 'Сегменты'} меньше`} disabled={off || busy.has(k)} onClick={() => step(k, k === 'saturation' ? -10 : -1)}>
                  −
                </button>
                <b>
                  {data?.[k].value ?? '—'}
                  {k === 'saturation' && data?.[k].value != null ? '%' : ''}
                </b>
                <button type='button' aria-label={`${k === 'saturation' ? 'Насыщенность' : 'Сегменты'} больше`} disabled={off || busy.has(k)} onClick={() => step(k, k === 'saturation' ? 10 : 1)}>
                  +
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- экран ----------
export function UniversalScreen() {
  const ref = useRef<HTMLDivElement>(null)
  const height = useFitHeight(ref)
  useAutoCollapseSidebar(ref, WIDE_MIN)
  const { isMobile, toggleSidebar } = useSidebar()
  const hidden = useHidden()
  const edit = useLayoutEdit()
  const editing = Boolean(edit?.editing)
  // вышли из правки — экран снова с начала (в правке он выше окна и мог быть прокручен)
  useEffect(() => {
    if (!editing) ref.current?.scrollTo?.({ top: 0 })
  }, [editing, ref])
  const { order, saved, save } = useGroupOrder()

  const data = useUniData()
  const { pad, save: savePad } = usePadSaved()
  const colSave = useColumnSave()
  const [adding, setAdding] = useState<'tv' | 'receiver' | null>(null)
  const [newTile, setNewTile] = useState<{ column: UniColumn; b: UniButton } | null>(null)
  const { looks, save: saveLook } = useButtonLooks('universal')
  const [target, setTarget] = useState<LookTarget | null>(null)
  const [extraOpen, setExtraOpen] = useState(false)

  const { q: receiver, send } = useReceiver()
  const rx = receiver.data
  const tv = useTvStatus()
  const tvPress = useTvPress(tv.data)
  const v = useVolume()

  const tvSet = useMemo(() => uniTileSet(data, pad, 'tv'), [data, pad])
  const rxSet = useMemo(() => uniTileSet(data, pad, 'rx'), [data, pad])
  const tvTiles = tvSet.shown
  const rxTiles = rxSet.shown
  const tileEdit = (set: { hidden: UniTileDef[] }, column: 'tv' | 'receiver'): TileEdit | undefined =>
    editing
      ? {
          hidden: set.hidden,
          onHide: (t) => savePad(padWithHidden(data, pad, t.id, true)),
          onShow: (t) => savePad(padWithHidden(data, pad, t.id, false)),
          onAdd: () => setAdding(column),
        }
      : undefined
  const switches = useMemo(() => (data?.columns.switches.buttons ?? []).filter((b) => b.source === 'switch'), [data])

  // плавающая кнопка меню панели не нужна: на телефоне — «Меню» в группе TV (см. universal-screen.css)
  useLayoutEffect(() => {
    document.documentElement.dataset.uniScreen = ''
    window.dispatchEvent(new Event('resize'))
    return () => {
      delete document.documentElement.dataset.uniScreen
      window.dispatchEvent(new Event('resize'))
    }
  }, [])

  // ожидание подтверждения ресивером (вход, режим, питание)
  const rxPend = useConfirmPending<string>((k) => rxLive(rx, k), { timeoutMs: 12_000, onExpired: () => toast.error('Marantz не подтвердил команду') })
  const [flying, setFlying] = useState<ReadonlySet<string>>(new Set())
  const fly = async (id: string, job: () => Promise<unknown>) => {
    setFlying((s) => new Set([...s, id]))
    try {
      await job()
    } finally {
      setFlying((s) => new Set([...s].filter((x) => x !== id)))
    }
  }
  const pressTv = (t: UniTileDef, label: string) => {
    const b = t.b
    if (!b?.resolved || flying.has(t.id)) return
    navigator.vibrate?.(10)
    const id = b.resolved
    if (b.source === 'tv') return void fly(t.id, () => tvPress(b.id, id))
    void fly(t.id, async () => {
      try {
        await api.post('/smarthome/ha/scene', { entity_id: id })
      } catch (e) {
        toast.error(errText(e, `Не удалось запустить «${label}»`))
      }
    })
  }
  const pressRx = (t: UniTileDef) => {
    if (!t.command || flying.has(t.id)) return
    navigator.vibrate?.(10)
    const exp = rxExpect(t.command, rx)
    if (exp) rxPend.start(exp.key, exp.value)
    const cmd = t.command
    void fly(t.id, async () => {
      const r = await send(cmd)
      if ((!r || !r.accepted) && exp) rxPend.cancel(exp.key)
    })
  }
  const rxWaiting = (t: UniTileDef) => {
    if (flying.has(t.id)) return true
    const exp = rxExpect(t.command, rx)
    return exp ? rxPend.waiting(exp.key) && rxPend.shown(exp.key, undefined) === exp.value : false
  }
  // пока ждём вход/режим — «горит» ожидаемая кнопка
  const rxShown: ReceiverFullState | undefined = rx && {
    ...rx,
    input: rxPend.waiting('input') ? { code: rxPend.shown('input', undefined) ?? null, name: rx.input?.name ?? null } : rx.input,
  }
  // пока ждём ресивер — опрашиваем его чаще (обычный опрос — раз в 10 с)
  const rxWaitingAny = rxPend.waiting('input') || rxPend.waiting('power')
  const refetchRx = receiver.refetch
  useEffect(() => {
    if (!rxWaitingAny) return
    const id = setInterval(() => void refetchRx(), 2000)
    return () => clearInterval(id)
  }, [rxWaitingAny, refetchRx])
  const power = rxPend.shown('power', rx?.power ?? undefined) ?? null
  const togglePower = () => {
    if (!rx?.power || rxPend.waiting('power')) return
    const next = power === 'ON' ? 'STANDBY' : 'ON'
    rxPend.start('power', next)
    void send(next === 'ON' ? 'PWON' : 'PWSTANDBY').then((r) => (!r || !r.accepted) && rxPend.cancel('power'))
  }

  const menuTile = isMobile ? (
    <button type='button' className='u-tile menu' onClick={toggleSidebar} aria-label='Открыть меню панели'>
      <Menu aria-hidden />
      <span>Меню</span>
    </button>
  ) : null

  const group = (g: UniGroup, i: number) => {
    let node: React.ReactNode
    if (g === 'tv') node = <Tiles tiles={tvTiles} looks={looks} isWaiting={(t) => flying.has(t.id)} onPress={pressTv} onEdit={setTarget} menu={editing ? null : menuTile} edit={tileEdit(tvSet, 'tv')} />
    else if (g === 'mz')
      node = (
        <>
          <Tiles tiles={rxTiles} looks={looks} isActive={(t) => rxActive(t, rxShown)} isWaiting={rxWaiting} onPress={pressRx} onEdit={setTarget} edit={tileEdit(rxSet, 'receiver')} />
          {!editing && <VolRow v={v} />}
        </>
      )
    else if (g === 'sw') node = <Switches buttons={switches} />
    else if (g === 'snd') node = <SoundLcd rx={rx && { ...rx, power: (power as ReceiverFullState['power']) ?? rx.power }} error={receiver.isError} level={null} />
    else node = <LedGroup extraOpen={extraOpen} setExtraOpen={setExtraOpen} />
    const inline = g === 'tv' || g === 'mz'
    return (
      <div key={g} className={cls('u-grp', `g-${g}`, editing && 'editing', editing && inline && 'inline')} style={{ order: i }} data-group={g}>
        <div className='u-in' inert={(editing && !inline) || undefined}>
          {node}
        </div>
        {editing && (
          <div className={cls('u-edit', inline && 'bar')}>
            <span>{UNI_GROUP_TITLE[g]}</span>
            <button type='button' aria-label={`Поднять «${UNI_GROUP_TITLE[g]}»`} disabled={i === 0} onClick={() => save(moveGroup(order, g, -1))}>
              <ArrowUp aria-hidden />
            </button>
            <button type='button' aria-label={`Опустить «${UNI_GROUP_TITLE[g]}»`} disabled={i === order.length - 1} onClick={() => save(moveGroup(order, g, 1))}>
              <ArrowDown aria-hidden />
            </button>
          </div>
        )}
      </div>
    )
  }

  const rows = wideRows(order)
  return (
    <div ref={ref} className={cls('uni-app', hidden && 'paused', extraOpen && 'xo', editing && 'editing')} style={{ height: height ?? '100svh' }}>
      <div className='u-main'>
        <div className='u-lay'>
          {rows.map((row, ri) => (
            <div key={row.join('-')} className={cls('u-row', row.includes('snd') && 'grow')} style={{ order: ri }}>
              {row.map((g) => group(g, order.indexOf(g)))}
            </div>
          ))}
          <div className='u-hint' style={{ order: 99 }}>
            долгое нажатие на кнопку — изменить название и цвет
          </div>
        </div>
        <VolColumn v={v} power={power} onPower={togglePower} waiting={rxPend.waiting('power')} />
      </div>
      {editing && (
        <div className='u-editbar'>
          <span>Группы ▲▼ · кнопки: скрыть, «+»</span>
          <button type='button' disabled={!saved} onClick={() => save([])}>
            Сбросить
          </button>
          <button type='button' className='done' onClick={() => edit?.setEditing(false)}>
            Готово
          </button>
        </div>
      )}
      <ButtonLookEditor target={target} onClose={() => setTarget(null)} onSave={(id, patch) => saveLook({ id, ...patch })} />
      {adding && data && (
        <AddDialog
          catalog={data.catalog}
          defaultSource={adding}
          taken={data.columns[adding].buttons}
          onClose={() => setAdding(null)}
          onPick={(b) => {
            setNewTile({ column: adding, b })
            setAdding(null)
          }}
        />
      )}
      {newTile && data && (
        <TileDialog
          b={newTile.b}
          title='Новая кнопка'
          pending={colSave.pending}
          onSave={(b) => {
            colSave.save({ column: newTile.column, buttons: upsertButton(data.columns[newTile.column].buttons.map(stripView), b) })
            toast.success(`Кнопка «${b.label}» добавлена в «${UNI_COLUMN_TITLE[newTile.column]}»`)
            setNewTile(null)
          }}
          onClose={() => setNewTile(null)}
        />
      )}
    </div>
  )
}
