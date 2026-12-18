// Регуляторы Center/Bass экрана MARANTZ (Сабвуфер, Диалоги, Задержка) в трёх стилях макета владельца (18.12.2026):
//   «1» пилюли — как громкость UNIVERSAL: заливка от нуля, белая риска;
//   «2» DJ — прорезь с рисками, металлическая ручка с красной чертой, LED-шкала (горит от нуля, зоны зелёная/жёлтая/красная);
//   «3» ручки — аналоговая ручка с дугой от нуля, тянуть вверх/вниз.
// Вертикально (Сабвуфер, Диалоги; на телефоне и задержка) или горизонтальной полосой (задержка на iPad).
// Правила жестов — общие с прежними видами (fine-skins.tsx): ресиверу — ОДНО значение на жест (при отпускании), одиночный
// тап — с паузой, двойной — к обычному значению, тап по числу — точный ввод; черновик держится до ответа ресивера.
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { fracOf, ledSegments, type FineRange, type FineSkin } from '@/lib/fine-skin'
import { cls } from '@/components/remote-screen/kit-lib'
import { formatLevel } from './fine-tune'
import { bare, useDraft, useKeys, useTrackGesture } from './fine-skins'
import { ValuePicker } from './level-knob'

export type CbLevelProps = {
  id: 'sub' | 'dialog' | 'delay'
  skin: FineSkin
  orientation: 'v' | 'h'
  title: string
  value: number | null
  range: FineRange
  unit: 'дБ' | 'мс'
  usual?: number
  disabled: boolean
  sending: boolean
  note?: string
  onCommit: (v: number) => void
}

const LED_N = 12
/** Дуга ручки: −135° … +135° */
const ang = (f: number) => -135 + f * 270
const pt = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180
  return [50 + Math.sin(a) * r, 50 - Math.cos(a) * r] as const
}
function arcPath(a0: number, a1: number, r: number) {
  const s0 = Math.min(a0, a1)
  const s1 = Math.max(a0, a1)
  if (s1 - s0 < 0.5) return ''
  const [x0, y0] = pt(s0, r)
  const [x1, y1] = pt(s1, r)
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${s1 - s0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}
const TICKS = Array.from({ length: 11 }, (_, i) => -135 + i * 27)

export function CbLevel(p: CbLevelProps) {
  const { shown, draft, move, commit } = useDraft(p.value, p.onCommit)
  const [picking, setPicking] = useState(false)
  const on = !p.disabled && p.value !== null
  const v = p.orientation === 'v'
  const knob = p.skin === '3'
  const gesture = useTrackGesture({ axis: knob || v ? 'y' : 'x', relative: knob, on, range: p.range, shown, usual: p.usual, move, commit })
  const keys = useKeys(on, shown, p.range, commit)
  const zero = fracOf(Math.min(p.range.max, Math.max(p.range.min, 0)), p.range)
  const f = shown === null ? zero : fracOf(shown, p.range)
  const lo = Math.min(zero, f)
  const hi = Math.max(zero, f)
  const pct = (x: number) => `${(x * 100).toFixed(2)}%`

  let inner: React.ReactNode
  if (p.skin === '1') {
    inner = (
      <div className={cls('p1', !v && 'h')}>
        {zero > 0 && <div className='zero' style={v ? { bottom: pct(zero) } : { left: pct(zero) }} />}
        <div className='fill' style={v ? { bottom: pct(lo), height: pct(hi - lo) } : { left: pct(lo), width: pct(hi - lo) }} />
        <div className='knob' style={v ? { bottom: `calc(${pct(f)} - 2.5px)` } : { left: `calc(${pct(f)} - 2.5px)` }} />
      </div>
    )
  } else if (p.skin === '2') {
    const segs = ledSegments(shown, p.range, LED_N)
    inner = (
      <div className={cls('p2', !v && 'h')}>
        <div className='trk'>
          <div className='slot' />
          <div className='cap' style={v ? { bottom: `calc(${pct(f)} - ${(f * 16).toFixed(1)}px)` } : { left: `calc(${pct(f)} - ${(f * 16).toFixed(1)}px)` }} />
        </div>
        <div className='led' aria-hidden>
          {segs.map((s, i) => (
            <i key={i} className={cls(s.zone, s.lit && 'on')} />
          ))}
        </div>
      </div>
    )
  } else {
    const a = ang(f)
    const from = ang(zero)
    inner = (
      <div className='p3'>
        <svg viewBox='0 0 100 100' aria-hidden>
          {TICKS.map((t) => {
            const [x1, y1] = pt(t, 44)
            const [x2, y2] = pt(t, 49)
            return <line key={t} className='tick' x1={x1} y1={y1} x2={x2} y2={y2} />
          })}
          <path className='arc' d={arcPath(from, a, 40)} />
          <circle className='body' cx='50' cy='50' r='34' />
          <line className='ptr' x1='50' y1='50' x2='50' y2='22' transform={`rotate(${a.toFixed(1)} 50 50)`} />
        </svg>
      </div>
    )
  }

  return (
    <div className={cls('cb-ctl', v ? 'v' : 'h', `k-${p.id}`, `s-${p.skin}`, !on && 'dis')} data-cb={p.id} data-value={shown ?? ''}>
      <button type='button' className={cls('nm', draft !== null && 'live')} disabled={!on} onClick={() => setPicking(true)} aria-label={`${p.title}: точное значение`} title={p.note}>
        <span>{p.title}</span>
        <b>{bare(shown, p.unit)}</b>
        <small>{p.sending ? <Loader2 className='spin' aria-hidden /> : p.unit}</small>
      </button>
      <div
        className='w'
        role='slider'
        tabIndex={on ? 0 : -1}
        aria-label={p.title}
        aria-orientation={knob || v ? 'vertical' : 'horizontal'}
        aria-valuemin={p.range.min}
        aria-valuemax={p.range.max}
        aria-valuenow={shown ?? undefined}
        aria-valuetext={formatLevel(shown, p.unit)}
        aria-disabled={!on}
        title={p.usual !== undefined ? `Двойной тап — обычное значение (${formatLevel(p.usual, p.unit)})` : undefined}
        onKeyDown={keys}
        {...gesture}
      >
        {inner}
      </div>
      {picking && <ValuePicker title={p.title} value={shown} range={p.range} unit={p.unit} usual={p.usual} onPick={(x) => commit(x)} onClose={() => setPicking(false)} />}
    </div>
  )
}

/** Переключатель стиля 1 · 2 · 3 в шапке блока Center/Bass */
export function CbSkinSwitch({ skin, onSkin }: { skin: FineSkin; onSkin: (s: FineSkin) => void }) {
  const T: Record<FineSkin, string> = { '1': '1 · пилюли', '2': '2 · DJ', '3': '3 · ручки' }
  return (
    <div className='seg' role='radiogroup' aria-label='Стиль Center/Bass'>
      {(['1', '2', '3'] as FineSkin[]).map((s) => (
        <button key={s} type='button' role='radio' aria-checked={s === skin} className={cls(s === skin && 'on')} data-fine-skin={s} onClick={() => onSkin(s)}>
          {T[s]}
        </button>
      ))}
    </div>
  )
}
