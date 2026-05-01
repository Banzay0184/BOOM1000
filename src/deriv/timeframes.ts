/** Интервалы в секундах для Deriv `granularity` / буфера */

export type TimeframeId = '1m' | '15m'

export type TimeframeOption = {
  id: TimeframeId
  label: string
  /** Deriv API: granularity в секундах */
  granularitySec: number
}

export const TIMEFRAMES: readonly TimeframeOption[] = [
  { id: '1m', label: '1M', granularitySec: 60 },
  { id: '15m', label: '15M', granularitySec: 900 },
] as const

export const getTimeframeById = (id: TimeframeId): TimeframeOption => {
  const f = TIMEFRAMES.find((t) => t.id === id)
  return f ?? TIMEFRAMES[0]!
}

/** Сопоставить значение из .env с ближайшим пресетом */
export const timeframeIdFromEnvGranularity = (sec: number): TimeframeId => {
  if (sec === 900) {
    return '15m'
  }
  return '1m'
}
