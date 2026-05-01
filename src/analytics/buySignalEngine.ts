/**
 * BUY-система: свинг 15M и скальп 1M (разные пороги displacement / SL / TP / HTF).
 */

import type { LiquidityZone } from './eqLevels'
import type { BodyFvgZone, OhlcBar } from './fvgDetect'
import { detectBodyFvgs } from './fvgDetect'

export type BuySignalMode = 'swing_15m' | 'scalp_1m'

export type BuyChecklist = {
  zoneNearEql: boolean
  sweep: boolean
  mssHigherHigh: boolean
  displacement: boolean
  fvgBody: boolean
  htfBiasOk: boolean
  rrOk: boolean
}

export type BuySignalHeadline =
  | 'no_data'
  | 'wrong_tf'
  | 'waiting_eql'
  | 'waiting_sweep'
  | 'building'
  | 'ready'
  | 'ready_weak_rr'
  | 'blocked_htf'

export type TpSource = 'eqh' | 'scalp_fixed'

export type BuyLevels = {
  sweepLow: number
  slBuffer: number
  sl: number
  entry: number
  tp: number
  risk: number
  reward: number
  rr: number
  eqlLinePrice: number
  tpEqhLinePrice: number
  tpSource?: TpSource
}

export type BuySignalEvaluation = {
  mode: BuySignalMode
  headline: BuySignalHeadline
  checklist: BuyChecklist
  levels: BuyLevels | null
  confidence: 'none' | 'low' | 'medium' | 'high'
  summaryLine: string
  notes: string[]
}

const RR_MIN = 1.5

const emptyChecklist = (): BuyChecklist => ({
  zoneNearEql: false,
  sweep: false,
  mssHigherHigh: false,
  displacement: false,
  fvgBody: false,
  htfBiasOk: false,
  rrOk: false,
})

const clampDist = (close: number, z: LiquidityZone): number => {
  if (close >= z.zoneBottom && close <= z.zoneTop) {
    return 0
  }
  if (close < z.zoneBottom) {
    return z.zoneBottom - close
  }
  return close - z.zoneTop
}

const pickPrimaryEql = (
  eqlZones: LiquidityZone[],
  close: number,
  maxDistFrac: number,
): LiquidityZone | null => {
  if (eqlZones.length === 0) {
    return null
  }
  let best: LiquidityZone | null = null
  let bestD = Number.POSITIVE_INFINITY
  const maxD = Math.max(close * maxDistFrac, close * 1e-9)
  for (const z of eqlZones) {
    const d = clampDist(close, z)
    if (d < bestD) {
      bestD = d
      best = z
    }
  }
  if (best === null || bestD > maxD) {
    return null
  }
  return best
}

const findSweepAgainstEql = (
  bars: OhlcBar[],
  z: LiquidityZone,
  lookback: number,
): { idx: number; sweepLow: number } | null => {
  const lo = Math.max(1, bars.length - lookback)
  for (let i = bars.length - 1; i >= lo; i -= 1) {
    const b = bars[i]!
    if (b.low < z.zoneBottom && b.close >= z.zoneBottom) {
      return { idx: i, sweepLow: b.low }
    }
  }
  return null
}

const medianSorted = (sorted: number[]): number => {
  if (sorted.length === 0) {
    return 0
  }
  const m = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[m]!
    : (sorted[m - 1]! + sorted[m]!) / 2
}

const displacementOkSwing = (
  bars: OhlcBar[],
  afterIdx: number,
): boolean => {
  const slice = bars.slice(Math.max(0, bars.length - 80))
  const bodies = slice
    .map((b) => Math.abs(b.close - b.open))
    .sort((a, b) => a - b)
  const med = medianSorted(bodies)
  const thresh = Math.max(med * 1.65, bars[bars.length - 1]!.close * 0.00035)

  const hi = Math.min(afterIdx + 6, bars.length - 1)
  for (let j = afterIdx + 1; j <= hi; j += 1) {
    const b = bars[j]!
    const body = b.close - b.open
    const range = b.high - b.low
    if (body >= thresh && body > 0) {
      const upperWick = range > 1e-12 ? (b.high - b.close) / range : 0
      if (upperWick <= 0.48) {
        return true
      }
    }
  }
  return false
}

