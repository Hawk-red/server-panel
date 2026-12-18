// Экран «SAMSUNG» (пульт телевизора) — по утверждённому макету владельца «Пульт TV (Samsung) — макет.html» (18.12.2026),
// в едином стиле с UNIVERSAL (components/remote-screen): тёмная тема, всё в один экран без прокрутки (useFitHeight),
// раскладка — контейнерными запросами (samsung-screen.css). Сверху — табло Marantz (+ состояние ТВ) и строка громкости,
// ниже — сетка квадратных кнопок (телефон 5, средняя ширина и iPad 6 в ряд), крестовина с OK, плеер и A B C D.
// Команды — прежние: ключи ТВ через /api/tv/key (Home Assistant), питание выключенного ТВ — сцена (useTvPress), привязки
// кнопок — «Настроить пульт» (/api/tv/remote). Питание ждёт подтверждения /api/tv/status (lib/confirm-pending.ts).
// Долгое нажатие на плитку — общий редактор (название, цвет, значок, место); «Изменить раскладку» — скрыть / «+».
// Логика без React — lib/samsung-screen.ts.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { buttonIcon } from '@/lib/button-icons'
import { resolveLook } from '@/lib/button-looks'
import { useConfirmPending } from '@/lib/confirm-pending'
import { fitSquares, SAMSUNG_SCREEN_PAGE, TV_DPAD, TV_KEY, tvLayout, tvPlace, tvPower, tvWithAdded, tvWithHidden, tvWithShift, type TvGroup, type TvKeyDef } from '@/lib/samsung-screen'
import { isTvRepeatable } from '@/lib/tv-pad'
import { useAutoCollapseSidebar } from '@/lib/use-auto-collapse-sidebar'
import { useButtonLooks } from '@/lib/use-button-looks'
import { useFitHeight } from '@/lib/use-fit-height'
import { ButtonLookEditor, type LookTarget } from '@/components/button-look-editor'
import { useLayoutEdit } from '@/components/layout/layout-edit'
import { usePad } from '@/components/pad/pad-page'
import { AddTile, MenuTile, RcDpad, RcTiles, SoundLcd, VolColumn, VolRow, type DpadDir, type RcTileDef, type RcTilesEdit } from '@/components/remote-screen/kit'
import { cls } from '@/components/remote-screen/kit-lib'
import { useHidden, useScreenFlag, useVolume } from '@/components/remote-screen/use-remote-screen'
import { useSidebar } from '@/components/ui/sidebar'
import { useReceiver } from '@/features/receiver/use-receiver'
import { useTvDevice } from '@/features/simple-remote/devices'
import { CommandPicker } from '@/features/receiver/remote-tab'
import { AddDialog } from '@/features/universal/dialogs'
import { useTvStatus } from './use-tv'
import './samsung-screen.css'

/** Ширина экрана, при которой раскладка iPad (кнопки слева, крестовина справа) не мельчит: уже — меню панели сворачивается само */
const WIDE_MIN = 1000
const POWER = 'tv.power'
/** Наименьшая высота крестовины с плеером и A B C D на телефоне и средней ширине: остальное по высоте — сетке кнопок */
const NAV_MIN = { phone: 200, mid: 300 }

/**
 * Сетка кнопок по месту (всё в один экран): сторона квадратной плитки — наибольшая, при которой все n плиток влезают.
 * iPad горизонтально — в свою клетку слева (колонок 3–8, основная 6: 30 кнопок — 6×5, меньше кнопок — плитки крупнее);
 * телефон и средняя ширина — по ширине 5/6 в ряд, но по высоте не больше, чем оставляет крестовине NAV_MIN.
 * В правке не подгоняется (там прокрутка). Пишет --kc (колонок) и --ks (сторона) в .tvs-keys
 */
