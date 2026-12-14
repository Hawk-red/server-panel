// Режим «Изменить раскладку» вкладок «Пульта» (грузится отдельно, вместе со стилями react-grid-layout).
// Блоки: перетаскивание за полоску с названием (крупная — под палец), размер — уголок справа внизу; на узком экране —
// порядок стрелками. Элементы: перетаскивание внутри блока и в другой блок (на iPad — коротким удержанием, мышью —
// сразу), касание — окно элемента (подпись, цвет, размер, перенос, «Скрыть»). Спрятанные — в лотке «Скрытые», возвращаются
// одним касанием. Меню блока: колонки и высота ряда его сетки, объединение с другим, «Сбросить блок», «Убрать блок».
// Всё сохраняется по отпусканию (onSave получает уже изменённую раскладку). Элементы покачиваются, как в правке меню.
import { useMemo, useRef, useState } from 'react'
import ReactGridLayout, { type Layout, verticalCompactor } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import 'react-resizable/css/styles.css'
import {
  closestCenter,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowUp, Check, ChevronDown, EyeOff, GripVertical, MoreHorizontal, MoveDiagonal2, Plus, RotateCcw } from 'lucide-react'
import {
  addBlock,
  BLOCK_CELL,
  BLOCK_COLS,
  hide,
  ITEM_MAX_H,
  ITEM_MAX_W,
  itemSpan,
  mergeBlocks,
  moveTo,
  PAD_BP_TITLE,
  fitRow,
  PAD_COLS,
  PAD_GAP,
  PAD_MAX_H,
  type PadBp,
  type PadDef,
  type PadItemDef,
  presetOf,
  removeBlock,
  renameBlock,
  resetBlock,
  type ResolvedBlock,
  type ResolvedPad,
  setLook,
  setPlaces,
  setAutoCols,
  setShape,
  SIZE_PRESETS,
  type SizePreset,
  unhide,
  whereIs,
} from '@/lib/pad'
import { useFitHeight } from '@/lib/use-fit-height'
import { SCENE_COLORS, type SceneColor } from '@/lib/smarthome'
import { cn } from '@/lib/utils'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SCENE_BG, SCENE_COLOR_LABEL } from '@/features/smarthome/scene-style'
import { buzz } from '@/features/receiver/use-hold'
import { BlockItems, effectiveSize, type PadBlockAction, type PadPageProps, type PadRender } from './pad-page'

const HIDDEN = 'hidden'
const blkId = (id: string) => `blk:${id}`
const SIZE_TITLE: Record<SizePreset, string> = { S: 'S', M: 'M', L: 'L', ROW: 'Во всю ширину', COL: 'Во всю высоту' }

type Props = {
  def: PadDef
  pad: ResolvedPad
  items: Map<string, PadItemDef>
  bp: PadBp
  width: number
  /** высота ряда страницы (подогнана под экран в PadPage) */
  rowPx: number
  render: PadRender
  renderTools?: PadPageProps['renderTools']
  blockActions?: PadPageProps['blockActions']
  saving: boolean
  onSave: (p: ResolvedPad | null) => void
  onDone: () => void
}

/** Перетаскиваемый элемент: всё содержимое неактивно, касание — окно элемента; покачивается */
function EditItem({ id, index, children, onOpen, title }: { id: string; index: number; children: React.ReactNode; onOpen: () => void; title: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, touchAction: 'manipulation' }}
      className={cn('relative h-full cursor-grab rounded-2xl outline-2 outline-offset-1 outline-info/60 outline-dashed select-none', isDragging && 'opacity-30')}
      data-edit-item={id}
      {...attributes}
      {...listeners}
      role='button'
      aria-label={`Элемент «${title}»: перетащить или открыть настройки`}
      onClick={onOpen}
    >
      <div
        className='pointer-events-none h-full motion-safe:animate-[nav-wiggle_0.26s_ease-in-out_infinite_alternate]'
        style={{ animationDelay: `${-(index % 5) * 0.07}s` }}
        inert
      >
        {children}
      </div>
    </div>
  )
}

/** Тело блока как зона сброса (пустой блок тоже принимает элементы) */
function DropZone({ id, children, className, empty }: { id: string; children: React.ReactNode; className?: string; empty?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: blkId(id) })
  return (
    <div ref={setNodeRef} className={cn('flex flex-col rounded-xl transition-colors', empty && 'min-h-12', isOver && 'bg-info/10', className)}>
      {children}
    </div>
  )
}