/** Скальп Alchemy: 2+ зелёных подряд, тело ≥52%, верхняя тень ≤42%, сумма тел значима. */
const displacementOkScalp = (bars: OhlcBar[], afterIdx: number): boolean => {
  const ref = bars[bars.length - 1]!.close
  const minBodySum = Math.max(ref * 0.000048, ref * 1e-9)
  let streak = 0
  let bodySum = 0
  const maxJ = Math.min(afterIdx + 8, bars.length - 1)
  for (let j = afterIdx + 1; j <= maxJ; j += 1) {
    const b = bars[j]!
    const body = b.close - b.open
    const range = b.high - b.low
    if (body <= 0) {
      streak = 0
      bodySum = 0
      continue
    }
    const bodyRatio = range > 1e-12 ? body / range : 1
    const upperWick = range > 1e-12 ? (b.high - b.close) / range : 0
    if (bodyRatio >= 0.52 && upperWick <= 0.42) {
      streak += 1
      bodySum += body
      if (streak >= 2 && bodySum >= minBodySum) {
        return true
      }
    } else {
      streak = 0
      bodySum = 0
    }
  }
  return false
}

const mssAlchemyCloseAbovePriorHigh = (
  bars: OhlcBar[],
  sweepIdx: number,
): boolean => {
  if (sweepIdx <= 0 || sweepIdx >= bars.length - 1) {
    return false
  }
  let priorMaxHigh = bars[0]!.high
  for (let i = 1; i < sweepIdx; i += 1) {
    priorMaxHigh = Math.max(priorMaxHigh, bars[i]!.high)
  }
  for (let j = sweepIdx + 1; j < bars.length; j += 1) {
    if (bars[j]!.close > priorMaxHigh) {
      return true
    }
  }
  return false
}

const nearestEqhAbove = (
  eqhZones: LiquidityZone[],
  entry: number,
): LiquidityZone | null => {
  let best: LiquidityZone | null = null
  let bestGap = Number.POSITIVE_INFINITY
  for (const z of eqhZones) {
    const ref = z.zoneBottom
    if (ref <= entry) {
      continue
    }
    const gap = ref - entry
    if (gap < bestGap) {
      bestGap = gap
      best = z
    }
  }
  return best
}

/** Агрегация 1M → 15M (900 c) для прокси тренда старшего ТФ. */
export const aggregateTo15mBars = (bars: OhlcBar[]): OhlcBar[] => {
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const m = new Map<number, OhlcBar>()
  for (const b of sorted) {
    const k = Math.floor(b.time / 900) * 900
    const ex = m.get(k)
    if (!ex) {
      m.set(k, { ...b, time: k })
    } else {
      m.set(k, {
        time: k,
        open: ex.open,
        high: Math.max(ex.high, b.high),
        low: Math.min(ex.low, b.low),
        close: b.close,
      })
    }
  }
  return [...m.values()].sort((a, b) => a.time - b.time)
}

/** Агрегация 1M → 5M для прокси-байаса (GMT-секунды). */
export const aggregateTo5mBars = (bars: OhlcBar[]): OhlcBar[] => {
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const m = new Map<number, OhlcBar>()
  for (const b of sorted) {
    const k = Math.floor(b.time / 300) * 300
    const ex = m.get(k)
    if (!ex) {
      m.set(k, { ...b, time: k })
    } else {
      m.set(k, {
        time: k,
        open: ex.open,
        high: Math.max(ex.high, b.high),
        low: Math.min(ex.low, b.low),
        close: b.close,
      })
    }
  }
  return [...m.values()].sort((a, b) => a.time - b.time)
}

/** Прокси тренда по половинам выборки (не реальный H1/5M без второго потока). */
export const proxyHtfBias = (
  bars: OhlcBar[],
  minBars = 64,
): 'bullish' | 'bearish' | 'neutral' => {
  if (bars.length < minBars) {
    return 'neutral'
  }
  const sorted = [...bars].sort((a, b) => a.time - b.time)
  const mid = Math.floor(sorted.length / 2)
  const avg = (slice: OhlcBar[]) =>
    slice.reduce((s, b) => s + b.close, 0) / Math.max(1, slice.length)
  const aEarly = avg(sorted.slice(0, mid))
  const aLate = avg(sorted.slice(mid))
  const diff = (aLate - aEarly) / Math.max(aEarly, 1e-12)
  if (diff > 0.0012) {
    return 'bullish'
  }
  if (diff < -0.0012) {
    return 'bearish'
  }
  return 'neutral'
}

export const defaultSlBufferPx = (refPrice: number): number => {
  if (!Number.isFinite(refPrice) || refPrice <= 0) {
    return 1e-6
  }
  return refPrice * 0.000115
}

