import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { KeyboardEvent } from 'react'
import {
  CandlestickSeries,
  ColorType,
  createChart,
} from 'lightweight-charts'
import type { IChartApi, ISeriesApi, Time, UTCTimestamp } from 'lightweight-charts'
import { getDerivConfig, withGranularity } from '../deriv/derivConfig'
import {
  getTimeframeById,
  TIMEFRAMES,
  type TimeframeId,
  timeframeIdFromEnvGranularity,
} from '../deriv/timeframes'
import {
  createDerivCandleClient,
  type ConnectionStatus,
} from '../deriv/derivClient'
import {
  detectLiquidityZones,
  markZonesSwept,
  type LiquidityZone,
} from '../analytics/eqLevels'
import type { BuySignalEvaluation } from '../analytics/buySignalEngine'
import {
  evaluateBuySignal,
  idleBuyEvaluation,
} from '../analytics/buySignalEngine'
import {
  evaluatePreSweepRunTowardEqh,
  type PreSweepRunEvaluation,
} from '../analytics/preSweepRunEngine'
import { buildSessionLiquidityLevels } from '../analytics/sessionLiquidityLevels'
import {
  buildRetailLiquidityBands,
  buildTrendlineLiquidity,
} from '../analytics/trendlineRetailLiquidity'
import { detectFvgs } from '../analytics/fvgDetect'
import { detectLatestMssHint } from '../analytics/marketStructureHint'
import { LiquidityZonesPrimitive } from '../chart/liquidityZonesPrimitive'
import { CrowdLiquidityPrimitive } from '../chart/crowdLiquidityPrimitive'
import { SessionLiquidityPrimitive } from '../chart/sessionLiquidityPrimitive'
import { StructureFvgPrimitive } from '../chart/structureFvgPrimitive'
import { BuySignalPanel } from './BuySignalPanel'
import { PreSweepRunPanel } from './PreSweepRunPanel'

const chartBg = '#0b0f14'
const grid = 'rgba(255, 255, 255, 0.06)'

