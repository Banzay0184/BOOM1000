/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DERIV_APP_ID?: string
  readonly VITE_DERIV_SYMBOL?: string
  readonly VITE_DERIV_CANDLE_GRANULARITY?: string
  readonly VITE_DERIV_MAX_CANDLES?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
