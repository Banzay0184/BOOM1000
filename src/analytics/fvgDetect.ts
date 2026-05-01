/**
 * Fair Value Gap: имбаланс между экстремумами свечей i−2 и i (классическая 3-свечная модель).
 */

export type OhlcBar = {
  time: number
  open: number
  high: number
  low: number
  close: number
}

export type FvgZone = {
  kind: 'bullish' | 'bearish'
  /** Левая граница — время первой свечи паттерна */
  tStart: number
  zoneTop: number
  zoneBottom: number
  /** Цена вернулась и пересекла зону с нужной стороны */
  mitigated: boolean
}

const isMitigatedBullish = (
  bars: OhlcBar[],
  fromIndex: number,
  zoneBottom: number,
): boolean => {
  for (let j = fromIndex; j < bars.length; j += 1) {
    if (bars[j]!.low <= zoneBottom) {
      return true
    }
  }
  return false
}

const isMitigatedBearish = (
  bars: OhlcBar[],
  fromIndex: number,
  zoneTop: number,
): boolean => {
  for (let j = fromIndex; j < bars.length; j += 1) {
    if (bars[j]!.high >= zoneTop) {
      return true
    }
  }
  return false
}

/**
 * Ищет последние `maxFvgs` паттернов с конца истории (новые первыми в результате после reverse).
 */
export const detectFvgs = (
  bars: OhlcBar[],
  maxFvgs = 8,
): FvgZone[] => {
  if (bars.length < 3) {
    return []
  }
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const out: FvgZone[] = []
  for (let i = sorted.length - 1; i >= 2 && out.length < maxFvgs; i -= 1) {
    const a = sorted[i - 2]!
    const c = sorted[i]!
    if (a.high < c.low) {
      const zoneBottom = a.high
      const zoneTop = c.low
      out.push({
        kind: 'bullish',
        tStart: a.time,
        zoneTop,
        zoneBottom,
        mitigated: isMitigatedBullish(sorted, i + 1, zoneBottom),
      })
      continue
    }
    if (a.low > c.high) {
      const zoneTop = a.low
      const zoneBottom = c.high
      out.push({
        kind: 'bearish',
        tStart: a.time,
        zoneTop,
        zoneBottom,
        mitigated: isMitigatedBearish(sorted, i + 1, zoneTop),
      })
    }
  }
  return out.reverse()
}

const bodyTop = (b: OhlcBar): number => Math.max(b.open, b.close)

const bodyBot = (b: OhlcBar): number => Math.min(b.open, b.close)

export type BodyFvgZone = {
  kind: 'bullish' | 'bearish'
  tStart: number
  zoneTop: number
  zoneBottom: number
  midpoint: number
  mitigated: boolean
}

const mitigatedBodyBullish = (
  bars: OhlcBar[],
  fromIdx: number,
  gapBottom: number,
): boolean => {
  for (let j = fromIdx; j < bars.length; j += 1) {
    if (bars[j]!.low <= gapBottom) {
      return true
    }
  }
  return false
}

const mitigatedBodyBearish = (
  bars: OhlcBar[],
  fromIdx: number,
  gapTop: number,
): boolean => {
  for (let j = fromIdx; j < bars.length; j += 1) {
    if (bars[j]!.high >= gapTop) {
      return true
    }
  }
  return false
}

/** Имбаланс между телами свечей i−2 и i (часто используют для точки входа 50%). */
export const detectBodyFvgs = (
  bars: OhlcBar[],
  maxFvgs = 12,
): BodyFvgZone[] => {
  if (bars.length < 3) {
    return []
  }
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const out: BodyFvgZone[] = []
  for (let i = sorted.length - 1; i >= 2 && out.length < maxFvgs; i -= 1) {
    const b1 = sorted[i - 2]!
    const b3 = sorted[i]!
    if (bodyBot(b3) > bodyTop(b1)) {
      const zoneBottom = bodyTop(b1)
      const zoneTop = bodyBot(b3)
      out.push({
        kind: 'bullish',
        tStart: b1.time,
        zoneTop,
        zoneBottom,
        midpoint: (zoneBottom + zoneTop) / 2,
        mitigated: mitigatedBodyBullish(sorted, i + 1, zoneBottom),
      })
      continue
    }
    if (bodyTop(b3) < bodyBot(b1)) {
      const zoneTop = bodyBot(b1)
      const zoneBottom = bodyTop(b3)
      out.push({
        kind: 'bearish',
        tStart: b1.time,
        zoneTop,
        zoneBottom,
        midpoint: (zoneBottom + zoneTop) / 2,
        mitigated: mitigatedBodyBearish(sorted, i + 1, zoneTop),
      })
    }
  }
  return out.reverse()
}
