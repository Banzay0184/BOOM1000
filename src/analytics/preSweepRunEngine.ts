/**
 * Спекулятивная модель «заработать НА движении к ликвидности» (до sweep EQH).
 * Не Alchemy: вход до подтверждённого sweep; на Boom 1000 выше риск спайков.
 */

import type { LiquidityZone } from './eqLevels'
import { findSwingHighs, findSwingLows } from './eqLevels'
import type { OhlcBar } from './fvgDetect'

export type PreSweepRunHeadline =
  | 'inactive_tf'
  | 'no_data'
  | 'no_zones'
  | 'no_eql_near'
  | 'no_eqh_above'
  | 'off_corridor'
  | 'fresh_eql_sweep'
  | 'speculative_partial'
  | 'speculative_ready'

export type PreSweepRunChecklist = {
  /** Между EQL и EQH, ближе к EQL (доля коридора). */
  priceBetweenZonesTowardEql: boolean
  /** 1M: последние свинги HL + HH или запасной мини-тренд. */
  microUptrendHlHh: boolean
  /** Нет недавнего sweep EQL (последние N баров). */
  noFreshEqlSweep: boolean
  /** EQH выше цели, расстояние «разумное», не упёрлись в зону. */
  eqhLiquidityTargetOk: boolean
  /** Импульс вверх по последним барам. */
  impulseUpRecent: boolean
  /** R/R ≥ 1.2 (на этой модели часто хуже — честно помечаем). */
  rrMinOk: boolean
}

export type PreSweepRunLevels = {
  entry: number
  sl: number
  tp: number
  risk: number
  reward: number
  rr: number
  eqlLinePrice: number
  eqhLinePrice: number
}

export type PreSweepRunEvaluation = {
  headline: PreSweepRunHeadline
  checklist: PreSweepRunChecklist
  levels: PreSweepRunLevels | null
  passedCount: number
  totalChecks: number
  summaryLine: string
  notes: string[]
}

/** Минимальный R/R для «зелёной» галочки в чек-листе (на практике часто не добивается). */
export const PRE_SWEEP_MIN_RR = 1.2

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

const nearestEqhAbove = (
  eqhZones: LiquidityZone[],
  close: number,
): LiquidityZone | null => {
  let best: LiquidityZone | null = null
  let bestGap = Number.POSITIVE_INFINITY
  for (const z of eqhZones) {
    const ref = z.zoneBottom
    if (ref <= close) {
      continue
    }
    const gap = ref - close
    if (gap < bestGap) {
      bestGap = gap
      best = z
    }
  }
  return best
}

const fallbackMiniTrendUp = (bars: OhlcBar[]): boolean => {
  const slice = bars.slice(-9)
  if (slice.length < 5) {
    return false
  }
  let greens = 0
  let reds = 0
  for (const b of slice) {
    if (b.close > b.open) {
      greens += 1
    } else if (b.close < b.open) {
      reds += 1
    }
  }
  const first = slice[0]!
  const last = slice[slice.length - 1]!
  return greens >= reds && last.close > first.close
}

const microUptrendHlHh = (bars: OhlcBar[]): boolean => {
  if (bars.length < 18) {
    return false
  }
  const bf = bars.map((b) => ({
    time: b.time,
    high: b.high,
    low: b.low,
  }))
  const k = 1
  const lows = findSwingLows(bf, k)
  const highs = findSwingHighs(bf, k)
  if (lows.length >= 3 && highs.length >= 3) {
    const l3 = lows.slice(-3).map((x) => x.price)
    const h3 = highs.slice(-3).map((x) => x.price)
    const lowsOk = l3[1]! > l3[0]! && l3[2]! > l3[1]!
    const highsOk = h3[1]! > h3[0]! && h3[2]! > h3[1]!
    if (lowsOk && highsOk) {
      return true
    }
  }
  return fallbackMiniTrendUp(bars)
}