/** Буфер SL для 1M: ~5–7 «пунктов» масштаба цены; углубляется при глубоком sweep. */
const slBufferScalp = (ref: number, sweepLow: number, eqlBottom: number): number => {
  if (!Number.isFinite(ref) || ref <= 0) {
    return 1e-6
  }
  const depth = Math.max(0, eqlBottom - sweepLow)
  if (depth > ref * 0.00017) {
    return ref * 0.000052
  }
  if (depth < ref * 0.000065) {
    return ref * 0.000038
  }
  return ref * 0.000062
}

const implicitScalpFvgMid = (
  bars: OhlcBar[],
  si: number,
  ref: number,
): number | null => {
  const eps = Math.max(ref * 0.000022, ref * 1e-9)
  const sweepClose = bars[si]!.close
  for (let j = si + 1; j <= Math.min(si + 6, bars.length - 1); j += 1) {
    const b = bars[j]!
    if (b.close <= b.open) {
      continue
    }
    if (b.open > sweepClose + eps) {
      return (sweepClose + b.open) / 2
    }
  }
  return null
}

const pickBestBodyFvgScalp = (
  fvgs: BodyFvgZone[],
  sweepTime: number,
  ref: number,
): BodyFvgZone | null => {
  const minH = ref * 0.000018
  const candidates = fvgs.filter(
    (f) =>
      f.kind === 'bullish' &&
      f.tStart >= sweepTime &&
      f.zoneTop - f.zoneBottom >= minH,
  )
  if (candidates.length === 0) {
    return null
  }
  return candidates[candidates.length - 1]!
}

const pickTpScalp = (
  entry: number,
  sl: number,
  eqhZones: LiquidityZone[],
): { tp: number; tpEqhLinePrice: number; tpSource: TpSource } => {
  const risk = entry - sl
  const rrAt = (tp: number) =>
    risk > 0 && tp > entry ? (tp - entry) / risk : 0

  const eqh = nearestEqhAbove(eqhZones, entry)
  if (eqh) {
    const tp = eqh.zoneBottom
    if (rrAt(tp) >= RR_MIN) {
      return {
        tp,
        tpEqhLinePrice: eqh.linePrice,
        tpSource: 'eqh',
      }
    }
  }

  const fracs = [0.000135, 0.000115, 0.000095]
  for (const fr of fracs) {
    const tp = entry + entry * fr
    if (rrAt(tp) >= RR_MIN) {
      return { tp, tpEqhLinePrice: tp, tpSource: 'scalp_fixed' }
    }
  }

  const fallbackTp = eqh?.zoneBottom ?? entry + entry * 0.000115
  return {
    tp: fallbackTp,
    tpEqhLinePrice: eqh?.linePrice ?? fallbackTp,
    tpSource: eqh ? 'eqh' : 'scalp_fixed',
  }
}

export type EvaluateBuySignalOpts = {
  timeframeSupported: boolean
  mode: BuySignalMode
  sweepLookback?: number
}