function useTileFit(ref: React.RefObject<HTMLDivElement | null>, n: number, off: boolean) {
  useLayoutEffect(() => {
    const app = ref.current
    const keys = app?.querySelector<HTMLElement>('.tvs-keys')
    if (!app || !keys) return
    const run = () => {
      const clear = () => (keys.classList.remove('fit'), keys.style.removeProperty('--kc'), keys.style.removeProperty('--ks'))
      if (off) return clear()
      const w = app.clientWidth
      const wide = w >= 1000
      const mid = w >= 560
      const cs = getComputedStyle(keys)
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) * 2
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) * 2
      const gap = mid ? 7 : 5
      let box: { w: number; h: number }
      if (wide) box = { w: keys.offsetWidth - padX, h: keys.offsetHeight - padY }
      else {
        const lay = app.querySelector<HTMLElement>('.tvs-lay')!
        const g = parseFloat(getComputedStyle(lay).rowGap) || 8
        // колонка экрана: табло, кнопки, крестовина, подсказка, громкость строкой (на iPad громкость — колонной справа)
        const shown = ['.tvs-snd', '.tvs-keys', '.tvs-nav', '.tvs-hint', '.tvs-vol'].map((sel) => app.querySelector<HTMLElement>(sel)).filter((el): el is HTMLElement => !!el && el.offsetHeight > 0)
        const other = shown.filter((el) => !el.matches('.tvs-keys, .tvs-nav')).reduce((sum, el) => sum + el.offsetHeight, 0)
        box = { w: keys.offsetWidth - padX, h: lay.clientHeight - other - g * (shown.length - 1) - (mid ? NAV_MIN.mid : NAV_MIN.phone) - padY }
      }
      const fit = fitSquares(box.w, box.h, n, gap, wide ? [6, 5, 7, 4, 8, 3] : mid ? [6, 7, 8] : [5, 6, 7], wide ? 170 : 150)
      if (!fit) return clear()
      keys.classList.add('fit')
      keys.style.setProperty('--kc', String(fit.cols))
      keys.style.setProperty('--ks', `${fit.side}px`)
    }
    run()
    const ro = new ResizeObserver(run)
    ro.observe(app)
    return () => ro.disconnect()
  }, [ref, n, off])
}

