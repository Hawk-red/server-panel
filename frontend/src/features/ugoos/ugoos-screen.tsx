// Экран «UGOOS» (пульт ТВ-приставки UGOOS SK1) — по утверждённому макету владельца «Пульт UGOOS — макет.html» (18.12.2026),
// в едином стиле с SAMSUNG и UNIVERSAL: общий набор components/remote-screen и та же раскладка, что у SAMSUNG
// (классы .tvs-*, samsung-screen.css, useTileFit). Табло Marantz + UGOOS ВКЛ/СОН и приложение на экране (по ADB, с тем же
// опросом статуса, что был); сетка квадратных кнопок 4–7 в ряд; крестовина с OK, слева ⏪ ⏯ ⏩ ⏹, справа ⏮ ⏭ Субтитры Дорожка
// (телефон и iPad вертикально — столбиками по бокам, iPad горизонтально — двумя рядами по 4 под крестовиной); громкость Marantz —
// колонной справа на iPad, строкой в самом низу на телефоне. Строки-подсказки нет.
// Команды — прежние: ключи и приложения бокса через /api/ugoos/key (useUgoosDevice), «Питание TV» — путь Samsung (useTvDevice),
// привязки — «Команды» (/api/ugoos/remote). Питание ждёт подтверждения статуса бокса (lib/confirm-pending.ts).
// Логика без React — lib/ugoos-screen.ts.
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { buttonIcon } from '@/lib/button-icons'
import { resolveLook } from '@/lib/button-looks'
import { useConfirmPending } from '@/lib/confirm-pending'
import { isUgoosRepeatable } from '@/lib/ugoos-pad'
import { UG_DPAD, UG_KEY, ugLayout, ugPlace, ugPower, ugPowerKey, ugWithAdded, ugWithHidden, ugWithShift, UGOOS_SCREEN_PAGE, type UgGroup, type UgKeyDef } from '@/lib/ugoos-screen'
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
import { CommandPicker } from '@/features/receiver/remote-tab'
import { useTvDevice, useUgoosDevice } from '@/features/simple-remote/devices'
import { useTileFit, type FitCols } from '@/features/tv-remote/use-tile-fit'
import { useTvStatus } from '@/features/tv-remote/use-tv'
import { AddDialog } from '@/features/universal/dialogs'
import '@/features/tv-remote/samsung-screen.css'
import { useUgoosStatus } from './use-ugoos'

const WIDE_MIN = 1000
const POWER = 'ug.power'
/** 4–7 в ряд (макет): самый крупный квадрат, при котором всё помещается */
const COLS: FitCols = { wide: [5, 4, 6, 7], mid: [6, 5, 7, 4], phone: [4, 5, 6, 7] }

