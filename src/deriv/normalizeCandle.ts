import type { RawDerivCandle } from './derivTypes'

const asNum = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string') {
    const n = Number(value)
    return Number.isFinite(n) ? n : Number.NaN
  }
  return Number.NaN
}

/** Deriv часто шлёт OHLC строками; lightweight-charts требует number. */
export const normalizeCandle = (c: {
  epoch: unknown
  open: unknown
  high: unknown
  low: unknown
  close: unknown
}): RawDerivCandle | null => {
  const epoch = asNum(c.epoch)
  const open = asNum(c.open)
  const high = asNum(c.high)
  const low = asNum(c.low)
  const close = asNum(c.close)
  if (![epoch, open, high, low, close].every((v) => Number.isFinite(v))) {
    return null
  }
  return { epoch, open, high, low, close }
}

export const normalizeCandles = (
  list: { epoch: unknown; open: unknown; high: unknown; low: unknown; close: unknown }[],
): RawDerivCandle[] => {
  const out: RawDerivCandle[] = []
  for (const c of list) {
    const n = normalizeCandle(c)
    if (n) {
      out.push(n)
    }
  }
  return out
}
