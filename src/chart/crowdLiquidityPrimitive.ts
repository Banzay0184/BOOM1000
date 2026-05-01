import type {
  IChartApiBase,
  ISeriesApi,
  ISeriesPrimitive,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts'
import type { CanvasRenderingTarget2D } from 'fancy-canvas'
import type {
  RetailLiquidityBand,
  TrendlineLiquidity,
} from '../analytics/trendlineRetailLiquidity'
import { trendlinePriceAt } from '../analytics/trendlineRetailLiquidity'

const createRenderer = (
  chart: IChartApiBase<Time>,
  series: ISeriesApi<'Candlestick', Time>,
  getTrendlines: () => TrendlineLiquidity[],
  getRetail: () => RetailLiquidityBand[],
): IPrimitivePaneRenderer => ({
  draw(target: CanvasRenderingTarget2D) {
    const tls = getTrendlines()
    const retail = getRetail()
    if (tls.length === 0 && retail.length === 0) {
      return
    }
    target.useMediaCoordinateSpace((scope) => {
      const ctx = scope.context

      for (const tl of tls) {
        const times = [tl.tDrawFrom, tl.tDrawTo]
        const linePrices = times.map((t) => trendlinePriceAt(t, tl))
        let zoneOuter: number[]
        if (tl.kind === 'support') {
          zoneOuter = linePrices.map((lp) => lp - tl.bandPx)
        } else {
          zoneOuter = linePrices.map((lp) => lp + tl.bandPx)
        }

        const coords: { x: number; y: number }[] = []
        const pushCorner = (t: number, price: number) => {
          const x = chart.timeScale().timeToCoordinate(t as Time)
          const y = series.priceToCoordinate(price)
          if (x !== null && y !== null) {
            coords.push({ x, y })
          }
        }

        if (tl.kind === 'support') {
          pushCorner(times[0]!, zoneOuter[0]!)
          pushCorner(times[1]!, zoneOuter[1]!)
          pushCorner(times[1]!, linePrices[1]!)
          pushCorner(times[0]!, linePrices[0]!)
        } else {
          pushCorner(times[0]!, linePrices[0]!)
          pushCorner(times[1]!, linePrices[1]!)
          pushCorner(times[1]!, zoneOuter[1]!)
          pushCorner(times[0]!, zoneOuter[0]!)
        }

        if (coords.length === 4) {
          if (tl.swept) {
            ctx.fillStyle =
              tl.kind === 'support'
                ? 'rgba(120, 90, 60, 0.18)'
                : 'rgba(90, 70, 100, 0.18)'
          } else if (tl.kind === 'support') {
            ctx.fillStyle = 'rgba(245, 158, 11, 0.14)'
          } else {
            ctx.fillStyle = 'rgba(217, 70, 239, 0.11)'
          }
          ctx.beginPath()
          ctx.moveTo(coords[0]!.x, coords[0]!.y)
          for (let i = 1; i < 4; i += 1) {
            ctx.lineTo(coords[i]!.x, coords[i]!.y)
          }
          ctx.closePath()
          ctx.fill()
        }

        const xA = chart.timeScale().timeToCoordinate(times[0]! as Time)
        const xB = chart.timeScale().timeToCoordinate(times[1]! as Time)
        const yLA = series.priceToCoordinate(linePrices[0]!)
        const yLB = series.priceToCoordinate(linePrices[1]!)
        if (
          xA !== null &&
          xB !== null &&
          yLA !== null &&
          yLB !== null &&
          Math.abs(xB - xA) >= 2
        ) {
          ctx.beginPath()
          ctx.strokeStyle = tl.swept
            ? 'rgba(148, 163, 184, 0.65)'
            : tl.kind === 'support'
              ? '#d97706'
              : '#c026d3'
          ctx.lineWidth = 1.75
          ctx.lineJoin = 'round'
          ctx.moveTo(xA, yLA)
          ctx.lineTo(xB, yLB)
          ctx.stroke()

          const span = Math.abs(xB - xA)
          if (span >= 48) {
            const mlx = (xA + xB) / 2
            const mly = (yLA + yLB) / 2
            const tag = tl.kind === 'support' ? 'TL ↑' : 'TL ↓'
            ctx.font = '600 10px system-ui, "Segoe UI", sans-serif'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.lineWidth = 2
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)'
            ctx.strokeText(tag, mlx, mly)
            ctx.fillStyle = tl.swept ? '#94a3b8' : '#fde68a'
            ctx.fillText(tag, mlx, mly)
          }
        }
      }

      for (const rb of retail) {
        const x1 = chart.timeScale().timeToCoordinate(rb.tFrom as Time)
        const x2 = chart.timeScale().timeToCoordinate(rb.tTo as Time)
        if (x1 === null || x2 === null) {
          continue
        }
        const yTop = series.priceToCoordinate(rb.zoneTop)
        const yBottom = series.priceToCoordinate(rb.zoneBottom)
        if (yTop === null || yBottom === null) {
          continue
        }
        const left = Math.min(x1, x2)
        const w = Math.abs(x2 - x1)
        const top = Math.min(yTop, yBottom)
        const h = Math.abs(yTop - yBottom)
        if (w < 1 || h < 2) {
          continue
        }
        if (rb.swept) {
          ctx.fillStyle =
            rb.half === 'above'
              ? 'rgba(55, 75, 72, 0.14)'
              : 'rgba(55, 72, 75, 0.14)'
        } else if (rb.half === 'above') {
          ctx.fillStyle = 'rgba(45, 212, 191, 0.07)'
        } else {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.06)'
        }
        ctx.fillRect(left, top, w, h)

        const lineY = series.priceToCoordinate(rb.roundPrice)
        if (lineY !== null && w >= 60 && h >= 6) {
          ctx.beginPath()
          ctx.strokeStyle = rb.swept
            ? 'rgba(113, 113, 122, 0.35)'
            : 'rgba(45, 212, 191, 0.45)'
          ctx.lineWidth = 1
          ctx.setLineDash([4, 4])
          ctx.moveTo(left, lineY)
          ctx.lineTo(left + w, lineY)
          ctx.stroke()
          ctx.setLineDash([])

          const suffix = rb.half === 'above' ? ' ↑' : ' ↓'
          const cx = left + w * 0.5
          const cy = top + h * 0.5
          ctx.font = '600 10px system-ui, "Segoe UI", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.lineWidth = 2
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)'
          ctx.strokeText(rb.label + suffix, cx, cy)
          ctx.fillStyle = rb.swept ? '#a1a1aa' : '#5eead4'
          ctx.fillText(rb.label + suffix, cx, cy)
        }
      }
    })
  },
})

