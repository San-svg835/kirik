import { useState } from 'react';
import { Play } from 'lucide-react';
import { TeamFlag } from './TeamFlag.jsx';
import { ScorecardPanel } from './ScorecardPanel.jsx';
import { InningsSummaryCard } from './InningsSummaryCard.jsx';

function ballBadge(ball) {
  if (ball.isWicket) return { label: 'W', cls: 'bg-red-500/15 text-kb-danger border-red-500/40' };
  if (ball.extras?.type === 'wide' || ball.extras?.type === 'noball') {
    const suffix = ball.extras.type === 'wide' ? 'Wd' : 'Nb';
    return { label: `${ball.runs}${suffix}`, cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40' };
  }
  if (ball.extras?.type === 'bye' || ball.extras?.type === 'legbye') {
    return {
      label: `${ball.runs}${ball.extras.type === 'bye' ? 'B' : 'LB'}`,
      cls: 'bg-kb-secondary text-kb-text border-kb-border',
    };
  }
  if (ball.runsOffBat === 6 || ball.runsOffBat === 4) {
    return { label: String(ball.runsOffBat), cls: 'bg-kb-primary text-kb-primary-fg border-kb-primary' };
  }
  return { label: String(ball.runsOffBat), cls: 'bg-kb-surface text-kb-text border-kb-border' };
}

export function LiveMatchCard({
  match,
  balls = [],
  scorecard,
  summaries = [],
  insights,
  isAdmin = false,
  onSimulate,
  simulating = false,
}) {
  const [tab, setTab] = useState('overview');

  if (!match) {
    return (
      <div className="kb-card p-6 text-center text-sm text-kb-muted">
        No live match data available yet.
      </div>
    );
  }

  const inn1 = match.scores?.find((s) => s.innings === 1);
  const inn2 = match.scores?.find((s) => s.innings === 2);
  const activeScore = match.innings === 2 ? inn2 || inn1 : inn1;
  const recentBalls = [...balls].slice(-18).reverse();
  const oversProgress = activeScore
    ? Math.min(100, (activeScore.legalBalls / ((match.oversLimit || 20) * 6)) * 100)
    : 0;

  let requiredRunRate = null;
  if (match.innings === 2 && match.target && inn2) {
    const runsNeeded = Math.max(0, match.target - inn2.runs);
    const ballsLeft = Math.max(0, (match.oversLimit || 20) * 6 - inn2.legalBalls);
    requiredRunRate = ballsLeft > 0 ? ((runsNeeded * 6) / ballsLeft).toFixed(2) : '0.00';
  }

  return (
    <div className="space-y-6">
      {/* Match Header with Team Flags & Score Dials */}
      <section className="kb-card p-5 sm:p-6" aria-label="Live match header">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-kb-live px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              LIVE
            </span>
            <h1 className="text-base font-extrabold text-kb-text sm:text-xl">{match.title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-kb-muted">
            <span className="rounded-full border border-kb-border bg-kb-surface px-3 py-1 font-medium">
              {match.competition} · {match.venue}
            </span>
            {isAdmin && onSimulate && (
              <button
                type="button"
                disabled={simulating}
                onClick={() => onSimulate('step')}
                className="kb-btn-accent px-3 py-1 text-xs"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {simulating ? 'Simulating...' : 'Step +1 Ball'}
              </button>
            )}
          </div>
        </div>

        <div className="grid items-center gap-4 rounded-xl border border-kb-border bg-kb-surface p-4 sm:grid-cols-3">
          {/* Team A */}
          <div className="flex items-center gap-3">
            <TeamFlag code={match.teamA?.shortName} name={match.teamA?.name} size="lg" />
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-kb-muted">
                {match.teamA?.name}
              </p>
              <p className="text-2xl font-extrabold text-kb-text sm:text-3xl">
                {inn1 ? `${inn1.runs}/${inn1.wickets}` : '0/0'}
              </p>
              <p className="text-xs text-kb-muted">
                ({inn1 ? inn1.overs : '0.0'} ov) · RR {inn1 ? inn1.runRate.toFixed(2) : '0.00'}
              </p>
            </div>
          </div>

          {/* Center Status */}
          <div className="text-center">
            <span className="text-xs font-bold uppercase tracking-widest text-kb-muted">VS</span>
            <p className="mt-1 text-sm font-bold text-kb-accent">{match.statusText}</p>
            <p className="mt-1 text-[11px] text-kb-muted">
              Innings {match.innings} · {match.format}
              {requiredRunRate ? ` · RRR ${requiredRunRate}` : ''}
            </p>
          </div>

          {/* Team B */}
          <div className="flex items-center gap-3 sm:flex-row-reverse sm:text-right">
            <TeamFlag code={match.teamB?.shortName} name={match.teamB?.name} size="lg" />
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-kb-muted">
                {match.teamB?.name}
              </p>
              <p className="text-2xl font-extrabold text-kb-text sm:text-3xl">
                {inn2 ? `${inn2.runs}/${inn2.wickets}` : 'Yet to bat'}
              </p>
              {inn2 && (
                <p className="text-xs text-kb-muted">
                  ({inn2.overs} ov) · RR {inn2.runRate.toFixed(2)}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full border border-kb-border bg-kb-surface">
            <div
              className="h-full bg-kb-primary transition-all duration-300"
              style={{ width: `${oversProgress}%` }}
            />
          </div>
        </div>

        {/* Match Navigation Tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-kb-border pt-4" role="tablist" aria-label="Match sections">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'scorecard', label: 'Scorecard' },
            { id: 'commentary', label: 'Commentary' },
            { id: 'analysis', label: 'Analysis' },
            { id: 'squads', label: 'Squads' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-kb-primary text-kb-primary-fg'
                  : 'border border-kb-border bg-kb-surface text-kb-muted hover:text-kb-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {/* OVERVIEW TAB */}
      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            <section className="kb-card p-5 sm:p-6">
              <h2 className="mb-3 text-base font-bold text-kb-text">Recent Ball-by-Ball</h2>
              <div className="mb-4 flex flex-wrap gap-1.5">
                {recentBalls.slice(0, 12).map((ball) => {
                  const badge = ballBadge(ball);
                  return (
                    <span
                      key={ball.seq}
                      className={`inline-flex h-8 min-w-[2rem] items-center justify-center rounded-lg border px-2 text-xs font-bold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  );
                })}
              </div>
              {recentBalls.length === 0 ? (
                <p className="text-xs text-kb-muted">Waiting for deliveries...</p>
              ) : (
                <ul className="space-y-2">
                  {recentBalls.slice(0, 6).map((ball) => {
                    const badge = ballBadge(ball);
                    return (
                      <li
                        key={ball.seq}
                        className="flex items-start justify-between gap-3 rounded-xl border border-kb-border bg-kb-surface px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className={`inline-flex h-7 min-w-[2rem] shrink-0 items-center justify-center rounded-lg border px-1.5 font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-kb-text">
                              Ov {ball.over}.{ball.ballInOver} · {ball.bowler} to {ball.batter}
                            </p>
                            {ball.commentary && <p className="mt-0.5 text-kb-muted">{ball.commentary}</p>}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono font-bold text-kb-primary">
                          {ball.scoreboard?.runs}/{ball.scoreboard?.wickets}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className="space-y-6 lg:col-span-4">
            <InningsSummaryCard summaries={summaries} />
            {insights?.review && (
              <section className="kb-card p-5">
                <h3 className="text-sm font-bold text-kb-text">AI Match Summary</h3>
                <p className="mt-2 text-xs leading-relaxed text-kb-muted">{insights.review.summary}</p>
              </section>
            )}
          </div>
        </div>
      )}

      {/* SCORECARD TAB */}
      {tab === 'scorecard' && <ScorecardPanel scorecard={scorecard} mode="scorecard" />}

      {/* COMMENTARY TAB */}
      {tab === 'commentary' && (
        <section className="kb-card p-5 sm:p-6">
          <h2 className="mb-4 text-base font-bold text-kb-text">Chronological Ball-by-Ball Commentary</h2>
          {recentBalls.length === 0 ? (
            <p className="text-xs text-kb-muted">No commentary recorded yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {recentBalls.map((ball) => {
                const badge = ballBadge(ball);
                return (
                  <li
                    key={ball.seq}
                    className="flex items-start justify-between gap-3 rounded-xl border border-kb-border bg-kb-surface px-4 py-3 text-xs"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className={`inline-flex h-7 min-w-[2.2rem] shrink-0 items-center justify-center rounded-lg border px-1.5 font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <div>
                        <p className="font-semibold text-kb-text">
                          Over {ball.over}.{ball.ballInOver} · {ball.bowler} to {ball.batter}
                          {ball.isWicket && ball.wicket ? ` · WICKET (${ball.wicket.kind})` : ''}
                        </p>
                        {ball.commentary && <p className="mt-1 text-kb-text">{ball.commentary}</p>}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-bold text-kb-primary">
                      {ball.scoreboard?.runs}/{ball.scoreboard?.wickets}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* ANALYSIS TAB */}
      {tab === 'analysis' && <ScorecardPanel scorecard={scorecard} mode="analysis" />}

      {/* SQUADS TAB */}
      {tab === 'squads' && (
        <section className="kb-card p-5 sm:p-6">
          <h2 className="mb-4 text-base font-bold text-kb-text">Playing Squads (From Match Data)</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {(scorecard?.innings || []).length === 0 ? (
              <p className="text-xs text-kb-muted">Squad player list populates as players participate in the match.</p>
            ) : (
              scorecard.innings.map((inn) => (
                <div key={inn.innings} className="rounded-xl border border-kb-border bg-kb-surface p-4 text-xs">
                  <h3 className="mb-2 font-bold text-kb-primary">
                    {inn.battingTeam} Batters / {inn.bowlingTeam} Bowlers
                  </h3>
                  <p className="font-semibold text-kb-text">Batters:</p>
                  <p className="mb-2 text-kb-muted">
                    {inn.batting.map((b) => b.name).join(', ') || 'None yet'}
                  </p>
                  <p className="font-semibold text-kb-text">Bowlers:</p>
                  <p className="text-kb-muted">
                    {inn.bowling.map((bw) => bw.name).join(', ') || 'None yet'}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
