/**
 * EQH / EQL: равные экстремумы по high/low и зоны ликвидности.
 */

export type BarForEq = {
  time: number
  high: number
  low: number
}

export type LiquidityZone = {
  kind: 'eqh' | 'eql'
  /** Линия по вершинам/дну */
  linePrice: number
  zoneTop: number
  zoneBottom: number
  tFrom: number
  tTo: number
  /** Макс. time среди касаний кластера (после него смотрим пробой) */
  tLastTouch: number
  touchCount: number
  /** Пробитие: EQH — свип выше зоны, EQL — свип ниже (по барам после tLastTouch) */
  swept: boolean
}

export type EqLevelsConfig = {
  /** Полуокно фрактала с каждой стороны (1 = 3 бара) */
  swingLookback: number
  /** Допуск «равенства» цен, доля (0.007 = 0.7%) */
  tolerancePercent: number
  /** Высота полосы ликвидности, доля от linePrice */
  zoneWidthPercent: number
  minTouches: number
  maxZonesPerSide: number
}

const defaultConfig: EqLevelsConfig = {
  swingLookback: 1,
  tolerancePercent: 0.008,
  zoneWidthPercent: 0.0004,
  minTouches: 2,
  maxZonesPerSide: 6,
}

/** Свинг-хай для построения линий тренда и EQ */
export const findSwingHighs = (bars: BarForEq[], k: number) => {
  const out: { time: number; price: number; index: number }[] = []
  if (bars.length < k * 2 + 1) {
    return out
  }
  for (let i = k; i < bars.length - k; i += 1) {
    const h = bars[i]!.high
    let isMax = true
    for (let j = i - k; j <= i + k; j += 1) {
      if (j !== i && bars[j]!.high > h) {
        isMax = false
        break
      }
      if (j !== i && bars[j]!.high === h && j < i) {
        isMax = false
        break
      }
    }
    if (isMax) {
      out.push({ time: bars[i]!.time, price: h, index: i })
    }
  }
  return out
}

/** Свинг-ло для построения линий тренда и EQ */
export const findSwingLows = (bars: BarForEq[], k: number) => {
  const out: { time: number; price: number; index: number }[] = []
  if (bars.length < k * 2 + 1) {
    return out
  }
  for (let i = k; i < bars.length - k; i += 1) {
    const lo = bars[i]!.low
    let isMin = true
    for (let j = i - k; j <= i + k; j += 1) {
      if (j !== i && bars[j]!.low < lo) {
        isMin = false
        break
      }
      if (j !== i && bars[j]!.low === lo && j < i) {
        isMin = false
        break
      }
    }
    if (isMin) {
      out.push({ time: bars[i]!.time, price: lo, index: i })
    }
  }
  return out
}

type Peak = { time: number; price: number; index: number }

const clusterPeaks = (
  sortedByPrice: Peak[],
  tolPct: number,
  minN: number,
): Peak[][] => {
  const groups: Peak[][] = []
  let i = 0
  while (i < sortedByPrice.length) {
    const cluster: Peak[] = [sortedByPrice[i]!]
    let j = i + 1
    const startPrice = sortedByPrice[i]!.price
    while (j < sortedByPrice.length) {
      const span =
        (sortedByPrice[j]!.price - startPrice) / Math.max(1e-9, startPrice)
      if (span <= tolPct) {
        cluster.push(sortedByPrice[j]!)
        j += 1
      } else {
        break
      }
    }
    if (cluster.length >= minN) {
      groups.push(cluster)
    }
    i = j
  }
  return groups
}

const peaksToEqhZone = (
  cluster: Peak[],
  lastBarTime: number,
  zoneWidthPct: number,
): LiquidityZone => {
  const maxP = Math.max(...cluster.map((c) => c.price))
  const minT = Math.min(...cluster.map((c) => c.time))
  const tLastTouch = Math.max(...cluster.map((c) => c.time))
  const zw = maxP * zoneWidthPct
  return {
    kind: 'eqh',
    linePrice: maxP,
    zoneTop: maxP + zw,
    zoneBottom: maxP,
    tFrom: minT,
    tTo: lastBarTime,
    tLastTouch,
    touchCount: cluster.length,
    swept: false,
  }
}

const peaksToEqlZone = (
  cluster: Peak[],
  lastBarTime: number,
  zoneWidthPct: number,
): LiquidityZone => {
  const minP = Math.min(...cluster.map((c) => c.price))
  const minT = Math.min(...cluster.map((c) => c.time))
  const tLastTouch = Math.max(...cluster.map((c) => c.time))
  const zw = minP * zoneWidthPct
  return {
    kind: 'eql',
    linePrice: minP,
    zoneTop: minP,
    zoneBottom: minP - zw,
    tFrom: minT,
    tTo: lastBarTime,
    tLastTouch,
    touchCount: cluster.length,
    swept: false,
  }
}

const takeFirstZones = (zones: LiquidityZone[], max: number) => {
  if (zones.length <= max) {
    return zones
  }
  return zones.slice(0, max)
}

/**
 * @param lastBarTime — обычно время последней свечи (epoch, сек)
 */
export const detectLiquidityZones = (
  bars: BarForEq[],
  lastBarTime: number,
  partial: Partial<EqLevelsConfig> = {},
): { eqh: LiquidityZone[]; eql: LiquidityZone[] } => {
  const cfg: EqLevelsConfig = { ...defaultConfig, ...partial }
  if (bars.length < 5) {
    return { eqh: [], eql: [] }
  }
  const k = cfg.swingLookback
  const highPeaks = findSwingHighs(bars, k)
  const lowPeaks = findSwingLows(bars, k)

  const sortedHigh = [...highPeaks].sort((a, b) => a.price - b.price)
  const sortedLow = [...lowPeaks].sort((a, b) => a.price - b.price)

  const highGroups = clusterPeaks(
    sortedHigh,
    cfg.tolerancePercent,
    cfg.minTouches,
  )
  const lowGroups = clusterPeaks(
    sortedLow,
    cfg.tolerancePercent,
    cfg.minTouches,
  )

  const withLatest = (g: Peak[], make: (p: Peak[]) => LiquidityZone) => {
    const z = make(g)
    const tLatest = Math.max(...g.map((p) => p.time))
    return { z, tLatest }
  }
  const eqh = takeFirstZones(
    highGroups
      .map((g) => withLatest(g, (c) => peaksToEqhZone(c, lastBarTime, cfg.zoneWidthPercent)))
      .sort((a, b) => b.tLatest - a.tLatest)
      .map((x) => x.z),
    cfg.maxZonesPerSide,
  )
  const eql = takeFirstZones(
    lowGroups
      .map((g) => withLatest(g, (c) => peaksToEqlZone(c, lastBarTime, cfg.zoneWidthPercent)))
      .sort((a, b) => b.tLatest - a.tLatest)
      .map((x) => x.z),
    cfg.maxZonesPerSide,
  )
  return { eqh, eql }
}

/**
 * Помечает зоны, где после последнего касания кластера цена взяла ликвидность:
 * EQH — high выше zoneTop, EQL — low ниже zoneBottom.
 */
export const markZonesSwept = (
  bars: BarForEq[],
  zones: LiquidityZone[],
): LiquidityZone[] => {
  return zones.map((z) => {
    const swept = bars.some((b) => {
      if (b.time <= z.tLastTouch) {
        return false
      }
      if (z.kind === 'eqh') {
        return b.high > z.zoneTop
      }
      return b.low < z.zoneBottom
    })
    return { ...z, swept }
  })
}
