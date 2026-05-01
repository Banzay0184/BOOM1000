/**
 * Trendline liquidity (поддержка / сопротивление по двум свингам) и
 * розничные «круглые» уровни с двусторонними зонами ликвидности.
 */

import type { BarForEq } from './eqLevels'
import { findSwingHighs, findSwingLows } from './eqLevels'
import { defaultLiquidityBandPx } from './sessionLiquidityLevels'

export type TrendlineLiquidityKind = 'support' | 'resistance'

export type TrendlineLiquidity = {
  kind: TrendlineLiquidityKind
  t1: number
  p1: number
  t2: number
  p2: number
  tDrawFrom: number
  tDrawTo: number
  bandPx: number
  swept: boolean
}

export type RetailLiquidityHalf = 'above' | 'below'

/** Одна половина зоны у круглого уровня (выше или ниже линии) */
export type RetailLiquidityBand = {
  roundPrice: number
  label: string
  half: RetailLiquidityHalf
  zoneTop: number
  zoneBottom: number
  tFrom: number
  tTo: number
  swept: boolean
}

export const trendlinePriceAt = (
  t: number,
  tl: Pick<TrendlineLiquidity, 't1' | 'p1' | 't2' | 'p2'>,
): number => {
  const dt = tl.t2 - tl.t1
  if (Math.abs(dt) < 1e-9) {
    return tl.p1
  }
  return tl.p1 + ((tl.p2 - tl.p1) * (t - tl.t1)) / dt
}

const pickAscendingLowPair = (
  lows: { time: number; price: number }[],
): { a: { time: number; price: number }; b: { time: number; price: number } } | null => {
  if (lows.length < 2) {
    return null
  }
  for (let j = lows.length - 1; j >= 1; j -= 1) {
    for (let i = j - 1; i >= 0; i -= 1) {
      if (lows[j]!.price > lows[i]!.price) {
        return { a: lows[i]!, b: lows[j]! }
      }
    }
  }
  return null
}

const pickDescendingHighPair = (
  highs: { time: number; price: number }[],
): { a: { time: number; price: number }; b: { time: number; price: number } } | null => {
  if (highs.length < 2) {
    return null
  }
  for (let j = highs.length - 1; j >= 1; j -= 1) {
    for (let i = j - 1; i >= 0; i -= 1) {
      if (highs[j]!.price < highs[i]!.price) {
        return { a: highs[i]!, b: highs[j]! }
      }
    }
  }
  return null
}

const sweptSupport = (
  bars: BarForEq[],
  afterT: number,
  tl: Pick<TrendlineLiquidity, 't1' | 'p1' | 't2' | 'p2'>,
  band: number,
): boolean => {
  return bars.some((b) => {
    if (b.time <= afterT) {
      return false
    }
    const line = trendlinePriceAt(b.time, tl)
    return b.low < line - band
  })
}

const sweptResistance = (
  bars: BarForEq[],
  afterT: number,
  tl: Pick<TrendlineLiquidity, 't1' | 'p1' | 't2' | 'p2'>,
  band: number,
): boolean => {
  return bars.some((b) => {
    if (b.time <= afterT) {
      return false
    }
    const line = trendlinePriceAt(b.time, tl)
    return b.high > line + band
  })
}

export type TrendRetailConfig = {
  swingLookback: number
}

const defaultTrendRetail: TrendRetailConfig = {
  swingLookback: 1,
}

