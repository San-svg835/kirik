import { useState } from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';

function LineChart({ title, series, yKey, strokeVar = 'var(--kb-primary)', yLabel = '' }) {
  if (!series || series.length === 0) {
    return (
      <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-center text-xs text-kb-muted">
        Insufficient data for {title}.
      </div>
    );
  }

  const width = 420;
  const height = 160;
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

export function ScorecardPanel({ scorecard }) {
  const [selectedInnings, setSelectedInnings] = useState(0);
  const [tab, setTab] = useState('scorecard');

  const inningsList = scorecard?.innings || [];
  const current = inningsList[selectedInnings] || inningsList[0] || null;

  if (!current) {
    return (
      <section className="kb-card p-6 text-center text-sm text-kb-muted">
        Insufficient data — scorecard will appear once deliveries are recorded.
      </section>
    );
  }

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Scorecards and analytics">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text sm:text-lg">Scorecard & Analysis</h3>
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

      <div className="mb-4 flex flex-wrap gap-1.5 border-b border-kb-border pb-2.5">
        {[
          { id: 'scorecard', label: 'Scorecard' },
          { id: 'partnerships', label: 'Partnerships & FoW' },
          { id: 'overs', label: 'Over-by-Over' },
          { id: 'charts', label: 'Charts' },
          { id: 'locations', label: 'Wagon & Pitch' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === t.id
                ? 'bg-kb-secondary text-kb-text border border-kb-primary/40 font-semibold'
                : 'text-kb-muted hover:text-kb-text'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'scorecard' && (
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

      {tab === 'partnerships' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
              Partnerships
            </h4>
            {current.partnerships.length === 0 ? (
              <p className="text-xs text-kb-muted">Insufficient data.</p>
            ) : (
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
            )}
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

      {tab === 'overs' && (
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

      {tab === 'charts' && (
        <div className="grid gap-4 md:grid-cols-2">
          <LineChart
            title="Run Rate by Over"
            series={current.runRateSeries}
            yKey="runRate"
            strokeVar="var(--kb-primary)"
            yLabel="RPO"
          />
          <LineChart
            title="Worm Chart (Cumulative Runs)"
            series={current.wormSeries}
            yKey="runs"
            strokeVar="var(--kb-accent)"
            yLabel="runs"
          />
        </div>
      )}

      {tab === 'locations' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-xs">
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-kb-text">
              <TrendingUp className="h-4 w-4 text-kb-primary" />
              Wagon Wheel
            </div>
            {current.locationData.hasWagonWheelData ? (
              <p className="text-kb-muted">
                {current.locationData.wagonWheelPoints.length} shot coordinates recorded.
              </p>
            ) : (
              <p className="text-kb-muted">
                Insufficient data — no ball-location coordinates are stored for this match.
              </p>
            )}
          </div>
          <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-xs">
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-kb-text">
              <TrendingUp className="h-4 w-4 text-kb-primary" />
              Pitch Map
            </div>
            {current.locationData.hasPitchMapData ? (
              <p className="text-kb-muted">
                {current.locationData.pitchMapPoints.length} pitch coordinates recorded.
              </p>
            ) : (
              <p className="text-kb-muted">
                Insufficient data — no pitch-landing coordinates are stored for this match.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
