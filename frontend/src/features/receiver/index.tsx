import { useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Info, Loader2, Menu, Power, Settings2, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { activeInput, activeMode, inputIcon, modeName } from '@/lib/receiver-remote'
import { type Block, SortableBlocks } from '@/components/sortable-blocks'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ReceiverControls } from '@/features/media/receiver-controls'
import { ReceiverSettingsLinks } from '@/features/media/receiver-settings-links'
import { FineTune } from './fine-tune'
import { buzz, useHoldButton } from './use-hold'
import { errInfo, useReceiver } from './use-receiver'

// Смысловые цвета: активное — залитое (белый текст на тёмном фоне ≥ 4,5:1), неактивное — контур
const MODES = [
  { cmd: 'MSMOVIE', label: 'Movie', on: 'bg-blue-700 text-white border-blue-700 dark:bg-blue-600 dark:border-blue-600', off: 'text-blue-700 border-blue-700/40 dark:text-blue-300 dark:border-blue-300/40' },
  { cmd: 'MSMUSIC', label: 'Music', on: 'bg-violet-700 text-white border-violet-700 dark:bg-violet-600 dark:border-violet-600', off: 'text-violet-700 border-violet-700/40 dark:text-violet-300 dark:border-violet-300/40' },
  { cmd: 'MSGAME', label: 'Game', on: 'bg-orange-700 text-white border-orange-700 dark:bg-orange-600 dark:border-orange-600', off: 'text-orange-700 border-orange-700/40 dark:text-orange-300 dark:border-orange-300/40' },
  { cmd: 'MSSTEREO', label: 'Stereo', on: 'bg-pink-700 text-white border-pink-700 dark:bg-pink-600 dark:border-pink-600', off: 'text-pink-700 border-pink-700/40 dark:text-pink-300 dark:border-pink-300/40' },
  { cmd: 'MSMCH STEREO', label: 'Multi Ch Stereo', on: 'bg-cyan-700 text-white border-cyan-700 dark:bg-cyan-600 dark:border-cyan-600', off: 'text-cyan-700 border-cyan-700/40 dark:text-cyan-300 dark:border-cyan-300/40' },
  { cmd: 'MSAUTO', label: 'Auto', on: 'bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-600 dark:border-emerald-600', off: 'text-emerald-700 border-emerald-700/40 dark:text-emerald-300 dark:border-emerald-300/40' },
]
// Direct на панели нет (решение владельца), но ресивер может включить его с родного пульта: заголовок «Режим звука ·
// сейчас Direct» и пометки в «Тонкой настройке звука» остаются

const touch = { touchAction: 'manipulation' } as const

const Title = ({ children, hint }: { children: React.ReactNode; hint?: string }) => (
  <h2 className='text-sm font-medium' title={hint}>
    {children}
  </h2>
)

/** Блоки управления ресивером — содержимое вкладки Marantz. Громкость — вкладка «Volume»; ссылки на веб-интерфейс
 *  вкладка показывает своим свёрнутым блоком в конце, поэтому здесь их можно скрыть (links={false}) */