const evaluateBuySwing15m = (
  ohlc: OhlcBar[],
  eqhZones: LiquidityZone[],
  eqlZones: LiquidityZone[],
  opts: EvaluateBuySignalOpts,
): BuySignalEvaluation => {
  const notes: string[] = []
  const checklist = emptyChecklist()

  if (ohlc.length < 18) {
    return {
      mode: 'swing_15m',
      headline: 'no_data',
      checklist,
      levels: null,
      confidence: 'none',
      summaryLine: 'Недостаточно свечей для расчёта (15M).',
      notes,
    }
  }

  const bars = [...ohlc].sort((a, b) => a.time - b.time)
  const last = bars[bars.length - 1]!
  const close = last.close
  const lookback = opts.sweepLookback ?? 48

  const primaryEql = pickPrimaryEql(eqlZones, close, 0.0045)
  checklist.zoneNearEql = primaryEql !== null
  if (!primaryEql) {
    notes.push(
      'Нет EQL рядом с текущей ценой (допуск ~0.45% до зоны по вертикали).',
    )
    return {
      mode: 'swing_15m',
      headline: 'waiting_eql',
      checklist,
      levels: null,
      confidence: 'none',
      summaryLine: '🟡 Ожидание: подойти к голубой зоне EQL.',
      notes,
    }
  }

  const sweepHit = findSweepAgainstEql(bars, primaryEql, lookback)
  checklist.sweep = sweepHit !== null
  if (!sweepHit) {
    return {
      mode: 'swing_15m',
      headline: 'waiting_sweep',
      checklist,
      levels: null,
      confidence: 'none',
      summaryLine:
        '🟡 У зоны EQL: ждём sweep вниз (тень ниже зоны, закрытие на/выше дна).',
      notes: [
        `EQL ~${primaryEql.linePrice.toFixed(2)} · ${primaryEql.zoneBottom.toFixed(2)}–${primaryEql.zoneTop.toFixed(2)}`,
      ],
    }
  }

  const si = sweepHit.idx
  checklist.mssHigherHigh = mssAlchemyCloseAbovePriorHigh(bars, si)
  checklist.displacement = displacementOkSwing(bars, si)

  const sweepTime = bars[si]!.time
  const bodyFvgsAll = detectBodyFvgs(bars, 24)
  const bullishBodyAfterSweep = bodyFvgsAll.filter(
    (f) =>
      f.kind === 'bullish' &&
      !f.mitigated &&
      f.tStart >= sweepTime &&
      f.zoneTop > f.zoneBottom,
  )
  const chosenFvg =
    bullishBodyAfterSweep.length > 0
      ? bullishBodyAfterSweep[bullishBodyAfterSweep.length - 1]
      : null

  checklist.fvgBody = chosenFvg !== null

  const htf = proxyHtfBias(bars, 64)
  checklist.htfBiasOk = htf !== 'bearish'
  if (htf === 'bearish') {
    notes.push(
      'Прокси HTF по 15M-буферу дал нисходящий уклон — BUY по системе отклоняем.',
    )
  } else if (htf === 'neutral') {
    notes.push(
      'H1 не подключён: прокси по половинам истории текущего ТФ (не замена H1).',
    )
  }

  let levels: BuyLevels | null = null
  let rr = 0

  if (
    checklist.mssHigherHigh &&
    checklist.displacement &&
    chosenFvg &&
    checklist.htfBiasOk
  ) {
    const sweepLow = sweepHit.sweepLow
    const slBuffer = defaultSlBufferPx(close)
    const sl = sweepLow - slBuffer
    const entry = chosenFvg.midpoint
    const tpZ = nearestEqhAbove(eqhZones, entry)
    const tp = tpZ ? tpZ.zoneBottom : NaN

    const risk = entry - sl
    const reward = Number.isFinite(tp) ? tp - entry : NaN
    rr =
      risk > 0 && Number.isFinite(reward) && reward > 0 ? reward / risk : 0

    checklist.rrOk = rr >= RR_MIN

    if (
      risk > 0 &&
      Number.isFinite(reward) &&
      reward > 0 &&
      tpZ &&
      entry > sl
    ) {
      levels = {
        sweepLow,
        slBuffer,
        sl,
        entry,
        tp,
        risk,
        reward,
        rr,
        eqlLinePrice: primaryEql.linePrice,
        tpEqhLinePrice: tpZ.linePrice,
        tpSource: 'eqh',
      }
    } else {
      notes.push(
        'Не удалось посчитать уровни (возможно, нет EQH выше входа для TP).',
      )
    }
  }

  const coreSetup =
    checklist.sweep &&
    checklist.mssHigherHigh &&
    checklist.displacement &&
    checklist.fvgBody

  if (!coreSetup) {
    if (!checklist.mssHigherHigh) {
      notes.push(
        'Alchemy MSS: нет закрытия выше max(high) до свечи sweep — структура вверх не сломана.',
      )
    }
    if (!checklist.displacement) {
      notes.push(
        'Displacement 15M: нужна сильная зелёная свеча (медиана тел ×1.65), верхняя тень ≤48%.',
      )
    }
    if (!checklist.fvgBody) {
      notes.push('Нет бычьего FVG по телам после sweep (немитигированного).')
    }
    return {
      mode: 'swing_15m',
      headline: 'building',
      checklist,
      levels: null,
      confidence: 'low',
      summaryLine:
        '🟡 Sweep есть — добираем MSS ↑, displacement и FVG по телам.',
      notes,
    }
  }

  if (!checklist.htfBiasOk) {
    return {
      mode: 'swing_15m',
      headline: 'blocked_htf',
      checklist,
      levels,
      confidence: 'low',
      summaryLine: '🔴 HTF по прокси медвежий — BUY отклонён.',
      notes,
    }
  }

  if (!levels || !checklist.rrOk) {
    if (levels && rr < RR_MIN) {
      notes.push(
        `R/R ${rr.toFixed(2)} < ${RR_MIN}: сигнал отклонён.`,
      )
    }
    return {
      mode: 'swing_15m',
      headline: 'ready_weak_rr',
      checklist,
      levels,
      confidence: 'medium',
      summaryLine: levels
        ? `⚠️ Почти всё есть, но R/R 1:${rr.toFixed(2)} (нужно ≥ 1:${RR_MIN}).`
        : '⚠️ Уровни или EQH для TP не сходятся.',
      notes,
    }
  }

  const summaryLine = `🟢 BUY 15M · SL ${levels.sl.toFixed(2)} · EN ~${levels.entry.toFixed(2)} · TP ~${levels.tp.toFixed(2)} (EQH) · R/R 1:${levels.rr.toFixed(2)}`

  return {
    mode: 'swing_15m',
    headline: 'ready',
    checklist,
    levels,
    confidence: 'high',
    summaryLine,
    notes,
  }
}

