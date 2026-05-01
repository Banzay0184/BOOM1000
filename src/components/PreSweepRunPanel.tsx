import {
  PRE_SWEEP_MIN_RR,
  type PreSweepRunEvaluation,
} from '../analytics/preSweepRunEngine'

type PreSweepRunPanelProps = {
  evaluation: PreSweepRunEvaluation
}

const CheckMark = ({ ok }: { ok: boolean }) =>
  ok ? (
    <span className="text-rose-300/90" aria-label="Да">
      ✓
    </span>
  ) : (
    <span className="text-zinc-600" aria-label="Нет">
      —
    </span>
  )

export const PreSweepRunPanel = ({ evaluation }: PreSweepRunPanelProps) => {
  const {
    checklist,
    levels,
    summaryLine,
    notes,
    headline,
    passedCount,
    totalChecks,
  } = evaluation

  const muted =
    headline === 'inactive_tf' ||
    headline === 'no_data' ||
    headline === 'no_zones'

  const panelTone = muted
    ? 'border-zinc-700 bg-zinc-950/50'
    : 'border-rose-500/25 bg-rose-950/15'

  const rows: { n: string; label: string; hint: string; ok: boolean }[] = [
    {
      n: '1',
      label: 'Коридор EQL→EQH',
      hint: 'Цена между зонами, ближе к EQL (не у EQH)',
      ok: checklist.priceBetweenZonesTowardEql,
    },
    {
      n: '2',
      label: 'Микро-тренд ↑',
      hint: 'HL+HH по свингам 1M или запасной мини-тренд',
      ok: checklist.microUptrendHlHh,
    },
    {
      n: '3',
      label: 'Без свежего sweep EQL',
      hint: 'Нет выноса дна зоны за последние ~6 баров',
      ok: checklist.noFreshEqlSweep,
    },
    {
      n: '4',
      label: 'EQH как цель',
      hint: 'Ликвидность выше по разумному расстоянию',
      ok: checklist.eqhLiquidityTargetOk,
    },
    {
      n: '5',
      label: 'Импульс вверх',
      hint: '≥2 сильные зелёные среди последних баров',
      ok: checklist.impulseUpRecent,
    },
    {
      n: '6',
      label: `R/R ≥ 1:${PRE_SWEEP_MIN_RR}`,
      hint: 'На этой модели часто хуже — если нет, уменьшайте объём',
      ok: checklist.rrMinOk,
    },
  ]

  return (
    <section
      className={`mt-4 rounded-xl border px-4 py-4 ${panelTone}`}
      aria-labelledby="pre-sweep-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div>
          <h2
            id="pre-sweep-heading"
            className="text-base font-semibold tracking-tight text-zinc-100"
          >
            Спекулятивно: движение к EQH (до sweep)
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            Заработок на пути к ликвидности, выход до/у зоны EQH. Не путать с
            Alchemy (после sweep + MSS). Win rate ниже; на синтетике — чаще
            стопы.
          </p>
        </div>
        <span
          className="rounded-md bg-zinc-800/90 px-2.5 py-1 text-xs font-medium text-zinc-400"
          aria-label="Счёт условий"
        >
          {passedCount}/{totalChecks} условий
        </span>
      </div>

      <p
        className="mt-3 text-sm leading-relaxed text-zinc-200"
        role="status"
        aria-live="polite"
      >
        {summaryLine}
      </p>

      {!muted ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[320px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
                <th className="py-2 pr-2 font-medium">№</th>
                <th className="py-2 pr-2 font-medium">Условие</th>
                <th className="py-2 pr-2 font-medium">Смысл</th>
                <th className="py-2 font-medium text-center">Ок</th>
              </tr>
            </thead>
            <tbody className="text-zinc-300">
              {rows.map((row) => (
                <tr key={row.n} className="border-b border-zinc-800/60">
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
      ) : null}

      {levels && !muted ? (
        <div className="mt-4 grid gap-3 rounded-lg border border-zinc-800/90 bg-black/20 p-4 sm:grid-cols-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              Вход (текущая / к рынку)
            </p>
            <p className="mt-1 font-mono text-lg text-sky-300/95">
              {levels.entry.toFixed(2)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              SL (ниже EQL)
            </p>
            <p className="mt-1 font-mono text-lg text-red-300/95">
              {levels.sl.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              EQL линия ~{levels.eqlLinePrice.toFixed(2)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              TP (перед EQH)
            </p>
            <p className="mt-1 font-mono text-lg text-violet-300/95">
              {levels.tp.toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              EQH линия ~{levels.eqhLinePrice.toFixed(2)} · R/R 1:
              {levels.rr.toFixed(2)}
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

      <p className="mt-4 text-xs leading-snug text-zinc-600">
        Компромисс вручную: часть позиции по этой модели у EQL, основная — по
        Alchemy после подтверждения. Два ордера не отменяют дисциплину по риску.
      </p>
    </section>
  )
}