const impulseUpRecent = (bars: OhlcBar[]): boolean => {
  const slice = bars.slice(-6)
  let strongGreen = 0
  for (const b of slice) {
    const body = b.close - b.open
    const range = b.high - b.low
    if (body > 0 && range > 1e-12 && body / range >= 0.46) {
      strongGreen += 1
    }
  }
  return strongGreen >= 2
}

const emptyChecklist = (): PreSweepRunChecklist => ({
  priceBetweenZonesTowardEql: false,
  microUptrendHlHh: false,
  noFreshEqlSweep: false,
  eqhLiquidityTargetOk: false,
  impulseUpRecent: false,
  rrMinOk: false,
})

export type EvaluatePreSweepRunOpts = {
  /** Считаем только на 1M — на 15M панель неактивна. */
  chartIs1m: boolean
  sweepRecentMaxBars?: number
}

export const evaluatePreSweepRunTowardEqh = (
  ohlc: OhlcBar[],
  eqhZones: LiquidityZone[],
  eqlZones: LiquidityZone[],
  opts: EvaluatePreSweepRunOpts,
): PreSweepRunEvaluation => {
  const notes: string[] = [
    'Это не Alchemy: вы играете на движении к ликвидности до sweep EQH. На Boom 1000 спайки чаще выбивают SL.',
  ]
  const checklist = emptyChecklist()
  const totalChecks = 6

  if (!opts.chartIs1m) {
    return {
      headline: 'inactive_tf',
      checklist,
      levels: null,
      passedCount: 0,
      totalChecks,
      summaryLine: 'Модель «до sweep» считается только на графике 1M.',
      notes: [
        ...notes,
        'Переключитесь на 1M, чтобы увидеть чек-лист и уровни спекулятивного сценария.',
      ],
    }
  }

  if (ohlc.length < 24) {
    return {
      headline: 'no_data',
      checklist,
      levels: null,
      passedCount: 0,
      totalChecks,
      summaryLine: 'Мало 1M свечей для оценки «движения к EQH».',
      notes,
    }
  }

  if (eqhZones.length === 0 || eqlZones.length === 0) {
    return {
      headline: 'no_zones',
      checklist,
      levels: null,
      passedCount: 0,
      totalChecks,
      summaryLine: 'Нет EQH/EQL зон — модель не применима.',
      notes,
    }
  }

  const bars = [...ohlc].sort((a, b) => a.time - b.time)
  const close = bars[bars.length - 1]!.close
  const recentSweepBars = opts.sweepRecentMaxBars ?? 6

  const primaryEql = pickPrimaryEql(eqlZones, close, 0.0048)
  if (!primaryEql) {
    notes.push('Цена не у релевантного EQL (допуск по вертикали ~0.48%).')
    return {
      headline: 'no_eql_near',
      checklist,
      levels: null,
      passedCount: 0,
      totalChecks,
      summaryLine: '🟠 Нужна цена у голубой EQL — вход «из середины» здесь не считается.',
      notes,
    }
  }

  const eqhAbove = nearestEqhAbove(eqhZones, close)
  if (!eqhAbove) {
    notes.push('Нет EQH выше текущей цели — некуда «бежать» за ликвидностью.')
    return {
      headline: 'no_eqh_above',
      checklist,
      levels: null,
      passedCount: 0,
      totalChecks,
      summaryLine: '🟠 Нет зоны EQH выше цены — сценарий «к sweep» не строится.',
      notes,
    }
  }

  const loLine = primaryEql.linePrice
  const hiLine = eqhAbove.linePrice
  const denom = hiLine - loLine
  const corridorOk =
    denom > close * 0.00012 &&
    close > loLine + close * 0.00002 &&
    close < hiLine - close * 0.000035
  const ratio = corridorOk ? (close - loLine) / denom : -1
  checklist.priceBetweenZonesTowardEql =
    corridorOk && ratio >= 0.05 && ratio <= 0.62

  const sweepHit = findSweepAgainstEql(bars, primaryEql, 28)
  const barsSinceSweep = sweepHit ? bars.length - 1 - sweepHit.idx : 999
  checklist.noFreshEqlSweep =
    sweepHit === null || barsSinceSweep >= recentSweepBars

  const gapToEqh = eqhAbove.zoneBottom - close
  checklist.eqhLiquidityTargetOk =
    gapToEqh >= close * 0.00018 && gapToEqh <= close * 0.008

  checklist.microUptrendHlHh = microUptrendHlHh(bars)
  checklist.impulseUpRecent = impulseUpRecent(bars)

  const slDeep = Math.max(close * 0.00105, close * 1e-9)
  const tpPad = Math.max(close * 0.00052, close * 1e-9)
  const entry = close
  const sl = primaryEql.zoneBottom - slDeep
  const tp = eqhAbove.zoneBottom - tpPad

  const risk = entry - sl
  const reward = tp - entry
  const rr = risk > 0 && reward > 0 ? reward / risk : 0

  checklist.rrMinOk = rr >= PRE_SWEEP_MIN_RR

  let levels: PreSweepRunLevels | null = null
  if (risk > 0 && reward > 0 && entry > sl && tp > entry) {
    levels = {
      entry,
      sl,
      tp,
      risk,
      reward,
      rr,
      eqlLinePrice: primaryEql.linePrice,
      eqhLinePrice: eqhAbove.linePrice,
    }
  } else {
    notes.push(
      'Уровни SL/TP не сошлись (проверьте расположение зон относительно цены).',
    )
  }

  const passedCount = [
    checklist.priceBetweenZonesTowardEql,
    checklist.microUptrendHlHh,
    checklist.noFreshEqlSweep,
    checklist.eqhLiquidityTargetOk,
    checklist.impulseUpRecent,
    checklist.rrMinOk,
  ].filter(Boolean).length

  if (!checklist.priceBetweenZonesTowardEql) {
    notes.push(
      'Цена не в коридоре EQL→EQH «ближе к EQL» (доля пути по линиям зон).',
    )
  }
  if (sweepHit && barsSinceSweep < recentSweepBars) {
    notes.push(
      `Недавний sweep EQL (${barsSinceSweep} бар назад) — модель «до sweep» обычно ждёт отсутствия свежего выноса.`,
    )
  }
  if (!checklist.rrMinOk && levels) {
    notes.push(
      `R/R 1:${levels.rr.toFixed(2)} ниже комфортных ${PRE_SWEEP_MIN_RR} — типично для «до sweep» (широкий SL за EQL, узкий TP перед EQH). Уменьшайте объём.`,
    )
  }

  if (sweepHit && barsSinceSweep < recentSweepBars) {
    return {
      headline: 'fresh_eql_sweep',
      checklist,
      levels,
      passedCount,
      totalChecks,
      summaryLine:
        '🟠 Свежий sweep EQL — ждите «чистый» коридор или смотрите Alchemy после структуры.',
      notes,
    }
  }

  if (!checklist.priceBetweenZonesTowardEql) {
    return {
      headline: 'off_corridor',
      checklist,
      levels,
      passedCount,
      totalChecks,
      summaryLine:
        '🟠 Цена вне целевого коридора к EQH — не форсируйте вход «на угадайку».',
      notes,
    }
  }

  if (passedCount >= 5 && checklist.rrMinOk && levels) {
    return {
      headline: 'speculative_ready',
      checklist,
      levels,
      passedCount,
      totalChecks,
      summaryLine: `🟠 Спекулятивно: движение к EQH · чек ${passedCount}/${totalChecks} · R/R 1:${levels.rr.toFixed(2)} (лот меньше).`,
      notes,
    }
  }

  return {
    headline: 'speculative_partial',
    checklist,
    levels,
    passedCount,
    totalChecks,
    summaryLine: `🟠 Частичное совпадение (${passedCount}/${totalChecks}) — см. таблицу; без подтверждения Alchemy риск высокий.`,
    notes,
  }
}

export const idlePreSweepRunEvaluation = (): PreSweepRunEvaluation => ({
  headline: 'inactive_tf',
  checklist: emptyChecklist(),
  levels: null,
  passedCount: 0,
  totalChecks: 6,
  summaryLine: 'Ожидание данных…',
  notes: [],
})
