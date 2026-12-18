// Экран «MARANTZ» — по макету владельца «Пульт MARANTZ — макет.html» (18.12.2026) с его правками: в едином стиле с UNIVERSAL
// и SAMSUNG (components/remote-screen), всё в один экран без прокрутки. Раскладка — контейнерными запросами (marantz-screen.css),
// размер плиток подбирается по месту (useMzFit).
//   iPad горизонтально: табло во всю ширину слева от громкости; слева входы, режимы и большой Center/Bass до низа; по центру —
//     маленькая навигация 3×3, под ней Dynamic EQ · Дополнительно · Тембр и Выборы 1–3, внизу Задержка; справа — колонна громкости;
//   iPad вертикально: то же одной колонкой слева от громкости;
//   телефон: табло, входы, режимы, навигация 3×3 со столбиком Выборов, Center/Bass (Саб · Диалоги · Задержка), полоса
//     Dyn EQ · Доп · Тембр · Меню, громкость строкой в самом низу.
// Команды — прежние (useReceiver: SI…, MS…, MSQUICK…, MN…, PWON/PWSTANDBY; уровни и звук — POST /receiver/<ключ>).
// Порядок и «Скрытые» — pad.marantz (lib/marantz-screen.ts), название/цвет/значок — /api/button-looks/marantz.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Info, Menu, Power, Settings, SlidersHorizontal, Undo2, AudioLines, Waves, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { buttonIcon } from '@/lib/button-icons'
import { resolveLook, sceneHex } from '@/lib/button-looks'
import { useConfirmPending } from '@/lib/confirm-pending'
import { inputLook } from '@/lib/marantz-inputs'
import { DB_RANGE, delayRange, largestFit, lcdLevels, MAIN_MODES, modeHex, mzGroupOf, mzLayout, mzPlace, mzResolved, mzWithHidden, mzWithShift, USUAL, type MzGroup } from '@/lib/marantz-screen'
import { activeInput, type ReceiverFullState } from '@/lib/receiver-remote'
import { isModeActive, MODE_TILES } from '@/lib/receiver-modes'
import type { UniData } from '@/lib/universal-pad'
import { useAutoCollapseSidebar } from '@/lib/use-auto-collapse-sidebar'
import { useButtonLooks } from '@/lib/use-button-looks'
import { useFitHeight } from '@/lib/use-fit-height'
import { useLongPress } from '@/lib/use-long-press'
import { ButtonLookEditor, type LookTarget } from '@/components/button-look-editor'
import { useLayoutEdit } from '@/components/layout/layout-edit'
import { usePad } from '@/components/pad/pad-page'
import { RcSwitch, RcTiles, SoundLcd, VolColumn, VolRow, type RcTileDef, type RcTilesEdit } from '@/components/remote-screen/kit'
import { cls } from '@/components/remote-screen/kit-lib'
import { useHidden, useScreenFlag, useVolume } from '@/components/remote-screen/use-remote-screen'
import { useSidebar } from '@/components/ui/sidebar'
import { SCENE_ICON } from '@/features/smarthome/scene-style'
import { AddDialog } from '@/features/universal/dialogs'
import { CbLevel, CbSkinSwitch } from './cb-levels'
import { useFineSkin } from './fine-skins'
import { Advanced, inputItemId, MARANTZ_PAD_PAGE, marantzDef, modeItemId, quickDiff, quickLines, ToneAsk, useSet, type QuickSnap } from './marantz-pad'
import { buzz, useHoldButton } from './use-hold'
import { errInfo, useReceiver } from './use-receiver'
import './marantz-screen.css'

type State = ReceiverFullState & { quick?: Record<string, QuickSnap> }
/** Наименьшая высота Center/Bass: телефон / iPad вертикально / iPad горизонтально — остальное по высоте отдаётся плиткам */
const CB_MIN = { phone: 210, mid: 300, wide: 250 }
/** телефон: Center/Bass не ниже трети экрана — освободившееся от навигации и подсказки место отдаётся ему (правка владельца) */
const CB_PHONE_SHARE = 0.29
const QUICK_COLOR = '#ffc43d'

/**
 * Всё в один экран: телефон — высота плиток входов/режимов --h (навигация на треть ниже, --nh), iPad — сторона квадрата --s
 * (навигация вдвое меньше макета, --n); берётся наибольшая, при которой ничего не вылезает и Center/Bass не ниже CB_MIN.
 * В правке не подгоняется (там прокрутка).
 */
