// Блок «Громкость» с регулятором-протяжкой: состояние берётся из общего запроса ['receiver'], абсолютная громкость уходит
// на POST /receiver/volume (потолок, ограничение роста и лимиты держит сервер), скин хранится в настройке receiver.volumeSkin.
import { useState } from 'react'
import { Check, LayoutGrid } from 'lucide-react'
import { isFillSkin, knobDisabled, volumeWhole } from '@/lib/volume-drag'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { StatusText } from '@/components/status-text'
import { useReceiver } from '../use-receiver'
import { offReason, useVolumeSend, useVolumeSkin } from './use-volume'
import { VolumeCanvas } from './volume-canvas'
import { VolumeKnob, VolumeSkinSwitch } from './volume-knob'
import { cn } from '@/lib/utils'

/** Строка статуса связи с ресивером: «Marantz» слева. У «Крутилки»/«Пульта» (showStatus) — как раньше, число
 *  громкости (volumeWhole) и ONLINE/OFFLINE (StatusText) справа. У fill-«Капсулы» (showStatus=false, см.
 *  VolumeControl) оба переехали внутрь самой капсулы (крупная цифра над ней и статус между угловыми
 *  кнопками, см. volume-knob.tsx) — здесь остаётся только «Marantz» и кнопка «Изменить», чтобы не дублировать.
 *  editButton — кнопка «Изменить» (только у карточки на UNIVERSAL, не у полноэкранной вкладки) */
function MarantzStatusRow({ online, volume, editButton, showStatus = true }: { online: boolean; volume: number | null; editButton?: React.ReactNode; showStatus?: boolean }) {
  return (
    <div className='mt-2 flex items-center justify-between gap-2 shrink-0'>
      <h2 className='text-2xl font-extrabold text-info'>Marantz</h2>
      {showStatus && (
        <span className='text-2xl font-extrabold tabular-nums' aria-live='polite'>
          {volumeWhole(volume)}
        </span>
      )}
      <span className='flex items-center gap-2'>
        {showStatus && <StatusText on={online} onLabel='ONLINE' offLabel='OFFLINE' className='text-2xl' />}
        {editButton}
      </span>
    </div>
  )
}

/** Регулятор громкости: полноразмерный (вкладка «Marantz»), компактный (столбец «Marantz»), полноэкранный
 *  (вкладка «Volume» на телефоне), вписанный в экран (fit — вкладка «Volume» на планшете/десктопе) */