class CrowdLiquidityPaneView implements IPrimitivePaneView {
  private readonly chart: IChartApiBase<Time>

  private readonly series: ISeriesApi<'Candlestick', Time>

  private readonly getTrendlines: () => TrendlineLiquidity[]

  private readonly getRetail: () => RetailLiquidityBand[]

  constructor(
    chart: IChartApiBase<Time>,
    series: ISeriesApi<'Candlestick', Time>,
    getTrendlines: () => TrendlineLiquidity[],
    getRetail: () => RetailLiquidityBand[],
  ) {
    this.chart = chart
    this.series = series
    this.getTrendlines = getTrendlines
    this.getRetail = getRetail
  }

  zOrder() {
    return 'normal' as const
  }

  renderer(): IPrimitivePaneRenderer | null {
    return createRenderer(
      this.chart,
      this.series,
      this.getTrendlines,
      this.getRetail,
    )
  }
}

export class CrowdLiquidityPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApiBase<Time> | null = null

  private _requestUpdate: (() => void) | null = null

  private _trendlines: TrendlineLiquidity[] = []

  private _retail: RetailLiquidityBand[] = []

  private _paneView: CrowdLiquidityPaneView | null = null

  private _onRange: (() => void) | null = null

  setTrendlines(lines: TrendlineLiquidity[]) {
    this._trendlines = lines
    this._requestUpdate?.()
  }

  setRetailBands(bands: RetailLiquidityBand[]) {
    this._retail = bands
    this._requestUpdate?.()
  }

  clear() {
    this._trendlines = []
    this._retail = []
    this._requestUpdate?.()
  }

  getTrendlines: () => TrendlineLiquidity[] = () => this._trendlines

  getRetail: () => RetailLiquidityBand[] = () => this._retail

  updateAllViews() {
    this._requestUpdate?.()
  }

  attached(param: SeriesAttachedParameter<Time, 'Candlestick'>) {
    this._chart = param.chart
    this._requestUpdate = param.requestUpdate
    this._paneView = new CrowdLiquidityPaneView(
      param.chart,
      param.series,
      this.getTrendlines,
      this.getRetail,
    )
    const onRange = () => {
      param.requestUpdate()
    }
    this._onRange = onRange
    param.chart.timeScale().subscribeVisibleTimeRangeChange(onRange)
  }

  detached() {
    if (this._chart && this._onRange) {
      this._chart.timeScale().unsubscribeVisibleTimeRangeChange(this._onRange)
    }
    this._onRange = null
    this._chart = null
    this._requestUpdate = null
    this._paneView = null
  }

  paneViews() {
    return this._paneView ? [this._paneView] : []
  }
}