export function ReceiverSection({ links: withLinks = true }: { links?: boolean } = {}) {
  const { q, pending, send } = useReceiver()
  const st = q.data
  const err = q.isError ? errInfo(q.error) : null
  const on = st?.power === 'ON'
  const standby = st?.power === 'STANDBY'
  const powerLabel = on ? 'Выключить ресивер' : standby ? 'Включить ресивер' : 'Питание ресивера'
  const [lastQuick, setLastQuick] = useState<string | null>(null)
  const [lastMode, setLastMode] = useState<{ cmd: string; modeAtClick: string | null } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const connection = err ? (err.code === 'busy' ? { label: 'занят', cls: 'bg-amber-500' } : { label: 'недоступен', cls: 'bg-red-600' }) : st ? { label: 'на связи', cls: 'bg-emerald-600' } : { label: 'подключаюсь…', cls: 'bg-muted-foreground' }

  const nav = (command: string) => () => void send(command, { quiet: true })
  const holdUp = useHoldButton(nav('MNCUP'))
  const holdDown = useHoldButton(nav('MNCDN'))
  const holdLeft = useHoldButton(nav('MNCLT'))
  const holdRight = useHoldButton(nav('MNCRT'))

  const inputs = st?.inputs ?? []
  const curInput = activeInput(st, inputs)
  const curMode = activeMode(st?.mode ?? null, lastMode)
  const disabled = !on

  // Блоки страницы: порядок по умолчанию — как здесь; сохранённый порядок применяет SortableBlocks (/layout/marantz).
  // Колонки считаются от ширины самой области блоков (container queries), а не окна: до 672 px — одна, до 1024 — две,
  // шире — три. Высоты подобраны парами, чтобы сетка была ровной без пустых ячеек:
  //   3 колонки: «Входы» и «Меню» — по два ряда, между ними «Режим звука» над «Быстрым выбором»; ниже «Звук и
  //   настройки» и «Тонкая настройка звука» на две колонки;
  //   2 колонки: «Входы» | «Режим звука», затем «Меню» (два ряда) | «Быстрый выбор» над «Звуком»; «Тонкая» — на всю ширину.
  // grid-flow-row-dense: после перестановки блоков широкие и высокие блоки не оставляют дыр.
  const dim = cn('transition-opacity', disabled && 'pointer-events-none opacity-50')
  const card = 'h-full gap-3 py-4'
  const body = 'flex flex-1 flex-col gap-3'
  const allBlocks: Block[] = [
    {
      id: 'inputs',
      title: 'Входы',
      className: '@5xl:row-span-2',
      node: (
        <Card className={cn(card, dim)} aria-disabled={disabled} aria-label='Входы'>
          <CardContent className={body}>
            {inputs.length === 0 && on && <p className='text-xs text-muted-foreground'>Список входов недоступен.</p>}
            <div className='grid flex-1 auto-rows-fr grid-cols-2 gap-2'>
              {inputs.map((i) => {
                const active = curInput === i.code
                const busy = pending === `SI${i.code}`
                return (
                  <Button
                    key={i.code}
                    variant={active ? 'default' : 'outline'}
                    className={cn('h-full min-h-11 min-w-0 justify-start gap-1.5 rounded-2xl px-2 text-sm', active && 'bg-sky-700 text-white hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500')}
                    aria-pressed={active}
                    disabled={disabled || pending !== null}
                    onClick={() => {
                      buzz()
                      void send(`SI${i.code}`)
                    }}
                    style={touch}
                  >
                    {busy ? <Loader2 className='animate-spin' /> : <span className='shrink-0 text-lg' aria-hidden>{inputIcon(i.name)}</span>}
                    <span className='truncate'>{i.name}</span>
                  </Button>
                )
              })}
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      id: 'modes',
      title: 'Режимы звука',
      node: (
        <Card className={cn(card, dim)} aria-disabled={disabled}>
          <CardContent className={body}>
            <Title>
              Режим звука
              {st?.mode && <span className='font-normal text-muted-foreground'> · сейчас {modeName(st.mode)}</span>}
            </Title>
            <div className='grid flex-1 auto-rows-fr grid-cols-2 gap-2'>
              {MODES.map((m) => {
                const active = curMode === m.cmd
                return (
                  <Button
                    key={m.cmd}
                    variant='outline'
                    className={cn('h-full min-h-11 whitespace-normal rounded-2xl border-2 text-base leading-tight font-semibold', active ? m.on : m.off)}
                    aria-pressed={active}
                    disabled={disabled || pending !== null}
                    onClick={async () => {
                      buzz()
                      const r = await send(m.cmd)
                      if (r?.accepted) setLastMode({ cmd: m.cmd, modeAtClick: r.state?.mode ?? null })
                    }}
                    style={touch}
                  >
                    {pending === m.cmd ? <Loader2 className='animate-spin' /> : m.label}
                  </Button>
                )
              })}
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      id: 'nav',
      title: 'Меню',
      className: '@2xl:row-span-2',
      node: (
        <Card className={card}>
          <CardContent className={body}>
            <div className='flex items-start justify-between gap-3'>
              {/* Строка статуса ресивера — здесь, рядом с питанием (отдельной строки над блоками нет) */}
              <div className='min-w-0' role='status'>
                <Title>Marantz NR1604</Title>
                <p className='flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground'>
                  <span className={cn('inline-block size-2 rounded-full', connection.cls)} aria-hidden />
                  {connection.label}
                  {standby && ' · выключен'}
                </p>
                {err && <p className='mt-1 text-xs text-destructive'>{err.message}</p>}
              </div>
              <Button
                size='icon'
                aria-label={powerLabel}
                title={powerLabel}
                aria-pressed={on}
                disabled={(!on && !standby) || pending !== null}
                className={cn(
                  'size-12 shrink-0 rounded-full',
                  // зелёная — включён; красная (как активный Mute) — только подтверждённый standby; нет данных — серая
                  on && 'bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
                  standby && 'bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500',
                  !on && !standby && 'bg-muted text-muted-foreground hover:bg-muted/80',
                )}
                onClick={() => {
                  buzz()
                  void send(on ? 'PWSTANDBY' : 'PWON')
                }}
              >
                {pending === 'PWON' || pending === 'PWSTANDBY' ? <Loader2 className='size-6 animate-spin' /> : <Power className='size-6' />}
              </Button>
            </div>
            <div className={cn('flex flex-1 flex-col justify-between gap-3', dim)} aria-disabled={disabled}>
              <div className='flex flex-1 items-center justify-center'>
                <div className='grid size-44 shrink-0 grid-cols-3 grid-rows-3 place-items-center rounded-full border bg-muted/50 p-1'>
                  <span />
                  <Button variant='ghost' className='size-13 rounded-full' aria-label='Вверх' disabled={disabled} {...holdUp} style={touch}>
                    <ChevronUp className='size-7' />
                  </Button>
                  <span />
                  <Button variant='ghost' className='size-13 rounded-full' aria-label='Влево' disabled={disabled} {...holdLeft} style={touch}>
                    <ChevronLeft className='size-7' />
                  </Button>
                  <Button
                    className='size-13 rounded-full text-base font-bold'
                    aria-label='OK'
                    disabled={disabled}
                    onClick={() => {
                      buzz()
                      void send('MNENT', { quiet: true })
                    }}
                    style={touch}
                  >
                    OK
                  </Button>
                  <Button variant='ghost' className='size-13 rounded-full' aria-label='Вправо' disabled={disabled} {...holdRight} style={touch}>
                    <ChevronRight className='size-7' />
                  </Button>
                  <span />
                  <Button variant='ghost' className='size-13 rounded-full' aria-label='Вниз' disabled={disabled} {...holdDown} style={touch}>
                    <ChevronDown className='size-7' />
                  </Button>
                  <span />
                </div>
              </div>
              <div className='grid grid-cols-4 gap-2'>
                {[
                  { label: 'Назад', icon: <Undo2 />, run: () => send('MNRTN', { quiet: true }) },
                  {
                    label: menuOpen ? 'Закрыть' : 'Меню',
                    icon: <Menu />,
                    run: async () => {
                      const r = await send(menuOpen ? 'MNMEN OFF' : 'MNMEN ON', { quiet: true })
                      if (r) setMenuOpen(!menuOpen)
                    },
                  },
                  { label: 'Инфо', icon: <Info />, run: () => send('MNINF', { quiet: true }) },
                  { label: 'Опции', icon: <Settings2 />, run: () => send('MNOPT', { quiet: true }) },
                ].map((b) => (
                  <Button
                    key={b.label}
                    variant='outline'
                    className='h-13 min-w-0 flex-col gap-0.5 rounded-xl px-1 text-[11px]'
                    disabled={disabled}
                    onClick={() => {
                      buzz()
                      void b.run()
                    }}
                    style={touch}
                  >
                    {b.icon} {b.label}
                  </Button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      id: 'quick',
      title: 'Быстрый выбор',
      node: (
        <Card className={cn(card, dim)} aria-disabled={disabled}>
          <CardContent className={body}>
            <Title hint='Ресивер не сообщает, какой быстрый выбор активен — подсвечен последний нажатый'>Быстрый выбор</Title>
            <div className='grid grid-cols-3 gap-2'>
              {[1, 2, 3].map((n) => {
                const cmd = `MSQUICK${n}`
                const active = lastQuick === cmd
                return (
                  <Button
                    key={n}
                    variant={active ? 'default' : 'outline'}
                    className='h-11 rounded-2xl text-base font-semibold'
                    aria-pressed={active}
                    aria-label={`Быстрый выбор ${n}`}
                    disabled={disabled || pending !== null}
                    onClick={async () => {
                      buzz()
                      const r = await send(cmd)
                      if (r?.accepted) setLastQuick(cmd)
                    }}
                    style={touch}
                  >
                    {pending === cmd ? <Loader2 className='animate-spin' /> : n}
                  </Button>
                )
              })}
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      id: 'sound',
      title: 'Звук и настройки',
      node: (
        <Card className={card}>
          <CardContent className={body}>
            <Title>Звук и настройки</Title>
            <div className='flex flex-1 flex-col justify-center'>
              <ReceiverControls online />
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      id: 'fine',
      title: 'Тонкая настройка звука',
      className: 'col-span-full @5xl:col-span-2',
      node: (
        <Card className={cn(card, dim)} aria-disabled={disabled}>
          <CardContent className={body}>
            <Title>Тонкая настройка звука</Title>
            <FineTune st={st} disabled={disabled} />
          </CardContent>
        </Card>
      ),
    },
    {
      id: 'links',
      title: 'Настройки ресивера (ссылки)',
      className: 'col-span-full',
      node: (
        <Card>
          <CardContent>
            <ReceiverSettingsLinks />
          </CardContent>
        </Card>
      ),
    },
  ]
  const blocks = withLinks ? allBlocks : allBlocks.filter((b) => b.id !== 'links')

  return (
    <div className='@container pb-[env(safe-area-inset-bottom)]' style={touch}>
      <SortableBlocks grid stable blocks={blocks} className='grid grid-flow-row-dense grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3' />
    </div>
  )
}
