import { createCandleBuffer } from './candleBuffer'
import type { DerivConfig } from './derivConfig'
import type { DerivCandleMessage, RawDerivCandle } from './derivTypes'
import { normalizeCandle, normalizeCandles } from './normalizeCandle'

const PING_MS = 30_000
const MIN_FLUSH_MS = 100
const MAX_RECONNECT_MS = 30_000
const BASE_RECONNECT_MS = 1_200

export type ConnectionStatus = {
  connected: boolean
  lastError?: string
}

const extractCandles = (m: DerivCandleMessage): RawDerivCandle[] => {
  if (m.candles && m.candles.length > 0) {
    return normalizeCandles(m.candles)
  }
  if (m.ohlc) {
    const o = m.ohlc
    const n = normalizeCandle(o)
    return n ? [n] : []
  }
  if (m.candle) {
    const n = normalizeCandle(m.candle)
    return n ? [n] : []
  }
  return []
}

type Listener = () => void

export type DerivClientOptions = {
  onStatus?: (s: ConnectionStatus) => void
}

const sendTicksHistoryCandles = (
  socket: WebSocket,
  config: DerivConfig,
  nextReqId: () => number,
) => {
  /**
   * Один запрос: история + подписка на обновления.
   * `subscribe: 0` и отдельный вызов с `count: 1` в текущем API дают
   * «Input validation failed: subscribe».
   * См. примеры deriv-api: ticks_history + subscribe: 1 с полным count.
   */
  socket.send(
    JSON.stringify({
      ticks_history: config.symbol,
      end: 'latest' as const,
      style: 'candles' as const,
      granularity: config.granularity,
      count: config.maxCandles,
      subscribe: 1,
      req_id: nextReqId(),
    }),
  )
}

export const createDerivCandleClient = (
  config: DerivConfig,
  options?: DerivClientOptions,
) => {
  const buffer = createCandleBuffer(config.maxCandles, config.granularity)
  let ws: WebSocket | null = null
  let reqId = 0
  let pingId: ReturnType<typeof setInterval> | null = null
  let reconnectId: ReturnType<typeof setTimeout> | null = null
  let raf: number | null = null
  let reconnectAttempt = 0
  let lastFlush = 0
  const listeners = new Set<Listener>()
  let pendingFlush = false
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  let destroyed = false

  const setStatus = (s: ConnectionStatus) => {
    options?.onStatus?.(s)
  }

  const nextReqId = () => {
    reqId += 1
    return reqId
  }

  const cancelTimers = () => {
    if (pingId) {
      clearInterval(pingId)
      pingId = null
    }
    if (reconnectId) {
      clearTimeout(reconnectId)
      reconnectId = null
    }
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = null
    }
  }

  const scheduleReconnect = () => {
    if (destroyed) {
      return
    }
    const delay = Math.min(
      MAX_RECONNECT_MS,
      BASE_RECONNECT_MS * 2 ** reconnectAttempt,
    )
    reconnectAttempt += 1
    reconnectId = setTimeout(() => {
      openSocket()
    }, delay)
  }

  const emit = () => {
    for (const l of listeners) {
      l()
    }
  }

  const flush = () => {
    pendingFlush = false
    if (raf) {
      cancelAnimationFrame(raf)
      raf = null
    }
    lastFlush = performance.now()
    emit()
  }

  const tryFlush = () => {
    const now = performance.now()
    if (now - lastFlush < MIN_FLUSH_MS) {
      if (pendingFlush) {
        return
      }
      pendingFlush = true
      if (flushTimer) {
        clearTimeout(flushTimer)
      }
      flushTimer = setTimeout(() => {
        flushTimer = null
        raf = requestAnimationFrame(flush)
      }, MIN_FLUSH_MS)
      return
    }
    raf = requestAnimationFrame(flush)
  }

  const onMessage = (raw: string) => {
    let m: DerivCandleMessage
    try {
      m = JSON.parse(raw) as DerivCandleMessage
    } catch {
      return
    }
    if (m.error) {
      setStatus({
        connected: true,
        lastError: m.error.message ?? m.error.code ?? 'Deriv API error',
      })
      return
    }
    if (m.msg_type === 'candles' || m.msg_type === 'ohlc' || m.candles || m.ohlc) {
      setStatus({ connected: true, lastError: undefined })
    }
    if (m.msg_type === 'ping' || m.ping === 'pong') {
      return
    }
    const out = extractCandles(m)
    if (out.length > 0) {
      buffer.ingest(out)
      tryFlush()
    }
  }

  const openSocket = () => {
    if (destroyed) {
      return
    }
    try {
      ws = new WebSocket(config.wsUrl)
    } catch {
      scheduleReconnect()
      return
    }

    ws.onopen = () => {
      reconnectAttempt = 0
      setStatus({ connected: true })
      sendTicksHistoryCandles(ws!, config, nextReqId)
    }

    ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        onMessage(e.data)
      }
    }

    ws.onclose = () => {
      ws = null
      setStatus({ connected: false, lastError: 'Соединение закрыто' })
      buffer.clear()
      tryFlush()
      cancelTimers()
      if (!destroyed) {
        scheduleReconnect()
      }
    }

    if (pingId) {
      clearInterval(pingId)
    }
    pingId = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ ping: 1 }))
      }
    }, PING_MS)
  }

  return {
    start: () => {
      if (
        ws &&
        (ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING)
      ) {
        return
      }
      destroyed = false
      openSocket()
    },
    stop: () => {
      destroyed = true
      cancelTimers()
      if (raf) {
        cancelAnimationFrame(raf)
        raf = null
      }
      if (ws) {
        const current = ws
        ws = null
        current.onmessage = null
        current.onerror = null
        if (current.readyState === WebSocket.OPEN) {
          current.onclose = null
          current.close()
        } else if (current.readyState === WebSocket.CONNECTING) {
          current.addEventListener(
            'open',
            () => {
              try {
                current.close()
              } catch {
                // ignore
              }
            },
            { once: true },
          )
        } else {
          current.onclose = null
        }
      }
      buffer.clear()
      setStatus({ connected: false })
    },
    subscribe: (fn: Listener) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    getBuffer: () => buffer,
  }
}

export type DerivCandleClient = ReturnType<typeof createDerivCandleClient>