function useMzFit(ref: React.RefObject<HTMLDivElement | null>, off: boolean, deps: unknown[]) {
  useLayoutEffect(() => {
    const app = ref.current
    if (!app) return
    const run = () => {
      const cb = app.querySelector<HTMLElement>('.mz-cb')
      for (const v of ['--h', '--nh', '--s', '--n']) app.style.removeProperty(v)
      if (off || !cb) return
      const w = app.clientWidth
      const mode = w >= 1000 ? 'wide' : w >= 560 ? 'mid' : 'phone'
      const min = mode === 'phone' ? Math.max(CB_MIN.phone, Math.round(app.clientHeight * CB_PHONE_SHARE)) : CB_MIN[mode]
      const ok = () => app.scrollHeight <= app.clientHeight + 1 && app.scrollWidth <= app.clientWidth + 1 && cb.offsetHeight >= min
      if (mode === 'phone') {
        const set = (h: number) => (app.style.setProperty('--h', `${h}px`), app.style.setProperty('--nh', `${Math.max(32, Math.round(h * 0.67))}px`))
        set(largestFit(42, 72, (h) => (set(h), ok())))
      } else {
        const set = (s: number) => (app.style.setProperty('--s', `${s}px`), app.style.setProperty('--n', `${Math.max(40, Math.round(s * 0.6))}px`))
        set(largestFit(60, 150, (s) => (set(s), ok())))
      }
    }
    run()
    let w = app.clientWidth
    let h = app.clientHeight
    const ro = new ResizeObserver(() => {
      if (app.clientWidth === w && app.clientHeight === h) return
      w = app.clientWidth
      h = app.clientHeight
      run()
    })
    ro.observe(app)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, off, ...deps])
}

/** Кнопка навигации 3×3: стрелки — с автоповтором при удержании, остальные — нажатие */
function NavKey({ label, Icon, text, kind, disabled, onPress, repeat }: { label: string; Icon?: LucideIcon; text?: string; kind: 'ar' | 'cn' | 'ok'; disabled: boolean; onPress: () => void; repeat?: boolean }) {
  const hold = useHoldButton(onPress)
  return (
    <button
      type='button'
      className={cls('k', kind)}
      aria-label={label}
      title={label}
      disabled={disabled}
      data-nav={label}
      {...(repeat ? hold : { onClick: () => (buzz(), onPress()) })}
    >
      {Icon ? <Icon aria-hidden /> : text}
    </button>
  )
}

/** Быстрый выбор ★N: звезда с номером и подпись владельца; что включится — в подсказке */
function QuickBtn({ t, n, snap, last, busy, disabled, onPress, onLong }: { t: RcTileDef; n: number; snap?: QuickSnap; last: boolean; busy: boolean; disabled: boolean; onPress: () => void; onLong: () => void }) {
  const lp = useLongPress(onPress, onLong)
  const lines = quickLines(snap)
  const Icon = t.Icon
  return (
    <button
      type='button'
      className={cls('fv', last && 'act', lp.pressed && 'pr', busy && 'wait')}
      data-tile={t.id}
      data-quick={n}
      disabled={disabled}
      aria-pressed={last || undefined}
      aria-label={t.label}
      style={{ '--c': t.color } as React.CSSProperties}
      title={`${t.label}${lines.length ? ` — включит: ${lines.join(', ')}` : ' — ещё не нажимали'}. Ресивер не сообщает, какой выбран — подсвечен последний нажатый · долгое нажатие — изменить кнопку`}
      {...lp.handlers}
    >
      <span className='st'>{Icon ? <Icon aria-hidden /> : n}</span>
      <b>{busy ? 'ЖДУ…' : t.label}</b>
    </button>
  )
}

