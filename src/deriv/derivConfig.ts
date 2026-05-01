const DEFAULT_APP_ID = '1089'
const DEFAULT_SYMBOL = 'BOOM1000'
const DEFAULT_GRANULARITY_SEC = 60
const MAX_CANDLES = 500

const readEnv = (key: `VITE_${string}`) => {
  const value = import.meta.env[key] as string | undefined
  return value && value.trim() !== '' ? value.trim() : undefined
}

export const getDerivConfig = () => {
  const appId = readEnv('VITE_DERIV_APP_ID') ?? DEFAULT_APP_ID
  const symbol = readEnv('VITE_DERIV_SYMBOL') ?? DEFAULT_SYMBOL
  const granularity = Number(
    readEnv('VITE_DERIV_CANDLE_GRANULARITY') ?? String(DEFAULT_GRANULARITY_SEC),
  )
  const maxCandles = Number(readEnv('VITE_DERIV_MAX_CANDLES') ?? String(MAX_CANDLES))

  return {
    appId,
    symbol,
    granularity: Number.isFinite(granularity) && granularity > 0
      ? Math.floor(granularity)
      : DEFAULT_GRANULARITY_SEC,
    maxCandles: Number.isFinite(maxCandles) && maxCandles > 10
      ? Math.floor(maxCandles)
      : MAX_CANDLES,
    wsUrl: `wss://ws.derivws.com/websockets/v3?app_id=${encodeURIComponent(appId)}`,
  }
}

export type DerivConfig = ReturnType<typeof getDerivConfig>

/** Подмена интервала свечи (таймфрейм из UI поверх env). */
export const withGranularity = (
  base: DerivConfig,
  granularitySec: number,
): DerivConfig => {
  const g =
    Number.isFinite(granularitySec) && granularitySec > 0
      ? Math.floor(granularitySec)
      : base.granularity
  return { ...base, granularity: g }
}

