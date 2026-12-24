import { useState } from 'react';
import { BarChart3 } from 'lucide-react';

function LineChart({ title, series, yKey, strokeVar = 'var(--kb-primary)', yLabel = '' }) {
  if (!series || series.length === 0) {
    return (
      <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-center text-xs text-kb-muted">
        No recorded over-by-over data is available for this chart.
      </div>
    );
  }

  const width = 420;
  const height = 150;
  const pad = 26;
  const maxVal = Math.max(1, ...series.map((d) => Number(d[yKey] || 0)));
  const xStep = series.length > 1 ? (width - pad * 2) / (series.length - 1) : 0;

  const points = series
    .map((d, i) => {
      const x = pad + (series.length > 1 ? i * xStep : (width - pad * 2) / 2);
      const y = height - pad - (Number(d[yKey] || 0) / maxVal) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold text-kb-text">{title}</span>
        <span className="text-[11px] text-kb-muted">
          Max: {maxVal} {yLabel}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-36 w-full" role="img" aria-label={title}>
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="var(--kb-border)" strokeWidth="1" />
        <line x1={pad} y1={pad} x2={pad} y2={height - pad} stroke="var(--kb-border)" strokeWidth="1" />
        <polyline fill="none" stroke={strokeVar} strokeWidth="2.5" strokeLinejoin="round" points={points} />
        {series.map((d, i) => {
          const x = pad + (series.length > 1 ? i * xStep : (width - pad * 2) / 2);
          const y = height - pad - (Number(d[yKey] || 0) / maxVal) * (height - pad * 2);
          return <circle key={d.over} cx={x} cy={y} r="3" fill={strokeVar} />;
        })}
      </svg>
    </div>
  );
}

function BarChart({ title, series, yKey, fillVar = 'var(--kb-accent)' }) {
  if (!series || series.length === 0) {
    return (
      <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-center text-xs text-kb-muted">
        No recorded over-by-over data is available for this chart.
      </div>
    );
  }
  const maxVal = Math.max(1, ...series.map((d) => Number(d[yKey] || 0)));

  return (
    <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold text-kb-text">{title}</span>
        <span className="text-[11px] text-kb-muted">Per over</span>
      </div>
      <div className="flex h-32 items-stretch gap-1">
        {series.slice(-15).map((d) => {
          const value = Number(d[yKey] || 0);
          const pct = Math.max(6, Math.round((value / maxVal) * 100));
          const valueLabel = yKey === 'wickets' ? 'wickets' : 'runs';
          return (
            <div key={d.over} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1">
              <span className="text-[9px] leading-3 text-kb-muted">{value}</span>
              <div className="flex min-h-0 w-full flex-1 items-end">
                <div
                  title={`Over ${d.displayOver}: ${value} ${valueLabel}`}
                  aria-label={`Over ${d.displayOver}: ${value} ${valueLabel}`}
                  className="w-full rounded-t"
                  style={{ height: `${pct}%`, backgroundColor: fillVar }}
                />
              </div>
              <span className="text-[9px] leading-3 text-kb-muted">{d.displayOver}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ScorecardPanel({ scorecard, mode = 'all' }) {
  const [selectedInnings, setSelectedInnings] = useState(0);
  const [tab, setTab] = useState(mode === 'analysis' ? 'charts' : 'scorecard');

  const inningsList = scorecard?.innings || [];
  const current = inningsList[selectedInnings] || inningsList[0] || null;

  if (!current) {
    return (
      <section className="kb-card p-6 text-center text-sm text-kb-muted">
        Analysis and scorecard will become available as match data is collected.
      </section>
    );
  }

  // Derive real boundary & dot-ball stats from stored batting/over data
  const totalFours = current.batting.reduce((s, b) => s + (b.fours || 0), 0);
  const totalSixes = current.batting.reduce((s, b) => s + (b.sixes || 0), 0);
  const totalDotBalls = current.overByOver.reduce(
    (s, o) => s + o.balls.filter((b) => b === '0').length,
    0
  );

  const visibleTabs =
    mode === 'analysis'
      ? [{ id: 'charts', label: 'Match Graphs & Breakdown' }]
      : mode === 'scorecard'
        ? [
            { id: 'scorecard', label: 'Batting & Bowling' },
            { id: 'partnerships', label: 'Partnerships & FoW' },
            { id: 'overs', label: 'Over-by-Over' },
          ]
        : [
            { id: 'scorecard', label: 'Scorecard' },
            { id: 'partnerships', label: 'Partnerships & FoW' },
            { id: 'overs', label: 'Over-by-Over' },
            { id: 'charts', label: 'Analysis' },
          ];

  const activeTab = visibleTabs.some((t) => t.id === tab) ? tab : visibleTabs[0].id;

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Scorecard and analysis">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text sm:text-lg">
            {mode === 'analysis' ? 'Match Performance Analysis' : 'Scorecard'}
          </h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {inningsList.map((inn, idx) => (
            <button
              key={inn.innings}
              type="button"
              onClick={() => setSelectedInnings(idx)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                selectedInnings === idx
                  ? 'bg-kb-primary text-kb-primary-fg'
                  : 'border border-kb-border bg-kb-surface text-kb-muted hover:text-kb-text'
              }`}
            >
              {inn.battingTeam} {inn.total.runs}/{inn.total.wickets} ({inn.total.overs})
            </button>
          ))}
        </div>
      </div>

      {visibleTabs.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-1.5 border-b border-kb-border pb-2.5">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === t.id
                  ? 'border border-kb-primary/40 bg-kb-secondary font-semibold text-kb-text'
                  : 'text-kb-muted hover:text-kb-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'scorecard' && (
        <div className="space-y-5">
          <div className="overflow-x-auto">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
              Batting — {current.battingTeam}
            </h4>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-kb-border text-kb-muted">
                  <th className="py-2 pr-2">Batter</th>
                  <th className="py-2 px-2">Dismissal</th>
                  <th className="py-2 px-2 text-right">R</th>
                  <th className="py-2 px-2 text-right">B</th>
                  <th className="py-2 px-2 text-right">4s</th>
                  <th className="py-2 px-2 text-right">6s</th>
                  <th className="py-2 pl-2 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kb-border">
                {current.batting.map((b) => (
                  <tr key={b.name}>
                    <td className="py-2 pr-2 font-semibold text-kb-text">{b.name}</td>
                    <td className="py-2 px-2 text-kb-muted">{b.dismissalText}</td>
                    <td className="py-2 px-2 text-right font-bold text-kb-primary">{b.runs}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{b.balls}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{b.fours}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{b.sixes}</td>
                    <td className="py-2 pl-2 text-right text-kb-muted">{b.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
              Bowling — {current.bowlingTeam}
            </h4>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-kb-border text-kb-muted">
                  <th className="py-2 pr-2">Bowler</th>
                  <th className="py-2 px-2 text-right">O</th>
                  <th className="py-2 px-2 text-right">M</th>
                  <th className="py-2 px-2 text-right">R</th>
                  <th className="py-2 px-2 text-right">W</th>
                  <th className="py-2 px-2 text-right">Wd</th>
                  <th className="py-2 px-2 text-right">Nb</th>
                  <th className="py-2 pl-2 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kb-border">
                {current.bowling.map((bw) => (
                  <tr key={bw.name}>
                    <td className="py-2 pr-2 font-semibold text-kb-text">{bw.name}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{bw.overs}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{bw.maidens ?? 0}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{bw.runsConceded}</td>
                    <td className="py-2 px-2 text-right font-bold text-kb-primary">{bw.wickets}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{bw.wides}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{bw.noBalls}</td>
                    <td className="py-2 pl-2 text-right text-kb-muted">{bw.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'partnerships' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
              Partnerships
            </h4>
            <ul className="space-y-2 text-xs">
              {current.partnerships.map((p) => (
                <li
                  key={`p-${p.wicketNumber}`}
                  className="flex items-center justify-between rounded-xl border border-kb-border bg-kb-surface px-3 py-2"
                >
                  <span className="text-kb-text">
                    {p.wicketNumber}w · {p.batters.join(' & ')}
                    {p.active ? ' *' : ''}
                  </span>
                  <span className="font-semibold text-kb-primary">
                    {p.runs} ({p.balls})
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
              Fall of Wickets
            </h4>
            {current.fallOfWickets.length === 0 ? (
              <p className="text-xs text-kb-muted">No wickets have fallen yet.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {current.fallOfWickets.map((f) => (
                  <li
                    key={`fow-${f.wicketNumber}`}
                    className="rounded-xl border border-kb-border bg-kb-surface px-3 py-2"
                  >
                    <span className="font-bold text-kb-danger">
                      {f.score}-{f.wicketNumber}
                    </span>{' '}
                    <span className="text-kb-text">{f.batterOut}</span>{' '}
                    <span className="text-kb-muted">
                      ({f.overs} ov · {f.dismissalText})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {activeTab === 'overs' && (
        <div className="space-y-2">
          {current.overByOver.map((ov) => (
            <div
              key={ov.over}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-3 py-2 text-xs"
            >
              <span className="font-semibold text-kb-text">Over {ov.displayOver}</span>
              <div className="flex flex-wrap gap-1">
                {ov.balls.map((b, idx) => (
                  <span
                    key={idx}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                      b === 'W'
                        ? 'border-red-500/40 bg-red-500/15 text-kb-danger'
                        : b === '4' || b === '6'
                          ? 'border-kb-primary bg-kb-primary text-kb-primary-fg'
                          : 'border-kb-border bg-kb-card text-kb-text'
                    }`}
                  >
                    {b}
                  </span>
                ))}
              </div>
              <span className="font-mono font-semibold text-kb-primary">
                {ov.runs} runs · {ov.cumulativeRuns}/{ov.cumulativeWickets}
              </span>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'charts' && (
        <div className="space-y-5">
          {/* 9 Real Analysis Visuals (No Wagon Wheel / Pitch Map) */}
          <div className="grid gap-4 md:grid-cols-2">
            <LineChart
              title="1. Scoring Progression (Run Rate by Over)"
              series={current.runRateSeries}
              yKey="runRate"
              strokeVar="var(--kb-primary)"
              yLabel="RPO"
            />
            <LineChart
              title="2. Cumulative Runs (Worm Chart)"
              series={current.wormSeries}
              yKey="runs"
              strokeVar="var(--kb-accent)"
              yLabel="runs"
            />
            <BarChart
              title="3. Runs Per Over (Bar Chart)"
              series={current.overByOver}
              yKey="runs"
              fillVar="var(--kb-primary)"
            />
            <BarChart
              title="4. Wickets Per Over"
              series={current.overByOver}
              yKey="wickets"
              fillVar="var(--kb-danger)"
            />
          </div>

          {inningsList.length === 2 && (
            <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-kb-text">Over-by-Over Team Comparison</span>
                <span className="text-[11px] text-kb-muted">
                  {inningsList[0].battingTeam} vs {inningsList[1].battingTeam}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {inningsList[0].overByOver.slice(0, 8).map((o1, idx) => {
                  const o2 = inningsList[1].overByOver[idx];
                  return (
                    <div key={o1.over} className="rounded-lg border border-kb-border bg-kb-card p-2">
                      <span className="block text-[10px] font-semibold text-kb-muted">Over {o1.displayOver}</span>
                      <span className="text-kb-primary font-bold">{inningsList[0].battingTeam}: {o1.runs}</span>
                      <span className="mx-1 text-kb-muted">|</span>
                      <span className="text-kb-accent font-bold">{inningsList[1].battingTeam}: {o2 ? o2.runs : '—'}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5">
              <p className="text-kb-muted">5. Boundaries Analysis</p>
              <p className="mt-1 text-lg font-extrabold text-kb-text">
                {totalFours} <span className="text-xs font-normal text-kb-muted">4s</span> · {totalSixes}{' '}
                <span className="text-xs font-normal text-kb-muted">6s</span>
              </p>
            </div>
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5">
              <p className="text-kb-muted">6. Dot-Ball Statistics</p>
              <p className="mt-1 text-lg font-extrabold text-kb-text">
                {totalDotBalls}{' '}
                <span className="text-xs font-normal text-kb-muted">
                  / {current.total.legalBalls} legal balls
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5">
              <p className="text-kb-muted">7. Extras Analysis</p>
              <p className="mt-1 text-lg font-extrabold text-kb-text">
                {current.total.extras.total}{' '}
                <span className="text-xs font-normal text-kb-muted">
                  (Wd {current.total.extras.wides}, Nb {current.total.extras.noBalls})
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5">
              <p className="text-kb-muted">8. Team Comparison</p>
              <p className="mt-1 text-xs font-bold text-kb-primary">
                {inningsList.map((i) => `${i.battingTeam} ${i.total.runs}/${i.total.wickets}`).join(' vs ')}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
