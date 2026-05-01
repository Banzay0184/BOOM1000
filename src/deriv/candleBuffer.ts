import type { RawDerivCandle } from './derivTypes'
import type { CandlestickData, UTCTimestamp } from 'lightweight-charts'

const toCandle = (c: RawDerivCandle): CandlestickData<UTCTimestamp> => {
  return {
    time: c.epoch as UTCTimestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }
}

/**
 * @param max — макс. свечей в буфере
 * @param granularitySec — шаг в секундах (как Deriv `granularity`); в потоке ohlc
 *  epoch часто движется с каждым тиком — без нормализации на начало бара
 *  получается бесконечный ряд плоских «тик-полос» вбок
 */
export const createCandleBuffer = (max: number, granularitySec: number) => {
  const g = Math.max(1, Math.floor(granularitySec))

  const barOpen = (epoch: number) => {
    if (!Number.isFinite(epoch) || epoch < 0) {
      return epoch
    }
    return Math.floor(epoch / g) * g
  }

  const byEpoch = new Map<number, RawDerivCandle>()

  const getSortedRaws = (): RawDerivCandle[] => {
    return [...byEpoch.values()].sort((a, b) => a.epoch - b.epoch)
  }

  const toChart = (): CandlestickData<UTCTimestamp>[] => {
    return getSortedRaws().map((c) => toCandle(c))
  }

  return {
    ingest(updates: RawDerivCandle[]) {
      for (const c of updates) {
        if (!c || typeof c.epoch !== 'number' || !Number.isFinite(c.epoch)) {
          continue
        }
        const t = barOpen(c.epoch)
        const prev = byEpoch.get(t)
        if (prev) {
          byEpoch.set(t, {
            epoch: t,
            open: prev.open,
            high: Math.max(
              prev.high,
              c.high,
              c.open,
              c.close,
              c.low,
            ),
            low: Math.min(
              prev.low,
              c.high,
              c.open,
              c.close,
              c.low,
            ),
            close: c.close,
          })
        } else {
          byEpoch.set(t, {
            epoch: t,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          })
        }
      }
      if (byEpoch.size > max) {
        const sorted = getSortedRaws()
        const cut = sorted.slice(-max)
        byEpoch.clear()
        for (const c of cut) {
          byEpoch.set(c.epoch, c)
        }
      }
    },
    toChart,
    getSortedRaws,
    clear: () => {
      byEpoch.clear()
    },
  }
}

export type CandleBuffer = ReturnType<typeof createCandleBuffer>