export function MarantzScreen() {
  const ref = useRef<HTMLDivElement>(null)
  const height = useFitHeight(ref)
  useAutoCollapseSidebar(ref, 1000)
  useScreenFlag()
  const { isMobile, toggleSidebar } = useSidebar()
  const hidden = useHidden()
  const edit = useLayoutEdit()
  const editing = Boolean(edit?.editing)
  useEffect(() => {
    if (!editing) ref.current?.scrollTo?.({ top: 0 })
  }, [editing])

  const qc = useQueryClient()
  const { q, pending, send } = useReceiver()
  const st = q.data as State | undefined
  const set = useSet()
  const on = st?.power === 'ON'
  const v = useVolume()
  const fine = useFineSkin()
  const [adv, setAdv] = useState(false)
  const [askTone, setAskTone] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [lastQuick, setLastQuick] = useState<number | null>(null)
  const [target, setTarget] = useState<LookTarget | null>(null)
  const [adding, setAdding] = useState<MzGroup | null>(null)

  const inputs = useMemo(() => st?.inputs ?? [], [st?.inputs])
  const inputKey = inputs.map((i) => i.code).join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- описание меняется только при смене списка входов
  const def = useMemo(() => marantzDef(inputs), [inputKey])
  const { saved: pad, save: savePadRaw } = usePad(MARANTZ_PAD_PAGE)
  // до ответа ресивера список входов пуст — раскладку не сохраняем, иначе входы пропали бы из неё
  const savePad = (p: Parameters<typeof savePadRaw>[0]) => (inputs.length ? savePadRaw(p) : toast.error('Ресивер ещё не ответил — раскладку изменить нельзя'))
  const lay = useMemo(() => mzLayout(mzResolved(def, pad)), [def, pad])
  const { looks, save: saveLook } = useButtonLooks(MARANTZ_PAD_PAGE)
  const uni = useQuery({ queryKey: ['universal-remote'], queryFn: async () => (await api.get<UniData>('/universal/remote')).data, staleTime: 60_000 })
  const uniButtons = useMemo(() => (uni.data ? [...uni.data.columns.receiver.buttons, ...uni.data.columns.tv.buttons] : []), [uni.data])
  const curInput = activeInput(st, inputs)

  // ---------- плитки: исходный вид + вид владельца ----------
  type Item = { id: string; def: { label: string; color: string; icon?: string }; Icon: LucideIcon | null; outline?: boolean; title?: string; cmd: string }
  const items = useMemo(() => {
    const m = new Map<string, Item>()
    for (const i of inputs) {
      const look = inputLook(i, uniButtons)
      m.set(inputItemId(i.code), { id: inputItemId(i.code), def: { label: i.name, color: sceneHex(look.color) ?? '#475569' }, Icon: SCENE_ICON[look.icon] ?? null, title: `Вход ${i.name}`, cmd: `SI${i.code}` })
    }
    for (const t of MODE_TILES)
      m.set(modeItemId(t.cmd), { id: modeItemId(t.cmd), def: { label: t.label, color: modeHex(t.cmd) }, Icon: null, outline: true, title: `${t.note ? `${t.note} ` : ''}${t.label} (${t.cmd})${t.hint ? ` — ${t.hint}` : ''}`, cmd: t.cmd })
    for (const n of [1, 2, 3]) m.set(`q.${n}`, { id: `q.${n}`, def: { label: `Выбор ${n}`, color: QUICK_COLOR }, Icon: null, cmd: `MSQUICK${n}` })
    return m
  }, [inputs, uniButtons])
  const tile = (id: string): RcTileDef | null => {
    const it = items.get(id)
    if (!it) return null
    const look = resolveLook(looks, id, it.def)
    return { id, label: look.label, color: look.color, Icon: buttonIcon(look.icon) ?? it.Icon, outline: it.outline, disabled: !on, title: it.title ? `${it.title} · долгое нажатие — изменить кнопку` : undefined }
  }
  const tiles = (ids: string[]) => ids.map(tile).filter((t): t is RcTileDef => t !== null)
  const defaultHidden = useMemo(() => new Set(def.hidden ?? []), [def])
  const hiddenOf = (g: MzGroup) => lay.hidden.filter((id) => mzGroupOf(id) === g && items.has(id))

  // ---------- питание: «ЖДУ…» до подтверждения ресивером ----------
  const pend = useConfirmPending<string>((k) => (k === 'power' ? (st?.power ?? undefined) : undefined), { timeoutMs: 12_000, onExpired: () => toast.error('Marantz не подтвердил питание') })
  const power = pend.shown('power', st?.power ?? undefined) ?? null
  const powerWait = pend.waiting('power')
  const pressPower = () => {
    if (!st?.power || powerWait) return
    const next = st.power === 'ON' ? 'STANDBY' : 'ON'
    pend.start('power', next)
    buzz()
    void send(next === 'ON' ? 'PWON' : 'PWSTANDBY', { quiet: true }).then((r) => (!r || !r.accepted) && pend.cancel('power'))
  }

  const press = (t: RcTileDef) => {
    const it = items.get(t.id)
    if (!it || !on) return
    if (t.id.startsWith('q.')) return void pressQuick(Number(t.id.slice(2)))
    void send(it.cmd)
  }
  const pressQuick = async (n: number) => {
    const before: Partial<QuickSnap> = { mode: st?.mode, dialog: st?.dialog, sub: st?.sub, tone: st?.tone, bass: st?.bass, treble: st?.treble }
    const r = await send(`MSQUICK${n}`)
    if (!r?.accepted) return
    setLastQuick(n)
    // сервер через ~1,5 с сам перечитывает ресивер и запоминает снимок; забираем его и показываем, что изменилось
    setTimeout(async () => {
      await qc.invalidateQueries({ queryKey: ['receiver'] })
      const s = qc.getQueryData(['receiver']) as State | undefined
      const after = s?.quick?.[n] ?? s
      if (!after) return
      const d = quickDiff(before, after as Partial<QuickSnap>)
      toast.info(`★${n}: ${d.length ? d.join(', ') : 'ничего не изменилось'}`)
    }, 2200)
  }
  const openEditor = (t: RcTileDef) => {
    const it = items.get(t.id)
    if (!it) return
    setTarget({ id: t.id, def: it.def, current: resolveLook(looks, t.id, it.def), saved: Boolean(looks?.[t.id]), place: mzPlace(def, pad, t.id), Icon: buttonIcon(resolveLook(looks, t.id, it.def).icon) ?? it.Icon })
  }
  const editOf = (g: MzGroup): RcTilesEdit | undefined =>
    editing
      ? {
          hidden: tiles(hiddenOf(g).filter((id) => !defaultHidden.has(id))),
          onHide: (t) => savePad(mzWithHidden(def, pad, t.id, true)),
          onShow: (t) => savePad(mzWithHidden(def, pad, t.id, false)),
          onAdd: hiddenOf(g).length ? () => setAdding(g) : undefined,
        }
      : undefined

  // ---------- звук ----------
  const toneTap = () => {
    if (!on || st?.tone == null) return
    buzz()
    if (st.tone === 'ON') return void set.mutate({ key: 'tone', value: 'OFF' })
    if (st.dynEq === 'ON') return setAskTone(true)
    set.mutate({ key: 'tone', value: 'ON' })
  }
  const quiet = (c: string) => void send(c, { quiet: true })
  const level = (key: 'sub' | 'dialog' | 'delay', orientation: 'v' | 'h') => (
    <CbLevel
      key={key}
      id={key}
      skin={fine.skin}
      orientation={orientation}
      title={key === 'sub' ? 'Сабвуфер' : key === 'dialog' ? 'Диалоги' : 'Задержка'}
      value={st?.[key] ?? null}
      range={key === 'delay' ? delayRange(st?.lipSync) : DB_RANGE}
      unit={key === 'delay' ? 'мс' : 'дБ'}
      usual={USUAL[key]}
      disabled={!on}
      sending={set.isPending && set.variables?.key === key}
      note={key === 'delay' ? (st?.lipSync ? 'Auto Lip Sync: не больше 100 мс' : `для входа «${st?.input?.name ?? '—'}»`) : key === 'dialog' ? 'Dialog Level: уровень центрального канала, где голоса' : 'Subwoofer Level'}
      onCommit={(x) => set.mutate({ key, value: String(x) })}
    />
  )

  useMzFit(ref, editing, [lay, fine.skin, Boolean(st), height])

  const quickTiles = tiles(lay.groups.quick)
  const quick = (cls2?: string) => (
    <div className={cls('mz-quick', cls2)} data-group='quick'>
      {editing ? (
        <RcTiles tiles={quickTiles} onPress={() => {}} onLong={() => {}} edit={editOf('quick')} />
      ) : (
        quickTiles.map((t) => {
          const n = Number(t.id.slice(2))
          return <QuickBtn key={t.id} t={t} n={n} snap={st?.quick?.[n]} last={lastQuick === n} busy={pending === `MSQUICK${n}`} disabled={!on} onPress={() => press(t)} onLong={() => openEditor(t)} />
        })
      )}
    </div>
  )
  const nav = (
    <div className='mz-nav' data-group='nav'>
      <NavKey label='Инфо' Icon={Info} kind='cn' disabled={!on} onPress={() => quiet('MNINF')} />
      <NavKey label='Вверх' Icon={ChevronUp} kind='ar' disabled={!on} repeat onPress={() => quiet('MNCUP')} />
      <NavKey label='Назад' Icon={Undo2} kind='cn' disabled={!on} onPress={() => quiet('MNRTN')} />
      <NavKey label='Влево' Icon={ChevronLeft} kind='ar' disabled={!on} repeat onPress={() => quiet('MNCLT')} />
      <NavKey label='OK' text='OK' kind='ok' disabled={!on} onPress={() => quiet('MNENT')} />
      <NavKey label='Вправо' Icon={ChevronRight} kind='ar' disabled={!on} repeat onPress={() => quiet('MNCRT')} />
      <NavKey label='Меню (Опции)' Icon={Menu} kind='cn' disabled={!on} onPress={() => quiet('MNOPT')} />
      <NavKey label='Вниз' Icon={ChevronDown} kind='ar' disabled={!on} repeat onPress={() => quiet('MNCDN')} />
      <NavKey
        label={menuOpen ? 'Закрыть настройки' : 'Настройки (Setup)'}
        Icon={Settings}
        kind='cn'
        disabled={!on}
        onPress={async () => {
          const r = await send(menuOpen ? 'MNMEN OFF' : 'MNMEN ON', { quiet: true })
          if (r) setMenuOpen(!menuOpen)
        }}
      />
    </div>
  )
  const dynEq = st?.dynEq
  const tone = st?.tone
  const sets = (
    <div className='mz-sets' data-group='sound'>
      <button type='button' className={cls('tn', dynEq === 'ON' && 'on')} aria-pressed={dynEq == null ? undefined : dynEq === 'ON'} disabled={!on || dynEq == null} data-snd='dyneq' onClick={() => (buzz(), set.mutate({ key: 'dynEq', value: dynEq === 'ON' ? 'OFF' : 'ON' }))}>
        <AudioLines aria-hidden />
        <span className='full'>Dynamic EQ</span>
        <span className='short'>Dyn EQ</span>
        <small>{dynEq == null ? '—' : dynEq === 'ON' ? 'ВКЛ' : 'ВЫКЛ'}</small>
      </button>
      <button type='button' className='tn' data-snd='adv' onClick={() => (buzz(), setAdv(true))}>
        <SlidersHorizontal aria-hidden />
        <span className='full'>Дополнительно</span>
        <span className='short'>Доп</span>
        <small>Dyn Vol · M-DAX · Ref</small>
      </button>
      <button
        type='button'
        className={cls('tn', tone === 'ON' && 'on', tone !== 'ON' && dynEq === 'ON' && 'off2')}
        aria-pressed={tone == null ? undefined : tone === 'ON'}
        disabled={!on || tone == null}
        data-snd='tone'
        title='Тембр (Tone Control): басы и высокие. По мануалу NR1604 при включённом Dynamic EQ регулировка тембра недоступна'
        onClick={toneTap}
      >
        <Waves aria-hidden />
        <span>Тембр</span>
        <small>{tone == null ? '—' : tone === 'ON' ? 'ВКЛ' : dynEq === 'ON' ? 'выкл · Dyn EQ' : 'ВЫКЛ'}</small>
      </button>
      {isMobile && (
        <button type='button' className='tn menu' onClick={toggleSidebar} aria-label='Открыть меню панели' data-snd='menu'>
          <Menu aria-hidden />
          <span>Меню</span>
        </button>
      )}
    </div>
  )
  const lv = lcdLevels(st)
  const err = q.isError ? errInfo(q.error) : null

  return (
    <div
      ref={ref}
      className={cls('rc-app mz-app', hidden && 'paused', editing && 'editing')}
      style={{ height: height ?? '100svh' }}
      data-skin={fine.skin}
      data-power={power ?? 'unknown'}
      title={err ? err.message : undefined}
    >
      <svg width='0' height='0' style={{ position: 'absolute' }} aria-hidden>
        <defs>
          <radialGradient id='mz-knob' cx='40%' cy='32%' r='75%'>
            <stop offset='0' stopColor='#5a5f6a' />
            <stop offset='.55' stopColor='#23262d' />
            <stop offset='1' stopColor='#0c0d10' />
          </radialGradient>
        </defs>
      </svg>
      <div className='mz-lay'>
        <div className='u-grp g-snd mz-snd'>
          <SoundLcd
            rx={st && { ...st, power: (power as ReceiverFullState['power']) ?? st.power }}
            error={q.isError}
            level={null}
            extra={
              (lv.levels || lv.delay) && (
                <>
                  {lv.levels && <span data-lcd='levels'>{lv.levels}</span>}
                  {lv.delay && <span data-lcd='delay'>{lv.delay}</span>}
                </>
              )
            }
          />
        </div>
        <div className='mz-left'>
          <div className='u-grp g-in mz-inp' data-group='inputs'>
            <RcTiles
              tiles={tiles(lay.groups.inputs)}
              isActive={(t) => items.get(t.id)?.cmd === `SI${curInput}`}
              isWaiting={(t) => pending === items.get(t.id)?.cmd}
              onPress={press}
              onLong={openEditor}
              edit={editOf('inputs')}
              tail={
                !editing && (
                  <RcSwitch
                    className='mz-pw'
                    state={power === 'ON' ? 'on' : power ? 'off' : null}
                    waiting={powerWait}
                    label='Ресивер'
                    Icon={Power}
                    onText='ВКЛ'
                    offText='STANDBY'
                    disabled={!st?.power}
                    data-power-tile
                    title={power === 'ON' ? 'Ресивер включён — перевести в STANDBY' : 'Ресивер в STANDBY — включить'}
                    onClick={pressPower}
                  />
                )
              }
            />
          </div>
          <div className='u-grp g-mz mz-mod' data-group='modes'>
            <RcTiles tiles={tiles(lay.groups.modes)} isActive={(t) => isModeActive(st?.mode, items.get(t.id)?.cmd ?? '')} isWaiting={(t) => pending === items.get(t.id)?.cmd} onPress={press} onLong={openEditor} edit={editOf('modes')} />
          </div>
          <div className='u-grp g-mz mz-navg'>
            {nav}
            {quick('side')}
          </div>
          <div className='u-grp g-cb mz-cb' data-group='cb'>
            <div className='cbh'>
              <span className='t'>CENTER / BASS</span>
              <CbSkinSwitch skin={fine.skin} onSkin={fine.setSkin} />
            </div>
            <div className='ctls'>
              {level('sub', 'v')}
              {level('dialog', 'v')}
              <div className='mz-del-phone'>{level('delay', 'v')}</div>
            </div>
          </div>
          <div className='u-grp g-set mz-setg'>{sets}</div>
        </div>
        <div className='mz-mid'>
          <div className='u-grp g-mz mz-navw'>{nav}</div>
          <div className='u-grp g-set mz-setw'>
            {sets}
            {quick('row')}
          </div>
          <div className='u-grp g-cb mz-del'>{level('delay', 'h')}</div>
        </div>
        <VolColumn v={v} className='mz-vol' />
        <div className='u-grp g-mz mz-vrow'>
          <VolRow v={v} />
        </div>
      </div>
      {editing && (
        <div className='u-editbar'>
          <span>Входы, режимы, выборы: скрыть, «+»; название, цвет, значок и место — долгим нажатием</span>
          <button type='button' className='done' onClick={() => edit?.setEditing(false)}>
            Готово
          </button>
        </div>
      )}
      <ButtonLookEditor target={target} onClose={() => setTarget(null)} onSave={(id, patch) => saveLook({ id, ...patch })} onMove={(id, dx) => savePad(mzWithShift(def, pad, id, dx))} />
      {adding && (
        <AddDialog
          catalog={{ tv: hiddenOf(adding).map((id) => ({ command: id, title: tile(id)?.label ?? id, group: adding === 'modes' ? (MAIN_MODES.includes(items.get(id)?.cmd ?? '') ? 'Основные режимы' : 'Режимы NR1604') : adding === 'inputs' ? 'Входы' : 'Быстрые выборы' })), receiver: [], scenes: [], switches: [] }}
          sources={['tv']}
          defaultSource='tv'
          taken={[]}
          onClose={() => setAdding(null)}
          onPick={(b) => {
            savePad(mzWithHidden(def, pad, b.command, false))
            toast.success(`Кнопка «${b.label}» добавлена`)
            setAdding(null)
          }}
        />
      )}
      <Advanced st={st} open={adv} onOpenChange={setAdv} />
      <ToneAsk open={askTone} onOpenChange={setAskTone} set={set} />
    </div>
  )
}
