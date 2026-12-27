/** Splitting one bill line over several orders: "Die, 2 nos" -> one line for each die. */

type Item = { label: string; qty: number | null; unit: string | null; rate: number | null; amount: number | null; size_cm: number[] | null; code?: string | null }
type Line = { description: string; items: Item[]; line_total: number | null; order_id: string | null; split_from?: string | null }

/** `value` in parts by weight, to `digits` decimals; the last part takes the rounding, so they add up exactly. */
export function shares(value: number, weights: number[], digits: number): number[] {
  const f = 10 ** digits
  const all = weights.reduce((a, b) => a + b, 0)
  const units = Math.round(value * f)
  let left = units
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? left : Math.round((units * w) / all)
    left -= part
    return part / f
  })
}

/**
 * One line per order. Shared by the orders' tentative values when every order
 * has one (so tools of different sizes get their own part), else equally.
 */
export function splitLine<L extends Line>(line: L, orders: { id: string; order_code: string; tentative: number | null }[]): L[] {
  const byValue = orders.every((o) => (o.tentative ?? 0) > 0)
  const weights = orders.map((o) => (byValue ? o.tentative! : 1))
  const cut = (v: number | null, digits: number) => (v == null ? orders.map(() => null) : shares(v, weights, digits))
  const totals = cut(line.line_total, 2)
  const items = line.items.map((it) => ({ it, qty: cut(it.qty, 4), amount: cut(it.amount, 2) }))
  const from = line.split_from || line.description
  return orders.map((o, i) => ({
    ...line, description: `${line.description} [${o.order_code}]`.trim(), order_id: o.id, needs_pick: false, options: [], split_from: from || null,
    tentative: null, variance_pct: null, line_total: totals[i],
    items: items.map(({ it, qty, amount }) => ({ ...it, qty: qty[i], amount: amount[i] })),
  }))
}