export function SamsungScreen() {
  const ref = useRef<HTMLDivElement>(null)
  const height = useFitHeight(ref)
  useAutoCollapseSidebar(ref, WIDE_MIN)
  useScreenFlag()
  const { isMobile, toggleSidebar } = useSidebar()
  const hidden = useHidden()
  const edit = useLayoutEdit()
  const editing = Boolean(edit?.editing)
  useEffect(() => {
    if (!editing) ref.current?.scrollTo?.({ top: 0 })
  }, [editing])

  const tv = useTvStatus()
  const st = tv.data
  const dev = useTvDevice(st)
  const { saved: pad, save: savePad } = usePad(SAMSUNG_SCREEN_PAGE)
  const { looks, save: saveLook } = useButtonLooks(SAMSUNG_SCREEN_PAGE)
  const [target, setTarget] = useState<LookTarget | null>(null)
  const [adding, setAdding] = useState(false)
  // «Команды кнопок» (прежнее «Настроить пульт»): в правке нажатие на кнопку открывает выбор её команды
  const [configure, setConfigure] = useState(false)
  const [picking, setPicking] = useState<string | null>(null)
  const configuring = editing && configure
  const { q: receiver } = useReceiver()
  const v = useVolume()
  const lay = useMemo(() => tvLayout(pad), [pad])
  useTileFit(ref, lay.groups.keys.length + 1, editing)

  const cmdOf = (button: string) => dev.cfg?.bindings[button] ?? null
  const tile = (x: TvKeyDef): RcTileDef => {
    const look = resolveLook(looks, x.id, { label: x.label, color: x.color, icon: x.icon })
    const cmd = cmdOf(x.button)
    return {
      id: x.id,
      label: look.label,
      color: look.color,
      Icon: buttonIcon(look.icon),
      text: x.text,
      disabled: !configuring && dev.cfg !== undefined && cmd === null,
      repeat: isTvRepeatable(cmd),
      title: cmd === null && dev.cfg ? `${look.label} — команда не назначена` : undefined,
    }
  }

  // питание: «ЖДУ…» до подтверждения телевизором (статус через Home Assistant)
  const power = tvPower(st, tv.isError)
  const pend = useConfirmPending<'on' | 'off'>(() => tvPower(st, tv.isError) ?? undefined, {
    timeoutMs: 25_000,
    onExpired: () => toast.error('Телевизор не подтвердил питание'),
  })
  const waitingPower = pend.waiting('power')
  const refetchTv = tv.refetch
  useEffect(() => {
    if (!waitingPower) return
    const id = setInterval(() => void refetchTv(), 2000)
    return () => clearInterval(id)
  }, [waitingPower, refetchTv])

  const press = (t: RcTileDef) => {
    const x = TV_KEY.get(t.id)
    if (x && configuring) return setPicking(x.button)
    const cmd = x ? cmdOf(x.button) : null
    if (!x || !cmd || t.disabled) return
    if (t.id === POWER) {
      if (waitingPower) return
      if (power) pend.start('power', power === 'on' ? 'off' : 'on')
    }
    dev.press(x.button, cmd)
  }
  const pressKey = (button: string) => {
    if (configuring) return setPicking(button)
    const cmd = cmdOf(button)
    if (cmd) dev.press(button, cmd)
  }

  const openEditor = (t: RcTileDef) => {
    const x = TV_KEY.get(t.id)
    if (!x) return
    const cur = resolveLook(looks, x.id, { label: x.label, color: x.color, icon: x.icon })
    setTarget({ id: x.id, def: { label: x.label, color: x.color, icon: x.icon }, current: cur, saved: Boolean(looks?.[x.id]), place: tvPlace(pad, x.id), text: x.text })
  }
  const editOf = (g: TvGroup): RcTilesEdit | undefined =>
    editing && !configure
      ? {
          hidden: g === 'keys' ? lay.hidden.map(tile) : [],
          onHide: (t) => savePad(tvWithHidden(pad, t.id, true)),
          onShow: (t) => savePad(tvWithHidden(pad, t.id, false)),
          onAdd: g === 'keys' ? () => setAdding(true) : undefined,
        }
      : undefined
  const grid = (g: TvGroup, tail?: React.ReactNode, className?: string) => (
    <RcTiles
      tiles={lay.groups[g].map(tile)}
      className={className}
      isWaiting={(t) => t.id === POWER && waitingPower}
      waitText={(t) => (t.id === POWER ? 'ЖДУ…' : undefined)}
      onPress={press}
      onLong={openEditor}
      tail={tail}
      edit={editOf(g)}
    />
  )
  const dpadOff = Object.fromEntries(Object.entries(TV_DPAD).map(([d, b]) => [d, !configuring && dev.cfg !== undefined && cmdOf(b) === null])) as Partial<Record<DpadDir | 'ok', boolean>>
  const tail = isMobile ? <MenuTile onClick={toggleSidebar} /> : <AddTile onClick={() => setAdding(true)} />

  return (
    <div ref={ref} className={cls('rc-app tvs-app', hidden && 'paused', editing && 'editing', configuring && 'configure')} style={{ height: height ?? '100svh' }} data-tv-power={power ?? 'unknown'}>
      <div className='tvs-lay'>
        <div className='u-grp g-snd tvs-snd'>
          <SoundLcd
            rx={receiver.data}
            error={receiver.isError}
            level={null}
            extra={
              power && (
                <span className={cls('tvst', power === 'off' && 'off')} data-tv-state={power}>
                  <i />
                  {power === 'on' ? 'TV ВКЛ' : 'TV ВЫКЛ'}
                </span>
              )
            }
          />
        </div>
        <div className='u-grp g-tv tvs-keys' data-group='keys'>
          {grid('keys', editing ? undefined : tail)}
        </div>
        <div className='u-grp g-tv tvs-nav' data-group='nav'>
          <div className='tvs-play' data-group='play'>
            {grid('play', undefined, 'mcol')}
          </div>
          <div className='tvs-dwrap'>
            <RcDpad disabled={dpadOff} onArrow={(d) => pressKey(TV_DPAD[d])} onOk={() => pressKey(TV_DPAD.ok)} />
          </div>
          <div className='tvs-abcd' data-group='abcd'>
            {grid('abcd', undefined, 'mcol')}
          </div>
        </div>
        <div className='u-hint tvs-hint'>долгое нажатие на кнопку — название, цвет, значок и место</div>
        <div className='u-grp g-mz tvs-vol'>
          <VolRow v={v} />
        </div>
        <VolColumn v={v} className='tvs-volc' />
      </div>
      {editing && (
        <div className='u-editbar'>
          <span>{configure ? 'Нажмите кнопку — выбрать её команду' : 'Кнопки: скрыть, «+»; место — долгим нажатием'}</span>
          <button type='button' aria-pressed={configure} className={cls(configure && 'on')} disabled={!dev.cfg} onClick={() => setConfigure((c) => !c)} data-configure>
            Команды
          </button>
          <button
            type='button'
            className='done'
            onClick={() => {
              setConfigure(false)
              edit?.setEditing(false)
            }}
          >
            Готово
          </button>
        </div>
      )}
      <ButtonLookEditor target={target} onClose={() => setTarget(null)} onSave={(id, patch) => saveLook({ id, ...patch })} onMove={(id, dx) => savePad(tvWithShift(pad, id, dx))} />
      {picking && dev.cfg && (
        <CommandPicker
          button={picking}
          cfg={dev.cfg}
          onClose={() => setPicking(null)}
          onChoose={(cmd) => {
            const b = picking
            setPicking(null)
            dev.save({ button: b, command: cmd })
          }}
        />
      )}
      {adding && (
        <AddDialog
          catalog={{ tv: lay.addable.map((x) => ({ command: x.id, title: x.label, group: 'TV' })), receiver: [], scenes: [], switches: [] }}
          sources={['tv']}
          defaultSource='tv'
          taken={[]}
          onClose={() => setAdding(false)}
          onPick={(b) => {
            savePad(tvWithAdded(pad, b.command))
            toast.success(`Кнопка «${b.label}» добавлена`)
            setAdding(false)
          }}
        />
      )}
    </div>
  )
}