export function VolumeControl({ compact = false, fullScreen = false, sticky = false, fit = false }: { compact?: boolean; fullScreen?: boolean; sticky?: boolean; fit?: boolean }) {
  const { q, send, patch } = useReceiver()
  const st = q.data
  const { skin, setSkin } = useVolumeSkin()
  const push = useVolumeSend()
  const disabled = knobDisabled(st) || q.isError
  // «Живое» значение протяжки — отдельно от подтверждённого st.volume (эхо с сервера пишется в общий кэш
  // ['receiver'] только по финальному значению, см. use-volume.ts, и опрос там раз в 10 с) — иначе цифра в
  // шапке (headerVolume ниже) следовала бы за протяжкой с задержкой вплоть до следующего опроса. VolumeKnob
  // сообщает её синхронно на каждый кадр протяжки и держит ещё HOLD_AFTER_RELEASE_MS после отпускания
  // (volume-knob.tsx), потом сама возвращает null — тогда снова берём подтверждённое st.volume
  const [live, setLive] = useState<number | null>(null)
  // Режим «Изменить» — только у карточки «Громкость» на UNIVERSAL (кнопка в шапке, см. editButton ниже):
  // открывает переключатель вида (Крутилка/Пульт/Капсула), который остальное время скрыт, чтобы не занимать
  // место на видном месте страницы. У compact (дашборд-капсула в столбце «Марантц») переключатель показан
  // всегда без этой кнопки — там он и раньше был открыт. У полноэкранной вкладки «Volume» кнопки нет вовсе —
  // вид там по-прежнему жёстко «Капсула» (editing у неё остаётся false, т.к. кнопку переключения не рисуем)
  const [editing, setEditing] = useState(false)
  const showSkinSwitch = compact || editing
  // Только два состояния индикатора: «подключаюсь» и «ошибка» тоже считаются офлайн — отдельно их не различаем
  const online = !q.isError && st != null
  // fill — у карточки «Громкость» и у полноэкранной вкладки «Volume» (не compact): там у капсулы есть явная
  // высота родителя, и она растягивается на неё целиком, а не на свои фиксированные h-48/h-64
  const fillCapsule = !compact
  // Полноэкранная вкладка «Volume» остаётся жёстко «Капсулой» (там нет кнопки «Изменить», переключатель не
  // открыть); карточка на UNIVERSAL теперь, как и compact, показывает реально выбранный (и сохранённый в
  // receiver.volumeSkin) скин — просто сам переключатель спрятан, пока не нажата «Изменить» (showSkinSwitch)
  // Новые растягиваемые виды («DJ-фейдер», «Лесенка») показываются и здесь; фиксированные — по-прежнему «Капсулой»
  const effectiveSkin = fullScreen && !isFillSkin(skin) ? 'capsule' : skin
  // fill-растяжение на всю высоту родителя умеет только вид «Капсула» (p.fill читает только CapsuleSkin,
  // см. skins.tsx) — у «Крутилки»/«Пульта» свой фиксированный размер, и при fill=true у VolumeKnob пропадает
  // нижний блок с Mute/потолком (его на капсуле заменяют круглые кнопки по углам, см. cornerButtons там же) —
  // без него Mute для этих двух видов был бы недостижим, поэтому fill включаем только пока вид — капсула
  const fill = fillCapsule && isFillSkin(effectiveSkin)
  // Шапка показывает «живое» значение протяжки, пока оно есть (live), иначе — подтверждённое сервером
  // (st.volume). '—' при отсутствии связи — как было в капсуле.
  const headerVolume = disabled ? null : live ?? st?.volume ?? null
  // БАГ (владелец, диагностика см. use-receiver.ts/send): заливка капсулы реагировала на Mute с задержкой
  // ~2 с — не из-за троттлинга в CapsuleSkin (frac = p.mute ? 0 : levelOf(...) там и так считается сразу),
  // а потому что сам проп `mute` менялся только когда send('MUON'/'MUOFF') дождётся ПОДТВЕРЖДЕНИЯ от реального
  // ресивера по telnet (конкретно для Mute это реальный обмен с устройством, не кэш) — неизбежная задержка
  // хардвера, а для громкости уже была точно такая же проблема, решённая через live/onLiveVolume (мгновенный
  // локальный отклик, сервер донагоняет следом). Patch кэша ['receiver'] ДО отправки команды — тот же приём:
  // UI переключается в тот же кадр, а send() следом синхронизирует с реальным состоянием (и откатит, если
  // ресивер в итоге отказал — см. invalidateQueries в catch у send в use-receiver.ts)
  const toggleMute = () => {
    const next = !(st?.mute === true)
    patch((s) => ({ ...s, mute: next }))
    void send(next ? 'MUON' : 'MUOFF')
  }
  const knob = (
    <VolumeKnob
      value={st?.volume ?? null}
      max={st?.maxVolume ?? 60}
      mute={st?.mute === true}
      disabled={disabled}
      reason={offReason(st, q.isError)}
      skin={effectiveSkin}
      onSkin={showSkinSwitch ? (s) => setSkin(s) : undefined}
      onSend={push}
      onLiveVolume={setLive}
      onMute={toggleMute}
      online={online}
      compact={compact}
      fullScreen={fullScreen}
      fill={fill}
    />
  )
  if (compact) return <div data-volume-block='compact'>{knob}</div>
  // Полноэкранная вкладка «Volume» (мобильный) — тот же вид, что у карточки «Громкость» на UNIVERSAL:
  // строка статуса сверху (Marantz слева, online/offline справа) и капсула на весь остальной экран,
  // без переключателя видов, без Mute/потолка и без текста под капсулой (см. showSkinSwitch/fillCapsule выше).
  // Свободную раскладку (VolumeCanvas) сюда не ставим — эксперимент только для карточки на UNIVERSAL
  if (fullScreen) return (
    <div className='flex flex-col h-full min-h-0 gap-2 px-3 py-2' style={{ touchAction: 'manipulation' }}>
      <MarantzStatusRow online={online} volume={headerVolume} showStatus={!fill} />
      <div className='flex-1 min-h-0' data-testid='fullscreen-capsule-wrapper'>{knob}</div>
    </div>
  )
  // Кнопка «Изменить» — та же иконка-кнопка, что у TV/Выключателей/Marantz/LED ленты (Column в
  // universal/index.tsx, LedCard) — переключает editing. У «Крутилки»/«Пульта» это как раньше раскрывает
  // переключатель вида (сохраняется в receiver.volumeSkin). У «Капсулы» (fill) переключает ещё и свободную
  // раскладку (VolumeCanvas ниже) — там кнопка закреплена в углу самой карточки (extra), а не в строке
  // заголовка: при свободном режиме «Marantz» сам становится перетаскиваемым блоком и выходит из этой строки,
  // поэтому кнопке нужно собственное фиксированное место, не зависящее от положения надписи
  const editButton = (extra?: string) => (
    <Button
      type='button'
      size='icon'
      variant='ghost'
      className={cn('size-6 rounded-full border border-border/70 text-muted-foreground hover:bg-muted/50', extra)}
      onClick={() => setEditing((v) => !v)}
      aria-pressed={editing}
      aria-label={editing ? 'Готово — Громкость' : 'Изменить вид регулятора «Громкость»'}
    >
      {editing ? <Check className='size-3.5' /> : <LayoutGrid className='size-3.5' />}
    </Button>
  )
  // Блок 'capsule' свободной раскладки — сама VolumeKnob, но ГОЛАЯ пилюля: Mute/«Заглушить»/ONLINE и крупная
  // цифра раньше были прибиты к ней намертво (cornerButtons в volume-knob.tsx), теперь это отдельные блоки
  // ('mute'/'duck'/'online'/'number' — см. VolumeCanvas), поэтому все четыре showXxx=false, иначе они
  // рисовались бы дважды. Без встроенного переключателя скина (onSkin не передан) — сама VolumeCanvas его
  // не показывает (см. её комментарий в начале файла). capsuleFillWidth=true — пилюля занимает всю
  // ширину/высоту канвы-блока 'capsule' (receiver.volumeLayout: w/h), а не узкую aspect-ratio форму
  const capsuleKnobNode = (
    <VolumeKnob
      value={st?.volume ?? null}
      max={st?.maxVolume ?? 60}
      mute={st?.mute === true}
      disabled={disabled}
      reason={offReason(st, q.isError)}
      skin={effectiveSkin}
      onSend={push}
      onLiveVolume={setLive}
      online={online}
      fill={fill}
      showBigNumber={false}
      showMute={false}
      showDuck={false}
      showOnline={false}
      capsuleFillWidth
    />
  )
  // Один и тот же холст свободной раскладки для обеих обёрток ниже (fit и обычной)
  const canvas = (
    <VolumeCanvas
      editing={editing}
      headerVolume={headerVolume}
      max={st?.maxVolume ?? 60}
      disabled={disabled}
      mute={st?.mute === true}
      online={online}
      power={st?.power ?? null}
      onMute={toggleMute}
      onSend={push}
      knobNode={capsuleKnobNode}
    />
  )
  return (
    // sticky — только карточка «Громкость» на UNIVERSAL (планшет/десктоп, рядом со столбцом TV/Marantz/LED):
    // от md высота Card = видимая высота окна (top-20 карточки совпадает с нижним краем шапки, снизу
    // такой же отступ 1rem), !h-… — чтобы победить h-full, который SortableBlocks навешивает на прямого
    // потомка блока ([&>*]:h-full в components/sortable-blocks.tsx, иначе та же специфичность у обоих
    // правил height и порядок между ними не гарантирован). dvh, а не vh — на планшетных браузерах (Safari)
    // 100vh считает высоту без вычета динамического тулбара, из-за чего карточка оказывалась выше реально
    // видимой области и страница скроллилась целиком (dvh этот запас уже учитывает, как во VolumeTab для
    // телефона). Ширину карточка больше не задаёт сама (раньше было md:w-1/2) — w-full заполняет свою
    // колонку сетки целиком, а узкую колонку ей теперь отводит сама сетка (md:grid-cols-[2fr_1fr] в
    // UniversalTab) — так правый край карточки совпадает с правым краем страницы. relative — только когда
    // есть что в углу закреплять (fill): иначе карточка без изменений (кнопка остаётся в строке заголовка)
    // fit — вкладка «Volume» на планшете/десктопе: карточка вписывается в экран целиком (как object-fit: contain).
    // Высота — вся высота вкладки (её меряет VolumeTab), ширина — из той же пропорции 4/9, что у холста ниже,
    // плюс «рамка» карточки (py-4 = 2rem по высоте, px-3 = 1.5rem по ширине, border 2px). cqh — высота
    // контейнера-вкладки ([container-type:size] в VolumeTab). Раньше здесь была w-full + aspect-[4/9]:
    // на десктопе 1363 px высота холста считалась от ширины (~3000 px) и пульт уезжал за низ экрана
    <Card
      data-volume-block='full'
      className={cn(
        'w-full py-4',
        fill && 'relative',
        sticky && 'md:sticky md:top-20 md:h-[calc(100dvh-6rem)]!',
        fit && 'mx-auto h-full w-[min(100%,calc((100cqh-2rem-2px)*4/9+1.5rem+2px))]',
      )}
    >
      {/* z-20 (не 10 — внутри канвы ничего выше z-10 нет, но запас не повредит) и непрозрачный фон вместо
          /80 — владелец не смог найти эту кнопку на скриншоте среди разросшейся капсулы (та теперь занимает
          почти всю карточку, см. DEFAULT_VOLUME_LAYOUT.capsule): позиционированный элемент с z-index красит
          поверх непозиционированного CardContent независимо от порядка в DOM, так что перекрытия самим
          контентом не было — но полупрозрачная мелкая кнопка на пёстром фоне легко терялась на глаз */}
      {fill && editButton('absolute right-2 top-2 z-20 bg-background shadow-sm')}
      <CardContent className={cn('flex min-w-0 flex-col gap-2 px-3', sticky && 'md:min-h-0 md:flex-1', fit && 'min-h-0 flex-1')}>
        {/* Переключатель вида у растягиваемых видов (Капсула, DJ-фейдер, Лесенка): раньше в этом режиме его не было
            вовсе — с «Капсулы» нельзя было уйти. Показываем только в режиме «Изменить», над холстом */}
        {fill && editing && (
          <div className='pr-8' data-testid='volume-skin-switch'>
            <VolumeSkinSwitch skin={skin} onSkin={setSkin} />
          </div>
        )}
        {fill ? (
          // Этот div заменяет прежние MarantzStatusRow (строка заголовка) + h-80 (капсула) одним холстом:
          // «Marantz», цифра и капсула теперь свои блоки внутри него (receiver.volumeLayout, в процентах
          // от РАЗМЕРА этого холста — см. DEFAULT_VOLUME_LAYOUT в volume-layout.ts).
          // Измерено реально (Playwright, getBoundingClientRect, не на глаз): на 1280×800 (desktop, там
          // форма устраивает владельца) контейнер получается ≈294×670 (аспект W/H≈0.44), и пилюля (94%×78%
          // от него по умолчанию) — ≈0.45 по пикселям. aspect-[3/4] (0.75), который стоял здесь раньше, давал
          // на iPhone (390×844) пилюлю с пиксельным аспектом ≈0.77 — заметно ближе к кругу, чем то, что
          // устраивает на десктопе. aspect-[4/9]≈0.444 — подобран так, чтобы совпасть с РЕАЛЬНО измеренным
          // desktop-аспектом контейнера, а не наугад: тот же процентный layout капсулы даёт тот же пиксельный
          // результат независимо от экрана. На iPad/десктопе (sticky, от md) поведение НЕ меняем — там
          // контейнер и так получается такого порядка аспекта сам (растягивается на высоту sticky-карточки,
          // md:h-auto/flex-1 ниже), жалоб оттуда не было; md:aspect-auto просто отключает aspect-[4/9]
          fit ? (
            // fit: холст той же пропорции 4/9, что и везде (проценты сохранённой раскладки receiver.volumeLayout
            // считаются от размера холста — при той же пропорции блоки остаются на своих местах относительно
            // капсулы, пересохранять ничего не нужно), но вписан в доступный прямоугольник: ширина =
            // min(вся ширина, высота × 4/9) — упор в высоту на десктопе/планшете, в ширину на узком окне
            <div className='flex min-h-0 flex-1 items-center justify-center [container-type:size]'>
              <div data-testid='volume-fit-box' className='aspect-[4/9] w-[min(100cqw,calc(100cqh*4/9))]'>
                {canvas}
              </div>
            </div>
          ) : (
            <div className={cn('aspect-[4/9] w-full min-w-0', sticky && 'md:aspect-auto md:h-auto md:min-h-0 md:flex-1')}>
              {canvas}
            </div>
          )
        ) : (
          <>
            <MarantzStatusRow online={online} volume={headerVolume} editButton={editButton()} showStatus />
            <div className={cn('h-80 w-full min-w-0 flex flex-col items-center justify-center', sticky && 'md:h-auto md:min-h-0 md:flex-1')}>{knob}</div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