const evaluateBuyScalp1m = (
  ohlc: OhlcBar[],
  eqhZones: LiquidityZone[],
  eqlZones: LiquidityZone[],
  opts: EvaluateBuySignalOpts,
): BuySignalEvaluation => {
  const notes: string[] = []
  const checklist = emptyChecklist()

  if (ohlc.length < 22) {
    return {
      mode: 'scalp_1m',
      headline: 'no_data',
      checklist,
      levels: null,
      confidence: 'none',
      summaryLine: 'Недостаточно 1M свечей для скальп-модели.',
      notes,
    }
  }

  const bars = [...ohlc].sort((a, b) => a.time - b.time)
  const last = bars[bars.length - 1]!
  const close = last.close
  const lookback = opts.sweepLookback ?? 28

  const primaryEql = pickPrimaryEql(eqlZones, close, 0.0035)
  checklist.zoneNearEql = primaryEql !== null
  if (!primaryEql) {
    notes.push('Нет микро-EQL рядом с ценой (допуск ~0.35%).')
    return {
      mode: 'scalp_1m',
      headline: 'waiting_eql',
      checklist,
      levels: null,
      confidence: 'none',
      summaryLine: '🟡 Скальп: ждём цену у голубой EQL на 1M.',
      notes,
    }
  }

  const sweepHit = findSweepAgainstEql(bars, primaryEql, lookback)
  checklist.sweep = sweepHit !== null
  if (!sweepHit) {
    return {
      mode: 'scalp_1m',
      headline: 'waiting_sweep',
      checklist,
      levels: null,
      confidence: 'none',
      summaryLine:
        '🟡 У EQL: sweep 1–2 свечами вниз (тень ниже дна зоны, тело вернулось).',
      notes: [
        `EQL ~${primaryEql.linePrice.toFixed(2)} · ${primaryEql.zoneBottom.toFixed(2)}–${primaryEql.zoneTop.toFixed(2)}`,
      ],
    }
  }

  const si = sweepHit.idx
  checklist.mssHigherHigh = mssAlchemyCloseAbovePriorHigh(bars, si)
  checklist.displacement = displacementOkScalp(bars, si)

  const sweepTime = bars[si]!.time
  const bodyFvgsAll = detectBodyFvgs(bars, 36)
  const ref = close

  let chosenMid: number | null = null
  const bfvg = pickBestBodyFvgScalp(bodyFvgsAll, sweepTime, ref)
  if (bfvg) {
    chosenMid = bfvg.midpoint
  }
  if (chosenMid === null) {
    chosenMid = implicitScalpFvgMid(bars, si, ref)
  }

  checklist.fvgBody = chosenMid !== null

  const fifteenBars = aggregateTo15mBars(bars)
  const htf = proxyHtfBias(fifteenBars, 10)
  checklist.htfBiasOk = htf !== 'bearish'
  if (htf === 'bearish') {
    notes.push(
      'Alchemy HTF: 15M прокси (агрегация 1M→15M) медвежий — BUY скальп только при идеальном сетапе отключён здесь.',
    )
  } else {
    notes.push(
      '15M bias: прокси из синтетических 15M-баров буфера (не отдельный поток Deriv).',
    )
  }

  let levels: BuyLevels | null = null
  let rr = 0

  if (
    checklist.mssHigherHigh &&
    checklist.displacement &&
    chosenMid !== null &&
    checklist.htfBiasOk
  ) {
    const sweepLow = sweepHit.sweepLow
    const slBuffer = slBufferScalp(ref, sweepLow, primaryEql.zoneBottom)
    const sl = sweepLow - slBuffer
    const entry = chosenMid
    const tpPick = pickTpScalp(entry, sl, eqhZones)

    const risk = entry - sl
    const reward = tpPick.tp - entry
    rr = risk > 0 && reward > 0 ? reward / risk : 0

    checklist.rrOk = rr >= RR_MIN

    if (risk > 0 && reward > 0 && entry > sl) {
      levels = {
        sweepLow,
        slBuffer,
        sl,
        entry,
        tp: tpPick.tp,
        risk,
        reward,
        rr,
        eqlLinePrice: primaryEql.linePrice,
        tpEqhLinePrice: tpPick.tpEqhLinePrice,
        tpSource: tpPick.tpSource,
      }
    } else {
      notes.push('Некорректные SL/ENTRY/TP для скальпа (проверьте глубину sweep).')
    }
  }

  const coreSetup =
    checklist.sweep &&
    checklist.mssHigherHigh &&
    checklist.displacement &&
    checklist.fvgBody

  if (!coreSetup) {
    if (!checklist.mssHigherHigh) {
      notes.push(
        'Alchemy MSS: нет закрытия выше max(high) до свечи sweep — вход по Alchemy BUY рано.',
      )
    }
    if (!checklist.displacement) {
      notes.push(
        'Alchemy displacement: 2 зелёные подряд, тело ≥52%, верхняя тень ≤42%, сумма тел значима.',
      )
    }
    if (!checklist.fvgBody) {
      notes.push(
        'Нет узкого FVG по телам или зазора close sweep → open displacement.',
      )
    }
    return {
      mode: 'scalp_1m',
      headline: 'building',
      checklist,
      levels: null,
      confidence: 'low',
      summaryLine:
        '🟡 Sweep на 1M — добираем displacement (2× зелёная), MSS и микро-FVG.',
      notes,
    }
  }

  if (!checklist.htfBiasOk) {
    return {
      mode: 'scalp_1m',
      headline: 'blocked_htf',
      checklist,
      levels,
      confidence: 'low',
      summaryLine: '🔴 15M прокси медвежий — скальп BUY отклонён.',
      notes,
    }
  }

  if (!levels || !checklist.rrOk) {
    if (levels && rr < RR_MIN) {
      notes.push(
        `R/R ${rr.toFixed(2)} < ${RR_MIN}: возьмите дальний TP (EQH) или пропуск.`,
      )
    }
    return {
      mode: 'scalp_1m',
      headline: 'ready_weak_rr',
      checklist,
      levels,
      confidence: 'medium',
      summaryLine: levels
        ? `⚠️ Скальп: R/R 1:${rr.toFixed(2)} — нужно ≥ 1:${RR_MIN} (часто помогает TP на EQH выше).`
        : '⚠️ Уровни скальпа не сошлись.',
      notes,
    }
  }

  const tpTag =
    levels.tpSource === 'scalp_fixed'
      ? `быстрый +${levels.reward.toFixed(2)}`
      : 'EQH'

  const summaryLine = `🟢 BUY scalp 1M · SL ${levels.sl.toFixed(2)} · EN ~${levels.entry.toFixed(2)} · TP ~${levels.tp.toFixed(2)} (${tpTag}) · R/R 1:${levels.rr.toFixed(2)}`

  return {
    mode: 'scalp_1m',
    headline: 'ready',
    checklist,
    levels,
    confidence: 'high',
    summaryLine,
    notes,
  }
}

export const evaluateBuySignal = (
  ohlc: OhlcBar[],
  eqhZones: LiquidityZone[],
  eqlZones: LiquidityZone[],
  opts: EvaluateBuySignalOpts,
): BuySignalEvaluation => {
  const mode = opts.mode

  if (!opts.timeframeSupported) {
    return {
      mode,
      headline: 'wrong_tf',
      checklist: emptyChecklist(),
      levels: null,
      confidence: 'none',
      summaryLine:
        mode === 'scalp_1m'
          ? 'Откройте график 1M для скальп-системы BUY.'
          : 'Откройте график 15M для свинг-системы BUY.',
      notes: [],
    }
  }

  if (mode === 'scalp_1m') {
    return evaluateBuyScalp1m(ohlc, eqhZones, eqlZones, opts)
  }
  return evaluateBuySwing15m(ohlc, eqhZones, eqlZones, opts)
}

export const idleBuyEvaluation = (): BuySignalEvaluation => ({
  mode: 'swing_15m',
  headline: 'no_data',
  checklist: emptyChecklist(),
  levels: null,
  confidence: 'none',
  summaryLine: 'Ожидание данных свечей…',
  notes: [],
})