function Stepper({ label, value, text, min, max, step = 1, onChange }: { label: string; value: number; text?: string; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <div className='flex items-center justify-between gap-2'>
      <span className='text-sm'>{label}</span>
      <div className='flex items-center gap-1'>
        <Button type='button' size='icon' variant='outline' className='size-10' disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} aria-label={`${label}: меньше`}>
          −
        </Button>
        <span className='w-20 text-center text-sm font-semibold tabular-nums'>{text ?? value}</span>
        <Button type='button' size='icon' variant='outline' className='size-10' disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} aria-label={`${label}: больше`}>
          +
        </Button>
      </div>
    </div>
  )
}

/** Окно элемента: подпись, цвет, размер, перенос в блок, «Скрыть» */
function ItemDialog({ item, pad, onChange, onClose }: { item: PadItemDef; pad: ResolvedPad; onChange: (p: ResolvedPad) => void; onClose: () => void }) {
  const look = pad.look[item.id] ?? {}
  const size = effectiveSize(pad, item)
  const [label, setLabel] = useState(look.label ?? '')
  const where = whereIs(pad, item.id)
  const block = pad.blocks.find((b) => b.id === where)
  const preset = presetOf(size)
  const apply = (p: ResolvedPad) => onChange(p)
  const saveLabel = () => {
    if ((look.label ?? '') !== label.trim()) apply(setLook(pad, item.id, { label: label.trim() }))
  }
  return (
    <Dialog open onOpenChange={(o) => !o && (saveLabel(), onClose())}>
      <DialogContent className='max-h-[90dvh] overflow-y-auto sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>{look.label || item.title}</DialogTitle>
        </DialogHeader>
        <div className='space-y-4'>
          {item.canLabel !== false && (
            <div className='space-y-1.5'>
              <Label htmlFor='pad-label'>Подпись</Label>
              <Input id='pad-label' value={label} maxLength={40} placeholder={item.title} onChange={(e) => setLabel(e.target.value)} onBlur={saveLabel} />
              <p className='text-xs text-muted-foreground'>Пусто — подпись по умолчанию. Команда кнопки не меняется.</p>
            </div>
          )}
          {item.canColor !== false && (
            <div className='space-y-1.5'>
              <Label>Цвет</Label>
              <div className='flex flex-wrap gap-2' role='radiogroup' aria-label='Цвет'>
                <button
                  type='button'
                  role='radio'
                  aria-checked={!look.color}
                  onClick={() => apply(setLook(pad, item.id, { ...look, color: undefined, label: look.label ?? '' }))}
                  className={cn('h-9 rounded-full border px-3 text-xs', !look.color && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')}
                >
                  Как было
                </button>
                {SCENE_COLORS.map((c: SceneColor) => (
                  <button
                    key={c}
                    type='button'
                    role='radio'
                    aria-checked={look.color === c}
                    aria-label={SCENE_COLOR_LABEL[c]}
                    title={SCENE_COLOR_LABEL[c]}
                    onClick={() => apply(setLook(pad, item.id, { color: c }))}
                    className={cn('flex size-9 items-center justify-center rounded-full text-white', SCENE_BG[c], look.color === c && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')}
                  >
                    {look.color === c && <Check className='size-4' />}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className='space-y-2'>
            <Label>Размер</Label>
            <div className='flex flex-wrap gap-2'>
              {(Object.keys(SIZE_PRESETS) as SizePreset[]).map((k) => (
                <Button key={k} type='button' size='sm' variant={preset === k ? 'default' : 'outline'} className='h-10 min-w-12' onClick={() => apply(setLook(pad, item.id, { size: { ...SIZE_PRESETS[k] } }))}>
                  {SIZE_TITLE[k]}
                </Button>
              ))}
            </div>
            <Stepper
              label='Ширина, ячеек'
              value={size.w === 0 ? ITEM_MAX_W + 1 : size.w}
              text={size.w === 0 ? 'вся' : String(size.w)}
              min={1}
              max={ITEM_MAX_W + 1}
              onChange={(v) => apply(setLook(pad, item.id, { size: { w: v > ITEM_MAX_W ? 0 : v, h: size.h } }))}
            />
            <Stepper
              label='Высота, рядов'
              value={size.h === 0 ? ITEM_MAX_H + 1 : size.h}
              text={size.h === 0 ? 'вся' : String(size.h)}
              min={1}
              max={ITEM_MAX_H + 1}
              onChange={(v) => apply(setLook(pad, item.id, { size: { w: size.w || 1, h: v > ITEM_MAX_H ? 0 : v } }))}
            />
            {block && <p className='text-xs text-muted-foreground'>Сетка блока «{block.title}»: {block.square && !block.fixed ? 'колонки — автоматически' : `${block.cols} колонок`}{block.square ? '' : `, ряд ${block.cell} px`}.</p>}
          </div>
          <div className='space-y-1.5'>
            <Label>Блок</Label>
            <div className='flex flex-wrap gap-2'>
              {pad.blocks
                .filter((b) => !b.widget)
                .map((b) => (
                  <Button key={b.id} type='button' size='sm' variant={b.id === where ? 'default' : 'outline'} className='h-10' onClick={() => apply(moveTo(pad, item.id, b.id))}>
                    {b.title}
                  </Button>
                ))}
            </div>
          </div>
        </div>
        <DialogFooter className='gap-2 sm:justify-between'>
          <Button type='button' variant='outline' className='h-11' onClick={() => apply(setLook(pad, item.id, null))}>
            <RotateCcw /> Вид по умолчанию
          </Button>
          <Button
            type='button'
            variant='outline'
            className='h-11'
            onClick={() => {
              apply(hide(pad, item.id))
              onClose()
            }}
          >
            <EyeOff /> Скрыть
          </Button>
          <Button type='button' className='h-11' onClick={() => (saveLabel(), onClose())}>
            Готово
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const stop = { onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(), onMouseDown: (e: React.SyntheticEvent) => e.stopPropagation(), onTouchStart: (e: React.SyntheticEvent) => e.stopPropagation() }

/** Название блока прямо в шапке правки: касание — поле ввода; Enter или уход с поля — сохранить; пусто — название по
 *  умолчанию. Нажатие в поле не начинает перетаскивание блока (за шапку тащится только вне поля). */
function TitleInput({ block, fallback, onRename }: { block: ResolvedBlock; fallback: string; onRename: (v: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  const done = () => {
    if (text === null) return
    const v = text.trim() || fallback
    setText(null)
    if (v !== block.title) onRename(v)
  }
  return (
    <input
      value={text ?? block.title}
      maxLength={40}
      aria-label={`Название блока «${block.title}»`}
      title='Коснитесь, чтобы переименовать; пусто — название по умолчанию'
      data-block-title={block.id}
      onFocus={(e) => (setText(block.title), e.currentTarget.select())}
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setText(null)
          const el = e.currentTarget
          requestAnimationFrame(() => el.blur())
        }
      }}
      {...stop}
      className='h-9 min-w-0 flex-1 cursor-text rounded-lg border border-dashed border-info/40 bg-transparent px-2 text-sm font-semibold outline-none hover:border-info focus:border-solid focus:border-ring focus:bg-background'
    />
  )
}

function NameDialog({ title, initial, onSave, onClose }: { title: string; initial: string; onSave: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(initial)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className='sm:max-w-sm'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (v.trim()) onSave(v.trim())
          }}
          className='space-y-4'
        >
          <Input autoFocus value={v} maxLength={40} onChange={(e) => setV(e.target.value)} aria-label='Название блока' />
          <DialogFooter>
            <Button type='submit' className='h-11' disabled={!v.trim()}>
              Сохранить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Меню блока (⋯): сетка элементов, объединение, сброс, удаление пустого, действия страницы */
function BlockMenu({ block, pad, def, extra, onChange, onRename }: { block: ResolvedBlock; pad: ResolvedPad; def: PadDef; extra: PadBlockAction[]; onChange: (p: ResolvedPad) => void; onRename: () => void }) {
  const others = pad.blocks.filter((b) => b.id !== block.id && !b.widget)
  const keep = (e: Event) => e.preventDefault()
  // у квадратного блока без ручной сетки колонок число подбирается само — «больше/меньше» считаем от того, что на экране
  const auto = Boolean(block.square && !block.fixed)
  const shown = () => Number((document.querySelector(`[data-edit-block="${block.id}"] [data-cols]`) as HTMLElement | null)?.dataset.cols) || block.cols
  const cols = auto ? null : block.cols
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type='button' size='icon' variant='ghost' className='size-10 shrink-0' aria-label={`Меню блока «${block.title}»`} onPointerDown={(e) => e.stopPropagation()}>
          <MoreHorizontal className='size-5' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-64'>
        <DropdownMenuLabel>{block.title}</DropdownMenuLabel>
        {extra.map((a) => (
          <DropdownMenuItem key={a.label} onSelect={() => a.onSelect(block.id)}>
            <Plus /> {a.label}
          </DropdownMenuItem>
        ))}
        {!block.widget && (
          <>
            <DropdownMenuItem onSelect={onRename}>Переименовать…</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={keep} className='justify-between' disabled={cols !== null && cols <= BLOCK_COLS.min} onClick={() => onChange(setShape(pad, block.id, { cols: (cols ?? shown()) - 1 }))}>
              Колонок меньше <span className='text-muted-foreground'>{cols ?? 'авто'}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={keep} className='justify-between' disabled={cols !== null && cols >= BLOCK_COLS.max} onClick={() => onChange(setShape(pad, block.id, { cols: (cols ?? shown()) + 1 }))}>
              Колонок больше <span className='text-muted-foreground'>{cols ?? 'авто'}</span>
            </DropdownMenuItem>
            {block.square ? (
              <>
                {block.fixed && (
                  <DropdownMenuItem onSelect={keep} onClick={() => onChange(setAutoCols(pad, block.id))}>
                    Колонки — автоматически
                  </DropdownMenuItem>
                )}
                <DropdownMenuLabel className='text-xs font-normal text-muted-foreground'>
                  {auto ? 'Квадратные кнопки: колонки и размер подбираются сами под блок — тяните уголок' : 'Квадратные кнопки: размер — числом колонок и уголком блока'}
                </DropdownMenuLabel>
              </>
            ) : (
              <>
            <DropdownMenuItem onSelect={keep} className='justify-between' disabled={block.cell <= BLOCK_CELL.min} onClick={() => onChange(setShape(pad, block.id, { cell: block.cell - BLOCK_CELL.step }))}>
              Ряд ниже <span className='text-muted-foreground'>{block.cell} px</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={keep} className='justify-between' disabled={block.cell >= BLOCK_CELL.max} onClick={() => onChange(setShape(pad, block.id, { cell: block.cell + BLOCK_CELL.step }))}>
              Ряд выше <span className='text-muted-foreground'>{block.cell} px</span>
            </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            {others.length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>Объединить с…</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {others.map((o) => (
                    <DropdownMenuItem key={o.id} onSelect={() => onChange(mergeBlocks(pad, block.id, o.id))}>
                      все элементы → «{o.title}»
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
          </>
        )}
        {def.blocks.some((d) => d.id === block.id) && (
          <DropdownMenuItem onSelect={() => onChange(resetBlock(pad, def, block.id))}>
            <RotateCcw /> Сбросить блок
          </DropdownMenuItem>
        )}
        {!block.widget && (
          <DropdownMenuItem variant='destructive' onSelect={() => onChange(removeBlock(pad, block.id))}>
            Убрать блок{block.items.length ? ' (элементы — в «Скрытые»)' : ''}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function PadEditor({ def, pad, items, bp, width, rowPx, render, renderTools, blockActions, saving, onSave, onDone }: Props) {
  const [draft, setDraft] = useState(pad)
  const [dragging, setDragging] = useState<string | null>(null)
  // откуда взяли элемент: блок, куда он переехал при перетаскивании (другой), подсвечивается как приёмник
  const [dragFrom, setDragFrom] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [naming, setNaming] = useState<{ id: string | null } | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  // новая раскладка с сервера (после сохранения или с другого устройства) — в черновик, но не во время перетаскивания
  const [seen, setSeen] = useState(pad)
  if (seen !== pad && !dragging) {
    setSeen(pad)
    setDraft(pad)
  }
  const commit = (p: ResolvedPad) => {
    setDraft(p)
    onSave(p)
  }
  const narrow = bp === 'narrow'
  // Сетка в режиме правки — тоже в экран: высота ряда по месту, оставшемуся под тулбаром и лотком «Скрытые»
  // (иначе уголок нижних блоков, например капсулы, уезжал под край экрана и до него надо было листать)
  const gridRef = useRef<HTMLDivElement>(null)
  const editH = useFitHeight(gridRef)
  const rowsTotal = narrow ? 0 : draft[bp as 'wide' | 'mid'].reduce((m, p) => Math.max(m, p.y + p.h), 0)
  const editRow = editH && !narrow ? Math.min(rowPx, fitRow(editH, rowsTotal)) : rowPx

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const collision: CollisionDetection = (args) => {
    const within = pointerWithin(args)
    return within.length ? within : closestCenter(args)
  }
  const containerOf = (id: string, p: ResolvedPad): string | null => (id.startsWith('blk:') ? id.slice(4) : whereIs(p, id))

  const onDragStart = (e: DragStartEvent) => {
    setDragging(String(e.active.id))
    setDragFrom(whereIs(draft, String(e.active.id)))
    buzz()
  }
  const onDragOver = (e: DragOverEvent) => {
    if (!e.over) return
    const id = String(e.active.id)
    const from = containerOf(id, draft)
    const to = containerOf(String(e.over.id), draft)
    if (!from || !to || from === to) return
    if (to === HIDDEN) return setDraft(hide(draft, id))
    const target = draft.blocks.find((b) => b.id === to)
    if (!target || target.widget) return
    const overIdx = target.items.indexOf(String(e.over.id))
    setDraft(moveTo(draft, id, to, overIdx < 0 ? Infinity : overIdx))
  }
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null)
    const id = String(e.active.id)
    let next = draft
    const over = e.over ? String(e.over.id) : null
    const c = containerOf(id, draft)
    if (over && c && c !== HIDDEN && containerOf(over, draft) === c) {
      const b = draft.blocks.find((x) => x.id === c) as ResolvedBlock
      const a = b.items.indexOf(id)
      const o = b.items.indexOf(over)
      if (a >= 0 && o >= 0 && a !== o) next = { ...draft, blocks: draft.blocks.map((x) => (x.id === c ? { ...x, items: arrayMove(x.items, a, o) } : x)) }
    }
    if (JSON.stringify(next) !== JSON.stringify(pad)) commit(next)
    else setDraft(next)
  }

  const titleOf = (id: string) => draft.look[id]?.label || items.get(id)?.title || id

  const blockBody = (b: ResolvedBlock) => {
    if (b.widget) {
      const w = items.get(b.items[0] ?? '')
      return <div className='pointer-events-none h-full min-h-24' inert>{w ? render(w, { span: { w: 0, h: 0 }, editing: true, narrow }) : null}</div>
    }
    return (
      <SortableContext items={b.items} strategy={rectSortingStrategy}>
        <DropZone id={b.id} empty={b.items.length === 0} className={narrow ? undefined : 'h-full'}>
          <BlockItems
            block={b}
            pad={draft}
            items={items}
            render={render}
            editing
            narrow={narrow}
            wrap={(id, node, _span, i) => (
              <EditItem id={id} index={i} title={titleOf(id)} onOpen={() => setOpen(id)}>
                {node}
              </EditItem>
            )}
          />
          {b.items.length === 0 && <p className='p-3 text-center text-xs text-muted-foreground'>Пустой блок — перетащите сюда элементы</p>}
        </DropZone>
      </SortableContext>
    )
  }

  const header = (b: ResolvedBlock, handle: boolean, extra?: React.ReactNode) => (
    <div className={cn('flex h-12 shrink-0 items-center gap-1 rounded-t-2xl bg-info/10 ps-2 select-none', handle && 'pad-drag cursor-grab touch-none active:cursor-grabbing')}>
      {handle && <GripVertical className='size-6 shrink-0 text-info' aria-hidden />}
      <TitleInput block={b} fallback={def.blocks.find((x) => x.id === b.id)?.title ?? b.title} onRename={(v) => commit(renameBlock(draft, b.id, v))} />
      {renderTools?.(b)}
      {extra}
      <BlockMenu block={b} pad={draft} def={def} extra={blockActions?.(b) ?? []} onChange={commit} onRename={() => setNaming({ id: b.id })} />
    </div>
  )

  const blockCard = (b: ResolvedBlock, handle: boolean, extra?: React.ReactNode) => (
    <div
      data-edit-block={b.id}
      data-drop-target={dragging && b.id !== dragFrom && b.items.includes(dragging) ? '' : undefined}
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-2xl border-2 border-dashed border-info/60 bg-card transition-shadow',
        dragging && b.id !== dragFrom && b.items.includes(dragging) && 'border-solid border-info bg-info/10 ring-4 ring-info/50',
      )}
    >
      {header(b, handle, extra)}
      <div className='flex min-h-0 flex-1 flex-col overflow-hidden p-2'>{blockBody(b)}</div>
    </div>
  )

  const layout: Layout = useMemo(
    () => (narrow ? [] : draft[bp as 'wide' | 'mid'].map((p) => ({ i: p.id, x: p.x, y: p.y, w: p.w, h: p.h, minW: 1, minH: 2, maxH: PAD_MAX_H }))),
    [draft, bp, narrow],
  )
  const commitPlaces = (l: Layout) => commit(setPlaces(draft, bp, l.map((i) => ({ id: i.i, x: i.x, y: i.y, w: i.w, h: i.h }))))
  const moveNarrow = (id: string, by: number) => {
    const order = [...draft.narrow]
    const i = order.indexOf(id)
    const j = i + by
    if (i < 0 || j < 0 || j >= order.length) return
    commit(setPlaces(draft, 'narrow', arrayMove(order, i, j)))
  }

  const openItem = open ? items.get(open) : undefined
  const active = dragging ? items.get(dragging) : undefined
  const activeBlock = dragging ? draft.blocks.find((b) => b.items.includes(dragging)) : undefined

  return (
    <div data-pad-editing>
      <div className='sticky top-0 z-30 -mx-1 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-info/50 bg-background/95 px-3 py-2 text-sm shadow-sm backdrop-blur'>
        <span className='me-auto min-w-0'>
          <b>Изменить раскладку</b> · {PAD_BP_TITLE[bp]}
          {!narrow && ` (${PAD_COLS[bp as 'wide' | 'mid']} колонок)`}
          <span className='hidden text-muted-foreground lg:inline'> — блок за полоску, размер — уголок; элемент — удержать и перетащить, касание — настройки</span>
          {saving && <span className='ms-2 text-muted-foreground'>сохраняю…</span>}
        </span>
        <Button type='button' variant='outline' className='h-10 rounded-full' onClick={() => setNaming({ id: null })}>
          <Plus /> Новый блок
        </Button>
        <Button type='button' variant='outline' className='h-10 rounded-full' onClick={() => setConfirmReset(true)}>
          <RotateCcw /> Сбросить страницу
        </Button>
        <Button type='button' className='h-10 rounded-full px-5' onClick={onDone}>
          Готово
        </Button>
      </div>

      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => (setDragging(null), setDraft(pad))}>
        <HiddenTray pad={draft} titleOf={titleOf} onReturn={(id) => commit(unhide(draft, def, id))} />

        {narrow ? (
          <div className='flex flex-col gap-3'>
            {draft.narrow.map((id, i) => {
              const b = draft.blocks.find((x) => x.id === id)
              if (!b) return null
              return (
                <div key={id} className={cn(b.widget && 'h-72')}>
                  {blockCard(
                    b,
                    false,
                    <>
                      <Button type='button' size='icon' variant='ghost' className='size-10' disabled={i === 0} onClick={() => moveNarrow(id, -1)} aria-label={`Блок «${b.title}» выше`}>
                        <ArrowUp className='size-5' />
                      </Button>
                      <Button type='button' size='icon' variant='ghost' className='size-10' disabled={i === draft.narrow.length - 1} onClick={() => moveNarrow(id, 1)} aria-label={`Блок «${b.title}» ниже`}>
                        <ArrowDown className='size-5' />
                      </Button>
                    </>,
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <div ref={gridRef} className='[&_.react-grid-placeholder]:rounded-2xl [&_.react-grid-placeholder]:!bg-info/40'>
            <ReactGridLayout
              width={width}
              layout={layout}
              gridConfig={{ cols: PAD_COLS[bp as 'wide' | 'mid'], rowHeight: editRow, margin: [PAD_GAP, PAD_GAP], containerPadding: [0, 0] }}
              dragConfig={{ enabled: !dragging, handle: '.pad-drag', threshold: 4 }}
              resizeConfig={{
                enabled: !dragging,
                handles: ['se'],
                handleComponent: (axis, ref) => (
                  <span
                    ref={ref as React.Ref<HTMLSpanElement>}
                    className={`react-resizable-handle react-resizable-handle-${axis} !right-0 !bottom-0 z-20 !flex !size-11 cursor-se-resize touch-none items-end justify-end rounded-tl-xl !bg-none p-1.5 !opacity-100 !transform-none`}
                    aria-label='Изменить размер блока'
                  >
                    <MoveDiagonal2 className='size-6 text-info drop-shadow' aria-hidden />
                  </span>
                ),
              }}
              compactor={verticalCompactor}
              onDragStop={commitPlaces}
              onResizeStop={commitPlaces}
            >
              {layout.map((l) => {
                const b = draft.blocks.find((x) => x.id === l.i) as ResolvedBlock
                return <div key={l.i}>{blockCard(b, true)}</div>
              })}
            </ReactGridLayout>
          </div>
        )}

        <DragOverlay dropAnimation={null}>
          {active && activeBlock ? (
            <div className='rotate-2 opacity-90 shadow-2xl' style={{ width: 120, height: Math.max(48, activeBlock.cell) }}>
              {render(active, { span: itemSpan(effectiveSize(draft, active), activeBlock.cols), label: draft.look[active.id]?.label, color: draft.look[active.id]?.color, editing: true, narrow })}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {openItem && <ItemDialog item={openItem} pad={draft} onChange={commit} onClose={() => setOpen(null)} />}
      {naming && (
        <NameDialog
          title={naming.id ? 'Название блока' : 'Новый блок'}
          initial={naming.id ? (draft.blocks.find((b) => b.id === naming.id)?.title ?? '') : ''}
          onClose={() => setNaming(null)}
          onSave={(v) => {
            commit(naming.id ? renameBlock(draft, naming.id, v) : addBlock(draft, v).pad)
            setNaming(null)
          }}
        />
      )}
      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Сбросить всю страницу?</AlertDialogTitle>
            <AlertDialogDescription>Блоки, элементы, подписи, цвета и размеры вернутся к раскладке по умолчанию на всех экранах. Команды кнопок не меняются.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => onSave(null)}>Сбросить</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** Лоток «Скрытые»: касание возвращает элемент в его блок; сюда же можно перетащить элемент, чтобы спрятать */
function HiddenTray({ pad, titleOf, onReturn }: { pad: ResolvedPad; titleOf: (id: string) => string; onReturn: (id: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: blkId(HIDDEN) })
  const [open, setOpen] = useState(true)
  return (
    <div ref={setNodeRef} data-hidden-tray className={cn('mb-3 rounded-2xl border border-dashed px-3 py-2 transition-colors', isOver && 'border-info bg-info/10')}>
      <button type='button' className='flex w-full items-center gap-2 text-sm font-semibold' onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <EyeOff className='size-4 text-muted-foreground' aria-hidden />
        Скрытые <span className='text-muted-foreground'>({pad.hidden.length})</span>
        <span className='ms-auto text-xs font-normal text-muted-foreground'>сюда можно перетащить, касание — вернуть</span>
        <ChevronDown className={cn('size-4 transition-transform', !open && '-rotate-90')} aria-hidden />
      </button>
      {open && (
        <SortableContext items={[]} strategy={rectSortingStrategy}>
          <div className='mt-2 flex flex-wrap gap-2'>
            {pad.hidden.length === 0 && <span className='text-xs text-muted-foreground'>Пусто</span>}
            {pad.hidden.map((id) => (
              <button key={id} type='button' data-hidden-item={id} className='h-10 rounded-full border bg-muted/50 px-4 text-sm hover:bg-muted' onClick={() => onReturn(id)} aria-label={`Вернуть «${titleOf(id)}»`}>
                + {titleOf(id)}
              </button>
            ))}
          </div>
        </SortableContext>
      )}
    </div>
  )
}