export const buildTrendlineLiquidity = (
  bars: BarForEq[],
  partial: Partial<TrendRetailConfig> = {},
): TrendlineLiquidity[] => {
  const cfg = { ...defaultTrendRetail, ...partial }
  if (bars.length < cfg.swingLookback * 2 + 3) {
    return []
  }
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const k = cfg.swingLookback
  const lows = findSwingLows(sorted, k)
  const highs = findSwingHighs(sorted, k)
  const last = sorted[sorted.length - 1]!
  const first = sorted[0]!
  const tDrawFrom = first.time
  const tDrawTo = last.time

  const out: TrendlineLiquidity[] = []

  const lowPair = pickAscendingLowPair(lows)
  if (lowPair) {
    const { a, b } = lowPair
    const t1 = a.time
    const p1 = a.price
    const t2 = b.time
    const p2 = b.price
    const bandPx = defaultLiquidityBandPx((p1 + p2) / 2)
    const tlBase = { t1, p1, t2, p2 }
    const afterT = Math.max(t1, t2)
    out.push({
      kind: 'support',
      t1,
      p1,
      t2,
      p2,
      tDrawFrom,
      tDrawTo,
      bandPx,
      swept: sweptSupport(sorted, afterT, tlBase, bandPx),
    })
  }

  const highPair = pickDescendingHighPair(highs)
  if (highPair) {
    const { a, b } = highPair
    const t1 = a.time
    const p1 = a.price
    const t2 = b.time
    const p2 = b.price
    const bandPx = defaultLiquidityBandPx((p1 + p2) / 2)
    const tlBase = { t1, p1, t2, p2 }
    const afterT = Math.max(t1, t2)
    out.push({
      kind: 'resistance',
      t1,
      p1,
      t2,
      p2,
      tDrawFrom,
      tDrawTo,
      bandPx,
      swept: sweptResistance(sorted, afterT, tlBase, bandPx),
    })
  }

  return out
}

/** Шаг «круглого» уровня от масштаба цены */
export const retailRoundStep = (mid: number): number => {
  if (!Number.isFinite(mid) || mid <= 0) {
    return 100
  }
  if (mid >= 80_000) {
    return 1000
  }
  if (mid >= 20_000) {
    return 500
  }
  if (mid >= 5000) {
    return 100
  }
  if (mid >= 500) {
    return 50
  }
  return 10
}

const formatRetailLabel = (p: number, step: number): string => {
  if (step >= 100) {
    return String(Math.round(p))
  }
  return p.toFixed(step >= 10 ? 1 : 2)
}

const retailSweptAbove = (
  bars: BarForEq[],
  zoneTop: number,
): boolean => {
  return bars.some((b) => b.high > zoneTop)
}

const retailSweptBelow = (
  bars: BarForEq[],
  zoneBottom: number,
): boolean => {
  return bars.some((b) => b.low < zoneBottom)
}

export type RetailBandsConfig = {
  /** Сколько уровней в каждую сторону от ближайшего к цене */
  levelsEachSide: number
}

const defaultRetailBands: RetailBandsConfig = {
  levelsEachSide: 4,
}

export const buildRetailLiquidityBands = (
  bars: BarForEq[],
  partial: Partial<RetailBandsConfig> = {},
): RetailLiquidityBand[] => {
  const cfg = { ...defaultRetailBands, ...partial }
  if (bars.length === 0) {
    return []
  }
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const last = sorted[sorted.length - 1]!
  const first = sorted[0]!
  const ref = (last.high + last.low) / 2
  const step = retailRoundStep(ref)
  const nearest = Math.round(ref / step) * step
  const tFrom = first.time
  const tTo = last.time
  const out: RetailLiquidityBand[] = []

  for (let k = -cfg.levelsEachSide; k <= cfg.levelsEachSide; k += 1) {
    const roundPrice = nearest + k * step
    if (roundPrice <= 0) {
      continue
    }
    const band = defaultLiquidityBandPx(roundPrice)
    const label = formatRetailLabel(roundPrice, step)
    out.push({
      roundPrice,
      label,
      half: 'above',
      zoneBottom: roundPrice,
      zoneTop: roundPrice + band,
      tFrom,
      tTo,
      swept: retailSweptAbove(sorted, roundPrice + band),
    })
    out.push({
      roundPrice,
      label,
      half: 'below',
      zoneTop: roundPrice,
      zoneBottom: roundPrice - band,
      tFrom,
      tTo,
      swept: retailSweptBelow(sorted, roundPrice - band),
    })
  }

  return out
}
