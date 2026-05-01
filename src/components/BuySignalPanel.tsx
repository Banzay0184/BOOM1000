import { useMemo } from 'react'
import type { BuySignalEvaluation } from '../analytics/buySignalEngine'

type BuySignalPanelProps = {
  evaluation: BuySignalEvaluation
  timeframeLabel: string
}

const CheckMark = ({ ok }: { ok: boolean }) =>
  ok ? (
    <span className="text-emerald-400" aria-label="Да">
      ✓
    </span>
  ) : (
    <span className="text-zinc-600" aria-label="Нет">
      —
    </span>
  )

export const BuySignalPanel = ({
  evaluation,
  timeframeLabel,
}: BuySignalPanelProps) => {
  const isScalp = evaluation.mode === 'scalp_1m'
  const { checklist, levels, confidence, summaryLine, notes, headline } =
    evaluation

  const alchemy = useMemo(() => {
    const keys = [
      checklist.zoneNearEql,
      checklist.sweep,
      checklist.mssHigherHigh,
      checklist.displacement,
      checklist.fvgBody,
      checklist.htfBiasOk,
      checklist.rrOk,
    ]
    const passed = keys.filter(Boolean).length
    const tier =
      passed >= 7 ? 'high' : passed === 6 ? 'medium' : ('low' as const)
    return { passed, total: keys.length, tier }
  }, [checklist])

  const panelTone =
    headline === 'ready'
      ? 'border-emerald-500/35 bg-emerald-950/25'
      : headline === 'blocked_htf' || headline === 'ready_weak_rr'
        ? 'border-amber-500/35 bg-amber-950/20'
        : headline === 'waiting_eql' ||
            headline === 'waiting_sweep' ||
            headline === 'building'
          ? 'border-amber-600/25 bg-zinc-950/80'
          : 'border-zinc-700 bg-zinc-950/60'

  const badge =
    confidence === 'high'
      ? 'bg-emerald-500/20 text-emerald-300'
      : confidence === 'medium'
        ? 'bg-sky-500/18 text-sky-200'
        : confidence === 'low'
          ? 'bg-amber-500/15 text-amber-200'
          : 'bg-zinc-800 text-zinc-400'

  const rows: { n: string; label: string; hint: string; ok: boolean }[] =
    isScalp
      ? [
          {
            n: '1',
            label: 'Микро-EQL',
            hint: 'Голубая зона на 1M (EQ, ≥2 касания)',
            ok: checklist.zoneNearEql,
          },
          {
            n: '2',
            label: 'Sweep',
            hint: 'Тень ниже дна зоны, тело вернулось',
            ok: checklist.sweep,
          },
          {
            n: '3',
            label: 'MSS ↑',
            hint: 'Закрытие выше max(high) до свечи sweep (структура вверх)',
            ok: checklist.mssHigherHigh,
          },
          {
            n: '4',
            label: 'Displacement',
            hint: '2 зелёные подряд: тело ≥52%, верхняя тень ≤42%, сумма тел значима',
            ok: checklist.displacement,
          },
          {
            n: '5',
            label: 'FVG',
            hint: 'Узкий разрыв по телам или зазор sweep→импульс',
            ok: checklist.fvgBody,
          },
          {
            n: '6',
            label: '15M bias',
            hint: 'Агрегация 1M→15M (прокси), не медвежий — фильтр Alchemy HTF',
            ok: checklist.htfBiasOk,
          },
          {
            n: '7',
            label: 'R/R ≥ 1:1.5',
            hint: 'Часто EQH даёт лучший R/R чем фикс. +п.',
            ok: checklist.rrOk,
          },
        ]
      : [
          {
            n: '1',
            label: 'Зона EQL',
            hint: 'Цена у голубой зоны равных минимумов',
            ok: checklist.zoneNearEql,
          },
          {
            n: '2',
            label: 'Sweep',
            hint: 'Тень ниже дна зоны, закрытие на зоне или выше',
            ok: checklist.sweep,
          },
          {
            n: '3',
            label: 'MSS ↑',
            hint: 'Закрытие выше max(high) до sweep (Alchemy MSS)',
            ok: checklist.mssHigherHigh,
          },
          {
            n: '4',
            label: 'Displacement',
            hint: 'Сильная зелёная свеча, верхняя тень ≤48%',
            ok: checklist.displacement,
          },
          {
            n: '5',
            label: 'FVG (тела)',
            hint: 'Имбаланс между телами, вход ~50% зоны',
            ok: checklist.fvgBody,
          },
          {
            n: '6',
            label: 'HTF bias',
            hint: 'Не медвежий (прокси буфера 15M; H1 вручную)',
            ok: checklist.htfBiasOk,
          },
          {
            n: '7',
            label: 'R/R ≥ 1:1.5',
            hint: 'От ENTRY до TP против риска до SL',
            ok: checklist.rrOk,
          },
        ]

  return (
    <section
      className={`mt-4 rounded-xl border px-4 py-4 ${panelTone}`}
      aria-labelledby="buy-signal-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div>
          <h2
            id="buy-signal-heading"
            className="text-base font-semibold tracking-tight text-zinc-100"
          >
            {isScalp
              ? 'Система BUY scalp · 1M'
              : 'Система BUY · 15M свинг'}
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            Boom 1000 · график {timeframeLabel}.{' '}
            {isScalp
              ? 'Скальп: узкий TP или EQH для R/R; 15M bias — прокси из ваших 1M данных (Alchemy HTF).'
              : 'Свинг: классическая цепочка liquidity → MSS → displacement → FVG.'}{' '}
            Исполнение — только вручную на Deriv.
          </p>
        </div>
        <span
          className={`rounded-md px-2.5 py-1 text-xs font-medium ${badge}`}
        >
          {confidence === 'high'
            ? 'Confidence: HIGH'
            : confidence === 'medium'
              ? 'Confidence: MEDIUM'
              : confidence === 'low'
                ? 'Confidence: LOW'
                : 'Нет сигнала'}
        </span>
      </div>

      <p
        className="mt-3 text-sm leading-relaxed text-zinc-200"
        role="status"
        aria-live="polite"
      >
        {summaryLine}
      </p>

      <p
        className="mt-2 text-xs leading-snug text-zinc-500"
        aria-label="Счётчик шагов Alchemy BUY"
      >
        Alchemy BUY (чек-лист):{' '}
        <span className="font-medium text-zinc-400">
          {alchemy.passed}/{alchemy.total}
        </span>
        {alchemy.tier === 'high'
          ? ' — все условия; вход допустим только при вашем подтверждении на графике.'
          : alchemy.tier === 'medium'
            ? ' — почти всё; проверьте R/R и контекст EQH/EQL.'
            : ' — модель неполная; без MSS/displacement/FVG или против HTF не входить.'}
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[320px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
              <th className="py-2 pr-2 font-medium">№</th>
              <th className="py-2 pr-2 font-medium">Условие</th>
              <th className="py-2 pr-2 font-medium">Что проверяем</th>
              <th className="py-2 font-medium text-center">Ок</th>
            </tr>
          </thead>
          <tbody className="text-zinc-300">
            {rows.map((row) => (
              <tr
                key={row.n}
                className="border-b border-zinc-800/60"
              >
                <td className="py-2 pr-2 align-top text-zinc-500">{row.n}</td>
                <td className="py-2 pr-2 align-top font-medium text-zinc-200">
                  {row.label}
                </td>
                <td className="py-2 pr-2 align-top text-zinc-400">{row.hint}</td>
                <td className="py-2 align-top text-center text-base">
                  <CheckMark ok={row.ok} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {levels ? (
        <div className="mt-4 grid gap-3 rounded-lg border border-zinc-800/90 bg-black/25 p-4 sm:grid-cols-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              SL (ниже sweep)
            </p>
            <p className="mt-1 font-mono text-lg text-red-300/95">
              {levels.sl.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Sweep low {levels.sweepLow.toFixed(2)} − буфер{' '}
              {levels.slBuffer.toFixed(2)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              {isScalp ? 'ENTRY (~50% FVG / зазор)' : 'ENTRY (~50% FVG)'}
            </p>
            <p className="mt-1 font-mono text-lg text-sky-300/95">
              {levels.entry.toFixed(2)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              {levels.tpSource === 'scalp_fixed'
                ? 'TP (быстрый +п.)'
                : 'TP (EQH / зона)'}
            </p>
            <p className="mt-1 font-mono text-lg text-violet-300/95">
              {levels.tp.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Риск {levels.risk.toFixed(2)} · Доход {levels.reward.toFixed(2)}{' '}
              · R/R 1:{levels.rr.toFixed(2)}
            </p>
          </div>
        </div>
      ) : null}

      {notes.length > 0 ? (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-zinc-400">
          {notes.map((n, idx) => (
            <li key={idx}>{n}</li>
          ))}
        </ul>
      ) : null}

      <div className="mt-5 border-t border-zinc-800/80 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Чек-лист для ручной проверки
        </p>
        <ul className="mt-2 list-none space-y-1.5 text-sm text-zinc-400">
          {isScalp ? (
            <>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                Микро-EQL / голубая зона; sweep без входа «в лоб»
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                Displacement (2× зелёная, тени); MSS по закрытию выше структуры
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                Узкий FVG или зазор sweep→импульс; TP не жадный (+10–15) или EQH
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                15M не медвежий по прокси (или подтвердите ТФ вручную)
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                R/R ≥ 1:1.5 — иначе пропуск
              </li>
            </>
          ) : (
            <>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                Цена у голубой зоне EQL; sweep тенью ниже зоны
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                MSS up и displacement после sweep
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                FVG по телам; вход не в хай вика
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                H1 не противоречит (вне приложения)
              </li>
              <li className="flex gap-2">
                <span className="text-zinc-600">□</span>
                R/R не ниже 1:1.5
              </li>
            </>
          )}
        </ul>
      </div>

      <p className="mt-4 text-xs leading-snug text-zinc-600">
        {isScalp
          ? 'На 1M решение быстрое: если пункт не совпал — следующая минута. Не ждите +50 пунктов; объём маленьких целей даёт статистику.'
          : 'Алгоритм упрощает расчёт уровней; не торгуйте движение — торгуйте сценарий сбора ликвидности.'}{' '}
        Если хоть один пункт системы не сходится, уровни SL / ENTRY / TP считаются
        недействительными.
      </p>
    </section>
  )
}
