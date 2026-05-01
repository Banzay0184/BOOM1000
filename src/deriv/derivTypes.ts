export type RawDerivCandle = {
  epoch: number
  open: number
  high: number
  low: number
  close: number
}

export type DerivCandleMessage = {
  echo_req?: Record<string, unknown>
  msg_type?: string
  req_id?: number
  error?: { code: string; message: string; details?: Record<string, string> }
  ping?: 'pong' | 1
  subscription?: { id: string }
  /** В ответе API price-поля иногда string */
  candles?: {
    epoch: number | string
    open: number | string
    high: number | string
    low: number | string
    close: number | string
  }[]
  ohlc?: {
    open: number | string
    high: number | string
    low: number | string
    close: number | string
    epoch: number | string
    granularity?: number
  }
  /** Некоторые ответы приходят в виде { candle: { ... } } */
  candle?: {
    epoch: number | string
    open: number | string
    high: number | string
    low: number | string
    close: number | string
  }
}