export function UgoosScreen() {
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

  const q = useUgoosStatus()
  const st = q.data
  const ug = useUgoosDevice()
  const tvStatus = useTvStatus()
  const tv = useTvDevice(tvStatus.data)
  const devOf = (x: UgKeyDef) => (x.device === 'tv' ? tv : ug)
  const { saved: pad, save: savePad } = usePad(UGOOS_SCREEN_PAGE)
  const { looks, save: saveLook } = useButtonLooks(UGOOS_SCREEN_PAGE)
  const [target, setTarget] = useState<LookTarget | null>(null)
  const [adding, setAdding] = useState(false)
  const [configure, setConfigure] = useState(false)
  const [picking, setPicking] = useState<{ device: 'ugoos' | 'tv'; button: string } | null>(null)
  const configuring = editing && configure
  const { q: receiver } = useReceiver()
  const v = useVolume()
  const lay = useMemo(() => ugLayout(pad), [pad])
  useTileFit(ref, lay.groups.keys.length + 1, editing, COLS)

  const cmdOf = (x: Pick<UgKeyDef, 'device' | 'button'>) => (x.device === 'tv' ? tv : ug).cfg?.bindings[x.button] ?? null
  const tile = (x: UgKeyDef): RcTileDef => {
    const look = resolveLook(looks, x.id, { label: x.label, color: x.color, icon: x.icon })
    const cmd = cmdOf(x)
    const cfg = devOf(x).cfg
    return {
      id: x.id,
      label: look.label,
      color: look.color,
      Icon: buttonIcon(look.icon),
      disabled: !configuring && cfg !== undefined && cmd === null,
      repeat: x.device === 'tv' ? isTvRepeatable(cmd) : isUgoosRepeatable(cmd),
      title: cmd === null && cfg ? `${look.label} — команда не назначена` : undefined,
    }
  }

  // питание бокса: «ЖДУ…» до подтверждения статусом (dumpsys power), опрос чаще только на время ожидания
  const power = ugPower(st, q.isError)
  const pend = useConfirmPending<'on' | 'off'>(() => ugPower(st, q.isError) ?? undefined, { timeoutMs: 20_000, onExpired: () => toast.error('UGOOS не подтвердил питание') })
  const waitingPower = pend.waiting('power')
  const refetch = q.refetch
  useEffect(() => {
    if (!waitingPower) return
    const id = setInterval(() => void refetch(), 2000)
    return () => clearInterval(id)
  }, [waitingPower, refetch])

  const press = (t: RcTileDef) => {
    const x = UG_KEY.get(t.id)
    if (x && configuring) return setPicking({ device: x.device, button: x.button })
    const cmd = x ? cmdOf(x) : null
    if (!x || !cmd || t.disabled) return
    if (t.id === POWER) {
      if (waitingPower) return
      if (power) pend.start('power', power === 'on' ? 'off' : 'on')
      return devOf(x).press(x.button, ugPowerKey(cmd, power) ?? cmd)
    }
    devOf(x).press(x.button, cmd)
  }
  const pressKey = (button: string) => {
    if (configuring) return setPicking({ device: 'ugoos', button })
    const cmd = cmdOf({ device: 'ugoos', button })
    if (cmd) ug.press(button, cmd)
  }

  const openEditor = (t: RcTileDef) => {
    const x = UG_KEY.get(t.id)
    if (!x) return
    const cur = resolveLook(looks, x.id, { label: x.label, color: x.color, icon: x.icon })
    setTarget({ id: x.id, def: { label: x.label, color: x.color, icon: x.icon }, current: cur, saved: Boolean(looks?.[x.id]), place: ugPlace(pad, x.id) })
  }
  const editOf = (g: UgGroup): RcTilesEdit | undefined =>
    editing && !configure
      ? {
          hidden: g === 'keys' ? lay.hidden.map(tile) : [],
          onHide: (t) => savePad(ugWithHidden(pad, t.id, true)),
          onShow: (t) => savePad(ugWithHidden(pad, t.id, false)),
          onAdd: g === 'keys' ? () => setAdding(true) : undefined,
        }
      : undefined
  const grid = (g: UgGroup, tail?: React.ReactNode, className?: string) => (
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
  const dpadOff = Object.fromEntries(Object.entries(UG_DPAD).map(([d, b]) => [d, !configuring && ug.cfg !== undefined && cmdOf({ device: 'ugoos', button: b }) === null])) as Partial<Record<DpadDir | 'ok', boolean>>
  const tail = isMobile ? <MenuTile onClick={toggleSidebar} /> : <AddTile onClick={() => setAdding(true)} />
  const pickCfg = picking ? (picking.device === 'tv' ? tv.cfg : ug.cfg) : undefined

  return (
    <div
      ref={ref}
      className={cls('rc-app tvs-app ugs-app', hidden && 'paused', editing && 'editing', configuring && 'configure')}
      style={{ height: height ?? '100svh' }}
      data-ugoos-power={power ?? 'unknown'}
    >
      <div className='tvs-lay'>
        <div className='u-grp g-snd tvs-snd'>
          <SoundLcd
            rx={receiver.data}
            error={receiver.isError}
            level={null}
            extra={
              power && (
                <>
                  <span className={cls('tvst', power === 'off' && 'off')} data-ugoos-state={power}>
                    <i />
                    {power === 'on' ? 'UGOOS ВКЛ' : st?.online ? 'UGOOS СОН' : 'UGOOS НЕТ СВЯЗИ'}
                  </span>
                  {power === 'on' && st?.app && (
                    <span className='app' data-ugoos-app title={st.app.package} key={st.app.package}>
                      {st.app.title}
                    </span>
                  )}
                </>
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
            <RcDpad disabled={dpadOff} onArrow={(d) => pressKey(UG_DPAD[d])} onOk={() => pressKey(UG_DPAD.ok)} />
          </div>
          <div className='tvs-abcd' data-group='side'>
            {grid('side', undefined, 'mcol')}
          </div>
        </div>
        <div className='u-grp g-mz tvs-vol'>
          <VolRow v={v} />
        </div>
        <VolColumn v={v} className='tvs-volc' />
      </div>
      {editing && (
        <div className='u-editbar'>
          <span>{configure ? 'Нажмите кнопку — выбрать её команду' : 'Кнопки: скрыть, «+»; место — долгим нажатием'}</span>
          <button type='button' aria-pressed={configure} className={cls(configure && 'on')} disabled={!ug.cfg} onClick={() => setConfigure((c) => !c)} data-configure>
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
      <ButtonLookEditor target={target} onClose={() => setTarget(null)} onSave={(id, patch) => saveLook({ id, ...patch })} onMove={(id, dx) => savePad(ugWithShift(pad, id, dx))} />
      {picking && pickCfg && (
        <CommandPicker
          button={picking.button}
          cfg={pickCfg}
          onClose={() => setPicking(null)}
          onChoose={(cmd) => {
            const p = picking
            setPicking(null)
            ;(p.device === 'tv' ? tv : ug).save({ button: p.button, command: cmd })
          }}
        />
      )}
      {adding && (
        <AddDialog
          catalog={{ tv: lay.addable.map((x) => ({ command: x.id, title: x.label, group: 'UGOOS' })), receiver: [], scenes: [], switches: [] }}
          sources={['tv']}
          defaultSource='tv'
          taken={[]}
          onClose={() => setAdding(false)}
          onPick={(b) => {
            savePad(ugWithAdded(pad, b.command))
            toast.success(`Кнопка «${b.label}» добавлена`)
            setAdding(false)
          }}
        />
      )}
    </div>
  )
}
