/**
 * PDH/PDL и сессионные экстремумы (GMT/UTC): зоны ликвидности чуть выше хая / ниже лоя.
 * Сессии: Asia 00:00–08:00, London 08:00–17:00, NY 13:30–22:00 GMT.
 */

export type SessionLiquidityPalette = 'pd' | 'asia' | 'london' | 'ny'

export type SessionLiquidityLevelKey =
  | 'pdh'
  | 'pdl'
  | 'ah'
  | 'al'
  | 'lh'
  | 'll'
  | 'nyh'
  | 'nyl'

export type SessionLiquidityLevel = {
  key: SessionLiquidityLevelKey
  label: string
  palette: SessionLiquidityPalette
  /** Уровень вчерашнего хая/лоя или сессионного экстремума */
  linePrice: number
  zoneTop: number
  zoneBottom: number
  tFrom: number
  tTo: number
  swept: boolean
}

export type SessionBar = {
  time: number
  high: number
  low: number
}

const DAY = 86400

const utcDayStartSec = (epochSec: number): number => {
  const d = new Date(epochSec * 1000)
  return (
    Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate(),
    ) / 1000
  )
}

/** Ширина зоны ликвидности за уровень (~0.055% цены, минимум крошечный абсолют) */
export const defaultLiquidityBandPx = (linePrice: number): number => {
  if (!Number.isFinite(linePrice) || linePrice <= 0) {
    return 1e-6
  }
  return Math.max(linePrice * 0.00055, 1e-6)
}

const inRange = (t: number, from: number, to: number): boolean =>
  t >= from && t < to

const maxHigh = (bars: SessionBar[]): number =>
  Math.max(...bars.map((b) => b.high))

const minLow = (bars: SessionBar[]): number =>
  Math.min(...bars.map((b) => b.low))

const markSweptHigh = (
  bars: SessionBar[],
  afterTime: number,
  zoneTop: number,
): boolean => {
  return bars.some((b) => b.time >= afterTime && b.high > zoneTop)
}

const markSweptLow = (
  bars: SessionBar[],
  afterTime: number,
  zoneBottom: number,
): boolean => {
  return bars.some((b) => b.time >= afterTime && b.low < zoneBottom)
}

/**
 * Строит уровни по данным буфера. «Сегодня» = UTC-календарный день последней свечи.
 */
export const buildSessionLiquidityLevels = (
  bars: SessionBar[],
  liquidityBandPx: typeof defaultLiquidityBandPx = defaultLiquidityBandPx,
): SessionLiquidityLevel[] => {
  if (bars.length === 0) {
    return []
  }
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const last = sorted[sorted.length - 1]!
  const tFrom = sorted[0]!.time
  const tTo = last.time

  const todayStart = utcDayStartSec(last.time)
  const yesterdayStart = todayStart - DAY

  const yesterdayBars = sorted.filter((b) =>
    inRange(b.time, yesterdayStart, todayStart),
  )

  const band = liquidityBandPx

  const out: SessionLiquidityLevel[] = []

  const asiaEnd = todayStart + 8 * 3600
  const londonEnd = todayStart + 17 * 3600
  const nyStart = todayStart + 13 * 3600 + 30 * 60
  const nyEnd = todayStart + 22 * 3600

  const asiaBars = sorted.filter((b) => inRange(b.time, todayStart, asiaEnd))
  const londonBars = sorted.filter((b) =>
    inRange(b.time, todayStart + 8 * 3600, londonEnd),
  )
  const nyBars = sorted.filter((b) => inRange(b.time, nyStart, nyEnd))

  if (yesterdayBars.length > 0) {
    const pdh = maxHigh(yesterdayBars)
    const pdl = minLow(yesterdayBars)
    const d = band(pdh)
    const dLow = band(pdl)
    const pdhTop = pdh + d
    const pdlBot = pdl - dLow
    out.push({
      key: 'pdh',
      label: 'PDH',
      palette: 'pd',
      linePrice: pdh,
      zoneTop: pdhTop,
      zoneBottom: pdh,
      tFrom,
      tTo,
      swept: markSweptHigh(sorted, todayStart, pdhTop),
    })
    out.push({
      key: 'pdl',
      label: 'PDL',
      palette: 'pd',
      linePrice: pdl,
      zoneTop: pdl,
      zoneBottom: pdlBot,
      tFrom,
      tTo,
      swept: markSweptLow(sorted, todayStart, pdlBot),
    })
  }

  if (asiaBars.length > 0) {
    const ah = maxHigh(asiaBars)
    const al = minLow(asiaBars)
    const dah = band(ah)
    const dal = band(al)
    const ahTop = ah + dah
    const alBot = al - dal
    out.push({
      key: 'ah',
      label: 'AH',
      palette: 'asia',
      linePrice: ah,
      zoneTop: ahTop,
      zoneBottom: ah,
      tFrom,
      tTo,
      swept:
        last.time >= asiaEnd &&
        markSweptHigh(sorted, asiaEnd, ahTop),
    })
    out.push({
      key: 'al',
      label: 'AL',
      palette: 'asia',
      linePrice: al,
      zoneTop: al,
      zoneBottom: alBot,
      tFrom,
      tTo,
      swept:
        last.time >= asiaEnd &&
        markSweptLow(sorted, asiaEnd, alBot),
    })
  }

  if (londonBars.length > 0) {
    const lh = maxHigh(londonBars)
    const ll = minLow(londonBars)
    const dlh = band(lh)
    const dll = band(ll)
    const lhTop = lh + dlh
    const llBot = ll - dll
    out.push({
      key: 'lh',
      label: 'LH',
      palette: 'london',
      linePrice: lh,
      zoneTop: lhTop,
      zoneBottom: lh,
      tFrom,
      tTo,
      swept:
        last.time >= londonEnd &&
        markSweptHigh(sorted, londonEnd, lhTop),
    })
    out.push({
      key: 'll',
      label: 'LL',
      palette: 'london',
      linePrice: ll,
      zoneTop: ll,
      zoneBottom: llBot,
      tFrom,
      tTo,
      swept:
        last.time >= londonEnd &&
        markSweptLow(sorted, londonEnd, llBot),
    })
  }

  if (nyBars.length > 0) {
    const nyh = maxHigh(nyBars)
    const nyl = minLow(nyBars)
    const dnyh = band(nyh)
    const dnyl = band(nyl)
    const nyhTop = nyh + dnyh
    const nylBot = nyl - dnyl
    out.push({
      key: 'nyh',
      label: 'NYH',
      palette: 'ny',
      linePrice: nyh,
      zoneTop: nyhTop,
      zoneBottom: nyh,
      tFrom,
      tTo,
      swept: last.time >= nyEnd && markSweptHigh(sorted, nyEnd, nyhTop),
    })
    out.push({
      key: 'nyl',
      label: 'NYL',
      palette: 'ny',
      linePrice: nyl,
      zoneTop: nyl,
      zoneBottom: nylBot,
      tFrom,
      tTo,
      swept: last.time >= nyEnd && markSweptLow(sorted, nyEnd, nylBot),
    })
  }

  return out
}
