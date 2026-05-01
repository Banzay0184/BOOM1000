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
import type { FvgZone } from '../analytics/fvgDetect'
import type { MssHint } from '../analytics/marketStructureHint'

export type StructureOverlayModel = {
  fvgs: FvgZone[]
  mss: MssHint | null
  priceHi: number
  priceLo: number
  tEnd: number
}

const createRenderer = (
  chart: IChartApiBase<Time>,
  series: ISeriesApi<'Candlestick', Time>,
  getModel: () => StructureOverlayModel | null,
): IPrimitivePaneRenderer => ({
  draw(target: CanvasRenderingTarget2D) {
    const model = getModel()
    if (!model) {
      return
    }
    const { fvgs, mss, priceHi, priceLo, tEnd } = model
    if (fvgs.length === 0 && !mss) {
      return
    }
    target.useMediaCoordinateSpace((scope) => {
      const ctx = scope.context

      const xEnd = chart.timeScale().timeToCoordinate(tEnd as Time)
      if (xEnd === null) {
        return
      }

      for (const z of fvgs) {
        const x1 = chart.timeScale().timeToCoordinate(z.tStart as Time)
        if (x1 === null) {
          continue
        }
        const left = Math.min(x1, xEnd)
        const w = Math.abs(xEnd - x1)
        const yTop = series.priceToCoordinate(z.zoneTop)
        const yBottom = series.priceToCoordinate(z.zoneBottom)
        if (yTop === null || yBottom === null || w < 2) {
          continue
        }
        const top = Math.min(yTop, yBottom)
        const h = Math.abs(yTop - yBottom)
        if (h < 2) {
          continue
        }
        if (z.mitigated) {
          ctx.fillStyle =
            z.kind === 'bullish'
              ? 'rgba(34, 197, 94, 0.05)'
              : 'rgba(239, 68, 68, 0.05)'
        } else if (z.kind === 'bullish') {
          ctx.fillStyle = 'rgba(34, 197, 94, 0.11)'
        } else {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.09)'
        }
        ctx.fillRect(left, top, w, h)

        if (w >= 56 && h >= 14 && !z.mitigated) {
          const cx = left + w * 0.5
          const cy = top + h * 0.5
          const lab = z.kind === 'bullish' ? 'FVG ↑' : 'FVG ↓'
          ctx.font = '600 10px system-ui, "Segoe UI", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.lineWidth = 2
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)'
          ctx.strokeText(lab, cx, cy)
          ctx.fillStyle =
            z.kind === 'bullish' ? 'rgba(187, 247, 208, 0.92)' : '#fecaca'
          ctx.fillText(lab, cx, cy)
        }
      }

      if (mss) {
        const xm = chart.timeScale().timeToCoordinate(mss.time as Time)
        const yHi = series.priceToCoordinate(priceHi)
        const yLo = series.priceToCoordinate(priceLo)
        if (
          xm !== null &&
          yHi !== null &&
          yLo !== null &&
          Math.abs(yHi - yLo) > 12
        ) {
          const topY = Math.min(yHi, yLo)
          const botY = Math.max(yHi, yLo)
          ctx.beginPath()
          ctx.strokeStyle =
            mss.side === 'bullish'
              ? 'rgba(74, 222, 128, 0.55)'
              : 'rgba(248, 113, 113, 0.55)'
          ctx.lineWidth = 1.25
          ctx.setLineDash([6, 5])
          ctx.moveTo(xm, topY)
          ctx.lineTo(xm, botY)
          ctx.stroke()
          ctx.setLineDash([])

          const tag = mss.side === 'bullish' ? 'MSS ↑' : 'MSS ↓'
          ctx.font = '600 11px system-ui, "Segoe UI", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'bottom'
          ctx.lineWidth = 2.5
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)'
          ctx.strokeText(tag, xm, topY - 4)
          ctx.fillStyle =
            mss.side === 'bullish' ? '#86efac' : '#fca5a5'
          ctx.fillText(tag, xm, topY - 4)
        }
      }
    })
  },
})

class StructureFvgPaneView implements IPrimitivePaneView {
  private readonly chart: IChartApiBase<Time>

  private readonly series: ISeriesApi<'Candlestick', Time>

  private readonly getModel: () => StructureOverlayModel | null

  constructor(
    chart: IChartApiBase<Time>,
    series: ISeriesApi<'Candlestick', Time>,
    getModel: () => StructureOverlayModel | null,
  ) {
    this.chart = chart
    this.series = series
    this.getModel = getModel
  }

  zOrder() {
    return 'normal' as const
  }

  renderer(): IPrimitivePaneRenderer | null {
    return createRenderer(this.chart, this.series, this.getModel)
  }
}

export class StructureFvgPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApiBase<Time> | null = null

  private _requestUpdate: (() => void) | null = null

  private _model: StructureOverlayModel | null = null

  private _paneView: StructureFvgPaneView | null = null

  private _onRange: (() => void) | null = null

  setModel(model: StructureOverlayModel | null) {
    this._model = model
    this._requestUpdate?.()
  }

  getModel: () => StructureOverlayModel | null = () => this._model

  updateAllViews() {
    this._requestUpdate?.()
  }

  attached(param: SeriesAttachedParameter<Time, 'Candlestick'>) {
    this._chart = param.chart
    this._requestUpdate = param.requestUpdate
    this._paneView = new StructureFvgPaneView(
      param.chart,
      param.series,
      this.getModel,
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
    this._model = null
  }

  paneViews() {
    return this._paneView ? [this._paneView] : []
  }
}
