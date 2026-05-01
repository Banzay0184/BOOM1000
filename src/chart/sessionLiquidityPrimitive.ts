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
  SessionLiquidityLevel,
  SessionLiquidityPalette,
} from '../analytics/sessionLiquidityLevels'

type PaletteStyle = {
  line: string
  fill: string
  fillSwept: string
  text: string
  textSwept: string
}

const PALETTE: Record<SessionLiquidityPalette, PaletteStyle> = {
  pd: {
    line: '#ca8a04',
    fill: 'rgba(234, 179, 8, 0.14)',
    fillSwept: 'rgba(84, 74, 35, 0.26)',
    text: '#fde047',
    textSwept: '#a8a29e',
  },
  asia: {
    line: '#2563eb',
    fill: 'rgba(59, 130, 246, 0.13)',
    fillSwept: 'rgba(38, 58, 94, 0.26)',
    text: '#93c5fd',
    textSwept: '#94a3b8',
  },
  london: {
    line: '#dc2626',
    fill: 'rgba(239, 68, 68, 0.12)',
    fillSwept: 'rgba(94, 42, 42, 0.26)',
    text: '#fca5a5',
    textSwept: '#94a3b8',
  },
  ny: {
    line: '#16a34a',
    fill: 'rgba(34, 197, 94, 0.12)',
    fillSwept: 'rgba(34, 74, 50, 0.26)',
    text: '#86efac',
    textSwept: '#94a3b8',
  },
}

const createRenderer = (
  chart: IChartApiBase<Time>,
  series: ISeriesApi<'Candlestick', Time>,
  getLevels: () => SessionLiquidityLevel[],
): IPrimitivePaneRenderer => ({
  draw(target: CanvasRenderingTarget2D) {
    const levels = getLevels()
    if (levels.length === 0) {
      return
    }
    target.useMediaCoordinateSpace((scope) => {
      const ctx = scope.context
      const sorted = [...levels].sort(
        (a, b) => a.linePrice - b.linePrice,
      )
      for (const lv of sorted) {
        const x1 = chart.timeScale().timeToCoordinate(lv.tFrom as Time)
        const x2 = chart.timeScale().timeToCoordinate(lv.tTo as Time)
        if (x1 === null || x2 === null) {
          continue
        }
        const yTop = series.priceToCoordinate(lv.zoneTop)
        const yBottom = series.priceToCoordinate(lv.zoneBottom)
        const yLine = series.priceToCoordinate(lv.linePrice)
        if (yTop === null || yBottom === null || yLine === null) {
          continue
        }
        const left = Math.min(x1, x2)
        const w = Math.abs(x2 - x1)
        const top = Math.min(yTop, yBottom)
        const h = Math.abs(yTop - yBottom)
        if (w < 1 || h < 1) {
          continue
        }
        const st = PALETTE[lv.palette]
        ctx.fillStyle = lv.swept ? st.fillSwept : st.fill
        ctx.fillRect(left, top, w, h)

        ctx.beginPath()
        ctx.strokeStyle = lv.swept ? 'rgba(148, 163, 184, 0.7)' : st.line
        ctx.lineWidth = 1.5
        ctx.moveTo(left, yLine)
        ctx.lineTo(left + w, yLine)
        ctx.stroke()

        if (w >= 40 && h >= 10) {
          const cx = left + w * 0.5
          const cy = top + h * 0.5
          ctx.font = '600 11px system-ui, "Segoe UI", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.lineWidth = 2.5
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)'
          ctx.strokeText(lv.label, cx, cy)
          ctx.fillStyle = lv.swept ? st.textSwept : st.text
          ctx.fillText(lv.label, cx, cy)
        }
      }
    })
  },
})

class SessionLiquidityPaneView implements IPrimitivePaneView {
  private readonly chart: IChartApiBase<Time>

  private readonly series: ISeriesApi<'Candlestick', Time>

  private readonly getLevels: () => SessionLiquidityLevel[]

  constructor(
    chart: IChartApiBase<Time>,
    series: ISeriesApi<'Candlestick', Time>,
    getLevels: () => SessionLiquidityLevel[],
  ) {
    this.chart = chart
    this.series = series
    this.getLevels = getLevels
  }

  zOrder() {
    return 'normal' as const
  }

  renderer(): IPrimitivePaneRenderer | null {
    return createRenderer(this.chart, this.series, this.getLevels)
  }
}

export class SessionLiquidityPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApiBase<Time> | null = null

  private _requestUpdate: (() => void) | null = null

  private _levels: SessionLiquidityLevel[] = []

  private _paneView: SessionLiquidityPaneView | null = null

  private _onRange: (() => void) | null = null

  setLevels(levels: SessionLiquidityLevel[]) {
    this._levels = levels
    this._requestUpdate?.()
  }

  getLevels: () => SessionLiquidityLevel[] = () => this._levels

  updateAllViews() {
    this._requestUpdate?.()
  }

  attached(param: SeriesAttachedParameter<Time, 'Candlestick'>) {
    this._chart = param.chart
    this._requestUpdate = param.requestUpdate
    this._paneView = new SessionLiquidityPaneView(
      param.chart,
      param.series,
      this.getLevels,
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
