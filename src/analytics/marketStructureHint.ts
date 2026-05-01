/**
 * Упрощённый MSS по последней паре свингов (контекст «слом структуры» для подсказки).
 * Полный BOS на графике требует ручной проверки; здесь эвристика HH-HL vs LH-LL.
 */

import type { BarForEq } from './eqLevels'
import { findSwingHighs, findSwingLows } from './eqLevels'

export type MssHint = {
  side: 'bullish' | 'bearish'
  /** Время более позднего из двух последних подтверждающих экстремумов */
  time: number
}

export const detectLatestMssHint = (
  bars: BarForEq[],
  swingLookback = 1,
): MssHint | null => {
  if (bars.length < swingLookback * 2 + 5) {
    return null
  }
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const k = swingLookback
  const highs = findSwingHighs(sorted, k).sort((a, b) => a.time - b.time)
  const lows = findSwingLows(sorted, k).sort((a, b) => a.time - b.time)
  if (highs.length < 2 || lows.length < 2) {
    return null
  }
  const h1 = highs[highs.length - 2]!
  const h2 = highs[highs.length - 1]!
  const l1 = lows[lows.length - 2]!
  const l2 = lows[lows.length - 1]!

  const hhHl =
    h2.price > h1.price &&
    l2.price > l1.price &&
    h2.time > h1.time &&
    l2.time > l1.time
  const lhLl =
    h2.price < h1.price &&
    l2.price < l1.price &&
    h2.time > h1.time &&
    l2.time > l1.time

  if (hhHl) {
    return {
      side: 'bullish',
      time: Math.max(h2.time, l2.time),
    }
  }
  if (lhLl) {
    return {
      side: 'bearish',
      time: Math.max(h2.time, l2.time),
    }
  }
  return null
}
