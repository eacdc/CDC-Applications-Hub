import { useEffect, useState, type InputHTMLAttributes } from 'react'

/**
 * Sizes in mm, cm or inches. The order keeps each size in its usual unit (job dimension in mm,
 * block size in cm, rule length in inches, area in sq inches), so the PO, the register and the
 * tentative value are the same whatever unit was picked: a unit picker only changes what is shown
 * and typed next to it, and goes back to the usual unit on the next order.
 */
export const LENGTHS = ['mm', 'cm', 'in'] as const
export const AREAS = ['sq mm', 'sq cm', 'sq in'] as const
export type Unit = (typeof LENGTHS)[number] | (typeof AREAS)[number]

const MM: Record<Unit, number> = { mm: 1, cm: 10, in: 25.4, 'sq mm': 1, 'sq cm': 100, 'sq in': 645.16 }
/** Decimals shown, and kept when a size typed in another unit is saved in this one. */
const DECIMALS: Record<Unit, number> = { mm: 1, cm: 2, in: 2, 'sq mm': 0, 'sq cm': 2, 'sq in': 2 }
const LABEL: Record<Unit, string> = { mm: 'mm', cm: 'cm', in: 'inch', 'sq mm': 'sq mm', 'sq cm': 'sq cm', 'sq in': 'sq inch' }
export const unitLabel = (u: Unit) => LABEL[u]

const round = (v: number, u: Unit) => {
  const p = 10 ** DECIMALS[u]
  return Math.round(v * p) / p
}
/** A number in unit `from` shown in unit `to`; '' when blank, as typed when not a number. */
export function inUnit(v: unknown, from: Unit, to: Unit): string {
  if (v === '' || v == null) return ''
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  return from === to ? String(v) : String(round((n * MM[from]) / MM[to], to))
}
/** The same area unit for a length unit: cm -> sq cm. */
export const squared = (u: Unit) => (`sq ${u}` as Unit)

/** The small unit picker shown next to a size. */
export function UnitPicker({ value, onChange, units = LENGTHS }: { value: Unit; onChange: (u: Unit) => void; units?: readonly Unit[] }) {
  return (
    <select className="ml-1 rounded border border-slate-300 bg-white px-1 py-0 text-xs font-normal normal-case text-slate-700" value={value}
      title="Unit" aria-label="Unit" onChange={(e) => onChange(e.target.value as Unit)} onClick={(e) => e.stopPropagation()}>
      {units.map((u) => <option key={u} value={u}>{LABEL[u]}</option>)}
    </select>
  )
}

/** A unit picker kept for one size on one screen, starting at its usual unit. */
export function useUnit(base: Unit) {
  return useState<Unit>(base)
}

/**
 * A size box: `value` is in the usual unit `base`; what is shown and typed is in `unit`.
 * A size typed in another unit is saved in the usual unit, and the usual-unit figure is shown under it.
 */
export function UnitInput({ value, base, unit, onChange, hint = true, box, ...props }: {
  value: string; base: Unit; unit: Unit; onChange: (v: string) => void; hint?: boolean; box?: string
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const toBase = (t: string) => (unit === base || t.trim() === '' || !Number.isFinite(Number(t)) ? t : inUnit(t, unit, base))
  const [text, setText] = useState(() => inUnit(value, base, unit))
  // a size filled in from elsewhere (the PDF, a repeat), or another unit picked: show it afresh
  useEffect(() => {
    if (toBase(text) !== value) setText(inUnit(value, base, unit))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  useEffect(() => setText(inUnit(value, base, unit)), [unit]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={box}>
      <input className="input" inputMode="decimal" {...props} value={text}
        onChange={(e) => { setText(e.target.value); onChange(toBase(e.target.value)) }} />
      {hint && unit !== base && value !== '' && Number.isFinite(Number(value)) && (
        <p className="text-xs text-slate-500">= {value} {LABEL[base]}</p>
      )}
    </div>
  )
}

/** A size kept in `base`, shown in `unit` with the unit's name. */
export const showSize = (v: unknown, base: Unit, unit: Unit) => {
  const t = inUnit(v, base, unit)
  return t === '' ? '' : `${t} ${LABEL[unit]}`
}

/**
 * A tentative value line's quantity again in the picked unit, when it differs:
 * "250 inch" with mm picked -> "= 6350 mm". Lines are worked out from the sizes as saved,
 * so the value is the same whichever unit they were typed in.
 */
export function alsoIn(qty: number, lineUnit: string, unit: Unit): string {
  const from = ({ inch: 'in', 'sq inch': 'sq in', 'sq cm': 'sq cm', mm: 'mm', cm: 'cm', 'sq mm': 'sq mm' } as Record<string, Unit>)[lineUnit]
  if (!from || from === unit || from.startsWith('sq') !== unit.startsWith('sq')) return ''
  return ` (= ${inUnit(qty, from, unit)} ${LABEL[unit]})`
}
