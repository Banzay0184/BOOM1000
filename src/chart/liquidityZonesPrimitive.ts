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
import type { LiquidityZone } from '../analytics/eqLevels'

const createRenderer = (
  chart: IChartApiBase<Time>,
  series: ISeriesApi<'Candlestick', Time>,
  getZones: () => LiquidityZone[],
): IPrimitivePaneRenderer => ({
  draw(target: CanvasRenderingTarget2D) {
    const zones = getZones()
    if (zones.length === 0) {
      return
    }
    target.useMediaCoordinateSpace((scope) => {
      const ctx = scope.context
      for (const z of zones) {
        const x1 = chart.timeScale().timeToCoordinate(z.tFrom as Time)
        const x2 = chart.timeScale().timeToCoordinate(z.tTo as Time)
        if (x1 === null || x2 === null) {
          continue
        }
        const yTop = series.priceToCoordinate(z.zoneTop)
        const yBottom = series.priceToCoordinate(z.zoneBottom)
        if (yTop === null || yBottom === null) {
          continue
        }
        const left = Math.min(x1, x2)
        const w = Math.abs(x2 - x1)
        const top = Math.min(yTop, yBottom)
        const h = Math.abs(yTop - yBottom)
        if (w < 1 || h < 1) {
          continue
        }
        if (z.swept) {
          if (z.kind === 'eqh') {
            ctx.fillStyle = 'rgba(100, 80, 120, 0.22)'
          } else {
            ctx.fillStyle = 'rgba(55, 90, 120, 0.22)'
          }
        } else if (z.kind === 'eqh') {
          ctx.fillStyle = 'rgba(167, 139, 250, 0.16)'
        } else {
          ctx.fillStyle = 'rgba(96, 165, 250, 0.16)'
        }
        ctx.fillRect(left, top, w, h)

        if (w >= 36 && h >= 14) {
          const label = z.kind === 'eqh' ? 'EQH' : 'EQL'
          const cx = left + w * 0.5
          const cy = top + h * 0.5
          ctx.font = '600 12px system-ui, "Segoe UI", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.lineWidth = 3
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
          ctx.strokeText(label, cx, cy)
          if (z.swept) {
            ctx.fillStyle = 'rgba(180, 180, 190, 0.85)'
          } else if (z.kind === 'eqh') {
            ctx.fillStyle = 'rgba(237, 233, 254, 0.95)'
          } else {
            ctx.fillStyle = 'rgba(219, 234, 254, 0.95)'
          }
          ctx.fillText(label, cx, cy)
        }
      }
    })
  },
})

class LiquidityPaneView implements IPrimitivePaneView {
  private readonly chart: IChartApiBase<Time>

  private readonly series: ISeriesApi<'Candlestick', Time>

  private readonly getZones: () => LiquidityZone[]

  constructor(
    chart: IChartApiBase<Time>,
    series: ISeriesApi<'Candlestick', Time>,
    getZones: () => LiquidityZone[],
  ) {
    this.chart = chart
    this.series = series
    this.getZones = getZones
  }

  zOrder() {
    return 'bottom' as const
  }

  renderer(): IPrimitivePaneRenderer | null {
    return createRenderer(this.chart, this.series, this.getZones)
  }
}

export class LiquidityZonesPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApiBase<Time> | null = null

  private _requestUpdate: (() => void) | null = null

  private _zones: LiquidityZone[] = []

  private _paneView: LiquidityPaneView | null = null

  private _onRange: (() => void) | null = null

  setZones(eqh: LiquidityZone[], eql: LiquidityZone[]) {
    this._zones = [...eqh, ...eql]
    this._requestUpdate?.()
  }

  getZones: () => LiquidityZone[] = () => this._zones

  updateAllViews() {
    this._requestUpdate?.()
  }

  attached(param: SeriesAttachedParameter<Time, 'Candlestick'>) {
    this._chart = param.chart
    this._requestUpdate = param.requestUpdate
    this._paneView = new LiquidityPaneView(
      param.chart,
      param.series,
      this.getZones,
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