const Boom1000Chart = () => {
  const [timeframeId, setTimeframeId] = useState<TimeframeId>(() =>
    timeframeIdFromEnvGranularity(getDerivConfig().granularity),
  )

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null)
  const clientRef = useRef<ReturnType<typeof createDerivCandleClient> | null>(
    null,
  )
  const lastLenRef = useRef(0)
  const firstTimeRef = useRef<UTCTimestamp | undefined>(undefined)
  const lastTimeRef = useRef<UTCTimestamp | undefined>(undefined)
  const hadDataRef = useRef(false)
  const timeframeRef = useRef(timeframeId)
  timeframeRef.current = timeframeId
  const liquidityPrimitiveRef = useRef<LiquidityZonesPrimitive | null>(null)
  const sessionLiquidityPrimitiveRef =
    useRef<SessionLiquidityPrimitive | null>(null)
  const crowdLiquidityPrimitiveRef =
    useRef<CrowdLiquidityPrimitive | null>(null)
  const structureFvgPrimitiveRef = useRef<StructureFvgPrimitive | null>(null)
  const setBuyEvalRef = useRef<(v: BuySignalEvaluation) => void>(() => {})
  const setPreSweepEvalRef = useRef<(v: PreSweepRunEvaluation) => void>(
    () => {},
  )
  const [buyEvaluation, setBuyEvaluation] = useState<BuySignalEvaluation>(() =>
    idleBuyEvaluation(),
  )
  const [preSweepEvaluation, setPreSweepEvaluation] =
    useState<PreSweepRunEvaluation>(() =>
      evaluatePreSweepRunTowardEqh([], [], [], { chartIs1m: false }),
    )
  const [status, setStatus] = useState<ConnectionStatus>({
    connected: false,
  })

  const handleStatus = useCallback((s: ConnectionStatus) => {
    setStatus(s)
  }, [])

  useEffect(() => {
    setBuyEvalRef.current = setBuyEvaluation
    setPreSweepEvalRef.current = setPreSweepEvaluation
  }, [])

  const syncChart = useCallback(() => {
    const client = clientRef.current
    if (!client || !seriesRef.current) {
      return
    }
    const data = client.getBuffer().toChart() as {
      time: UTCTimestamp
      open: number
      high: number
      low: number
      close: number
    }[]
    if (data.length === 0) {
      hadDataRef.current = false
      lastLenRef.current = 0
      firstTimeRef.current = undefined
      lastTimeRef.current = undefined
      liquidityPrimitiveRef.current?.setZones([], [])
      sessionLiquidityPrimitiveRef.current?.setLevels([])
      crowdLiquidityPrimitiveRef.current?.clear()
      structureFvgPrimitiveRef.current?.setModel(null)
      setBuyEvalRef.current({
        ...idleBuyEvaluation(),
        mode:
          timeframeRef.current === '1m' ? 'scalp_1m' : 'swing_15m',
      })
      setPreSweepEvalRef.current(
        evaluatePreSweepRunTowardEqh([], [], [], {
          chartIs1m: timeframeRef.current === '1m',
        }),
      )
      return
    }
    const s = seriesRef.current
    const liq = liquidityPrimitiveRef.current
    const firstT = data[0]!.time
    const lastT = data[data.length - 1]!.time
    const sameShape =
      data.length === lastLenRef.current &&
      firstTimeRef.current === firstT &&
      lastTimeRef.current === lastT
    if (sameShape) {
      s.update(data[data.length - 1]!)
    } else {
      s.setData(data)
      lastLenRef.current = data.length
      firstTimeRef.current = firstT
      lastTimeRef.current = lastT
    }
    if (!hadDataRef.current) {
      chartRef.current?.timeScale().fitContent()
      hadDataRef.current = true
    }
    const sess = sessionLiquidityPrimitiveRef.current
    const raws = client.getBuffer().getSortedRaws()

    let markedEqh: LiquidityZone[] = []
    let markedEql: LiquidityZone[] = []
    if (liq) {
      if (raws.length >= 5) {
        const lastBar = raws[raws.length - 1]!
        const barsEq = raws.map((c) => ({
          time: c.epoch,
          high: c.high,
          low: c.low,
        }))
        const { eqh, eql } = detectLiquidityZones(barsEq, lastBar.epoch, {})
        markedEqh = markZonesSwept(barsEq, eqh)
        markedEql = markZonesSwept(barsEq, eql)
        liq.setZones(markedEqh, markedEql)
      } else {
        liq.setZones([], [])
      }
    }

    const ohlcAll = raws.map((c) => ({
      time: c.epoch,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    }))
    const buyMode =
      timeframeRef.current === '1m' ? 'scalp_1m' : 'swing_15m'
    setBuyEvalRef.current(
      evaluateBuySignal(ohlcAll, markedEqh, markedEql, {
        timeframeSupported:
          timeframeRef.current === '15m' ||
          timeframeRef.current === '1m',
        mode: buyMode,
      }),
    )
    setPreSweepEvalRef.current(
      evaluatePreSweepRunTowardEqh(ohlcAll, markedEqh, markedEql, {
        chartIs1m: timeframeRef.current === '1m',
      }),
    )

    if (sess && raws.length > 0) {
      const barsSession = raws.map((c) => ({
        time: c.epoch,
        high: c.high,
        low: c.low,
      }))
      sess.setLevels(buildSessionLiquidityLevels(barsSession))
    } else if (sess) {
      sess.setLevels([])
    }

    const crowd = crowdLiquidityPrimitiveRef.current
    if (crowd) {
      if (timeframeRef.current === '15m' && raws.length >= 10) {
        const barsCrowd = raws.map((c) => ({
          time: c.epoch,
          high: c.high,
          low: c.low,
        }))
        crowd.setTrendlines(buildTrendlineLiquidity(barsCrowd))
        crowd.setRetailBands(
          buildRetailLiquidityBands(barsCrowd, { levelsEachSide: 3 }),
        )
      } else {
        crowd.clear()
      }
    }

    const structurePrim = structureFvgPrimitiveRef.current
    if (structurePrim) {
      if (
        (timeframeRef.current === '15m' ||
          timeframeRef.current === '1m') &&
        raws.length >= 5
      ) {
        const ohlc = raws.map((c) => ({
          time: c.epoch,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
        const barsStruct = raws.map((c) => ({
          time: c.epoch,
          high: c.high,
          low: c.low,
        }))
        const priceHi = Math.max(...ohlc.map((o) => o.high))
        const priceLo = Math.min(...ohlc.map((o) => o.low))
        structurePrim.setModel({
          fvgs: detectFvgs(ohlc, 8),
          mss: detectLatestMssHint(barsStruct, 1),
          priceHi,
          priceLo,
          tEnd: raws[raws.length - 1]!.epoch,
        })
      } else {
        structurePrim.setModel(null)
      }
    }
  }, [])

  useEffect(() => {
    hadDataRef.current = false
    lastLenRef.current = 0
    firstTimeRef.current = undefined
    lastTimeRef.current = undefined
    const el = containerRef.current
    if (!el) {
      return
    }
    const tf = getTimeframeById(timeframeId)
    const config = withGranularity(getDerivConfig(), tf.granularitySec)
    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: chartBg },
        textColor: '#a1a1aa',
        fontSize: 12,
        fontFamily:
          "ui-sans-serif, system-ui, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif",
      },
      autoSize: false,
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.12)' },
      timeScale: { borderColor: 'rgba(255,255,255,0.12)' },
      grid: {
        vertLines: { color: grid, visible: false },
        horzLines: { color: grid },
      },
    })
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#22c55e',
      downColor: '#f87171',
      borderUpColor: '#16a34a',
      borderDownColor: '#dc2626',
      wickUpColor: '#4ade80',
      wickDownColor: '#fca5a5',
    })
    const liqPrimitive = new LiquidityZonesPrimitive()
    liquidityPrimitiveRef.current = liqPrimitive
    series.attachPrimitive(liqPrimitive)
    const sessionPrimitive = new SessionLiquidityPrimitive()
    sessionLiquidityPrimitiveRef.current = sessionPrimitive
    series.attachPrimitive(sessionPrimitive)
    const crowdPrimitive = new CrowdLiquidityPrimitive()
    crowdLiquidityPrimitiveRef.current = crowdPrimitive
    series.attachPrimitive(crowdPrimitive)
    const structurePrimitive = new StructureFvgPrimitive()
    structureFvgPrimitiveRef.current = structurePrimitive
    series.attachPrimitive(structurePrimitive)
    chartRef.current = chart
    seriesRef.current = series

    const ro = new ResizeObserver(() => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w > 0 && h > 0) {
        chart.resize(w, h)
      }
    })
    ro.observe(el)
    const w0 = el.clientWidth
    const h0 = el.clientHeight
    if (w0 > 0 && h0 > 0) {
      chart.resize(w0, h0)
    }

    const client = createDerivCandleClient(config, {
      onStatus: handleStatus,
    })
    clientRef.current = client
    const unsub = client.subscribe(syncChart)
    client.start()
    lastLenRef.current = 0
    firstTimeRef.current = undefined
    lastTimeRef.current = undefined

    return () => {
      unsub()
      client.stop()
      clientRef.current = null
      ro.disconnect()
      series.detachPrimitive(structurePrimitive)
      structureFvgPrimitiveRef.current = null
      series.detachPrimitive(crowdPrimitive)
      crowdLiquidityPrimitiveRef.current = null
      series.detachPrimitive(sessionPrimitive)
      sessionLiquidityPrimitiveRef.current = null
      series.detachPrimitive(liqPrimitive)
      liquidityPrimitiveRef.current = null
      seriesRef.current = null
      chart.remove()
      chartRef.current = null
    }
  }, [handleStatus, syncChart, timeframeId])

  const handleTimeframeClick = (id: TimeframeId) => {
    setTimeframeId(id)
  }

  const handleKeyDownTimeframe = (
    e: KeyboardEvent<HTMLButtonElement>,
    id: TimeframeId,
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handleTimeframeClick(id)
    }
  }

  const activeTf = getTimeframeById(timeframeId)

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 text-left">
      <header className="mb-4 flex flex-col gap-1 border-b border-zinc-800 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
          Boom 1000 (Deriv)
        </h1>
        <p className="text-sm text-zinc-500">
          Свечи {activeTf.label}. На графике: PDH/PDL и сессии (GMT); на{' '}
          <strong className="font-medium text-zinc-400">15M и 1M</strong> —
          EQH/EQL (на 1M — более «микро»); структура/FVG-подсказки на 15M и 1M;
          тренды/круглые уровни — только 15M. Ниже — отдельные модели BUY для 15M
          свинга и 1M скальпа (переключатель таймфрейма меняет расчёт панели).
        </p>
        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Таймфрейм"
        >
          {TIMEFRAMES.map((tf) => {
            const selected = tf.id === timeframeId
            return (
              <button
                key={tf.id}
                type="button"
                role="tab"
                id={`tf-tab-${tf.id}`}
                aria-selected={selected}
                aria-controls="boom-chart-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => {
                  handleTimeframeClick(tf.id)
                }}
                onKeyDown={(e) => {
                  handleKeyDownTimeframe(e, tf.id)
                }}
                className={
                  selected
                    ? 'rounded-md border border-violet-500/50 bg-violet-500/15 px-3 py-1.5 text-sm font-medium text-violet-200'
                    : 'rounded-md border border-zinc-700 bg-zinc-900/60 px-3 py-1.5 text-sm text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                }
              >
                {tf.label}
              </button>
            )
          })}
        </div>
        <p
          className="text-sm"
          role="status"
          aria-live="polite"
        >
          {status.connected ? (
            <span className="text-emerald-400/90">Подключено</span>
          ) : (
            <span className="text-amber-500/90">Соединение…</span>
          )}
          {status.lastError ? (
            <span className="ml-2 text-red-400/90" title={status.lastError}>
              — {status.lastError}
            </span>
          ) : null}
        </p>
      </header>
      <div
        ref={containerRef}
        id="boom-chart-panel"
        role="tabpanel"
        aria-labelledby={`tf-tab-${timeframeId}`}
        className="h-[min(70vh,640px)] w-full min-h-[400px] overflow-hidden rounded-lg border border-zinc-800 shadow-lg shadow-black/30"
        aria-label={`Свечи ${activeTf.label}, Boom 1000`}
      />
      <details className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-sm text-zinc-300">
        <summary className="cursor-pointer select-none font-medium text-zinc-200 outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60 rounded-sm">
          Sweep vs breakout — что проверять на графике
        </summary>
        <div className="mt-3 space-y-4 border-t border-zinc-800/80 pt-3">
          <section>
            <p className="mb-2 font-medium text-zinc-100">
              Ложный пробой (sweep)
            </p>
            <ul className="list-disc space-y-1 pl-5 text-zinc-400">
              <li>Цена быстро вернулась за уровень, закрепления нет.</li>
              <li>Длинная тень за уровень, тело у уровня или внутри.</li>
              <li>Следующая свеча часто противоположного цвета (отбой).</li>
            </ul>
          </section>
          <section>
            <p className="mb-2 font-medium text-zinc-100">
              Истинный breakout
            </p>
            <ul className="list-disc space-y-1 pl-5 text-zinc-400">
              <li>Тело проходит и держится за уровнем.</li>
              <li>Следующие свечи продолжают в ту же сторону.</li>
              <li>Вход «по пробою» без возврата — не торговать контр-трендом к этому движению.</li>
            </ul>
          </section>
          <section>
            <p className="mb-2 font-medium text-zinc-100">
              Цепочка после sweep (идеальная модель)
            </p>
            <ol className="list-decimal space-y-1 pl-5 text-zinc-400">
              <li>Сбор ликвидности (зона EQ / PDH / PDL и т.д.).</li>
              <li>MSS — сдвиг структуры (HH-HL ↔ LH-LL); на графике — лишь подсказка по свингам.</li>
              <li>
                Displacement — сильные свечи с направлением, не «мясорубка» после спайка.
              </li>
              <li>FVG — зона для ретеста (на графике подсвечиваются последние).</li>
              <li>Вход только если совпали ваш POI и правила стопа за экстремумом sweep.</li>
            </ol>
          </section>
          <section>
            <p className="mb-2 font-medium text-zinc-100">
              Альтернатива (спекулятивно): движение к ликвидности до sweep EQH
            </p>
            <ul className="list-disc space-y-1 pl-5 text-zinc-400">
              <li>
                Идея — войти до sweep EQH и закрыться у цели ниже зоны (не после разворота).
              </li>
              <li>
                На синтетике спайки чаще бьют SL под EQL; R/R часто хуже, чем у Alchemy.
              </li>
              <li>
                Отдельная панель под графиком на 1M — только как напоминание условий, не сигнал.
              </li>
            </ul>
          </section>
          <p className="text-zinc-500">
            На синтетике время сессий менее важно; связка паттерна и структуры всё равно
            актуальна. Не входите до подтверждения и не игнорируйте старший ТФ при появлении
            второго таймфрейма в приложении.
          </p>
        </div>
      </details>
      <BuySignalPanel
        evaluation={buyEvaluation}
        timeframeLabel={activeTf.label}
      />
      <PreSweepRunPanel evaluation={preSweepEvaluation} />
    </div>
  )
}

export default Boom1000Chart
