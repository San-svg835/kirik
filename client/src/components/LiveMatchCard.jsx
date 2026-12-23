import { Flame, Play } from 'lucide-react';

function ballBadge(ball) {
  if (ball.isWicket) return { label: 'W', cls: 'bg-red-500/25 text-red-300 border-red-500/50' };
  if (ball.extras?.type === 'wide') return { label: `${ball.runs}Wd`, cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
  if (ball.extras?.type === 'noball') return { label: `${ball.runs}Nb`, cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
  if (ball.extras?.type === 'bye' || ball.extras?.type === 'legbye') {
    return { label: `${ball.runs}${ball.extras.type === 'bye' ? 'B' : 'LB'}`, cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  }
  if (ball.runsOffBat === 6) return { label: '6', cls: 'bg-violet-500/30 text-violet-200 border-violet-400/60' };
  if (ball.runsOffBat === 4) return { label: '4', cls: 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50' };
  return { label: String(ball.runsOffBat), cls: 'bg-kb-surface text-kb-text border-kb-border' };
}

export function LiveMatchCard({ match, balls = [], isAdmin = false, onSimulate, simulating = false }) {
  const inn1 = match?.scores?.find((s) => s.innings === 1);
  const inn2 = match?.scores?.find((s) => s.innings === 2);
  const activeScore = match?.innings === 2 ? inn2 || inn1 : inn1;
  const recentBalls = [...balls].slice(-10).reverse();

  if (!match) {
    return (
      <div className="kb-card p-6 text-center text-sm text-kb-muted">
        No live match data available yet. Connect MongoDB and start the server to begin the demo simulator.
      </div>
    );
  }

  const oversProgress = activeScore
    ? Math.min(100, (activeScore.legalBalls / ((match.oversLimit || 20) * 6)) * 100)
    : 0;

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Live match scoreboard">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Flame className="h-5 w-5 text-amber-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-white sm:text-lg">Live Match</h3>
          <span className="rounded-md bg-kb-live px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            LIVE
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-kb-border bg-kb-surface px-3 py-1 text-xs font-medium text-kb-muted">
            {match.competition}
          </span>
          {match.isSampleData && (
            <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase text-violet-300">
              Demo
            </span>
          )}
        </div>
      </div>

      {/* Scores grid */}
      <div className="grid items-center gap-4 rounded-2xl border border-kb-border/60 bg-kb-bg/60 p-4 sm:grid-cols-3">
        {/* Team A */}
        <div className="flex items-center gap-3 sm:justify-start">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-kb-border bg-kb-surface text-2xl">
            {match.teamA?.flag || '🏏'}
          </span>
          <div>
            <p className="text-xs font-semibold text-kb-muted">{match.teamA?.name}</p>
            <p className="text-2xl font-extrabold text-white">
              {inn1 ? `${inn1.runs}/${inn1.wickets}` : '0/0'}
            </p>
            <p className="text-xs text-kb-muted">
              ({inn1 ? inn1.overs : '0.0'} ov) · RR {inn1 ? inn1.runRate.toFixed(2) : '0.00'}
            </p>
          </div>
        </div>

        {/* Center status */}
        <div className="text-center">
          <span className="text-xs font-bold uppercase tracking-widest text-kb-muted">vs</span>
          <p className="mt-1 text-sm font-semibold text-violet-200">{match.statusText}</p>
          <p className="mt-1 text-[11px] text-kb-muted">
            Cycle #{match.cycleId} · Seq #{match.currentSeq}
          </p>
        </div>

        {/* Team B */}
        <div className="flex items-center gap-3 sm:flex-row-reverse sm:text-right">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-kb-border bg-kb-surface text-2xl">
            {match.teamB?.flag || '🏏'}
          </span>
          <div>
            <p className="text-xs font-semibold text-kb-muted">{match.teamB?.name}</p>
            <p className="text-2xl font-extrabold text-white">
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

      {/* Over progress bar */}
      <div className="mt-4">
        <div className="h-2 w-full overflow-hidden rounded-full bg-kb-surface">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
            style={{ width: `${oversProgress}%` }}
          />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-kb-muted">
          <span>
            Innings {match.innings} · {match.phase.replace('_', ' ')}
          </span>
          {activeScore && (
            <span>
              Extras: {activeScore.extras?.total || 0} (Wd {activeScore.extras?.wides || 0}, Nb{' '}
              {activeScore.extras?.noBalls || 0}, B {activeScore.extras?.byes || 0}, LB{' '}
              {activeScore.extras?.legByes || 0})
            </span>
          )}
        </div>
      </div>

      {/* Recent ball chips */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Recent deliveries">
          <span className="mr-1 text-xs font-medium text-kb-muted">Recent:</span>
          {recentBalls.length === 0 ? (
            <span className="text-xs text-kb-muted/70">Waiting for first ball...</span>
          ) : (
            recentBalls.map((ball) => {
              const badge = ballBadge(ball);
              return (
                <span
                  key={ball.seq}
                  title={`#${ball.seq} (${ball.over}.${ball.ballInOver}) ${ball.batter} vs ${ball.bowler}`}
                  className={`inline-flex h-8 min-w-[2rem] items-center justify-center rounded-lg border px-2 text-xs font-bold ${badge.cls}`}
                >
                  {badge.label}
                </span>
              );
            })
          )}
        </div>

        {isAdmin && onSimulate && (
          <button
            type="button"
            disabled={simulating}
            onClick={() => onSimulate('step')}
            className="kb-btn-primary px-3 py-1.5 text-xs"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {simulating ? 'Simulating...' : 'Simulate Next Ball'}
          </button>
        )}
      </div>

      {/* Latest deliveries feed */}
      {recentBalls.length > 0 && (
        <div className="mt-5 space-y-2 border-t border-kb-border/60 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-kb-muted">
            Ball-by-Ball Feed
          </h4>
          <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {recentBalls.map((ball) => {
              const badge = ballBadge(ball);
              return (
                <li
                  key={ball.seq}
                  className="flex items-center justify-between gap-3 rounded-xl border border-kb-border/50 bg-kb-bg/50 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex h-7 min-w-[2rem] shrink-0 items-center justify-center rounded-lg border px-1.5 font-bold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {ball.bowler} to {ball.batter}
                      </p>
                      <p className="text-[11px] text-kb-muted">
                        Seq #{ball.seq} · Ov {ball.over}.{ball.ballInOver}
                        {!ball.isLegal ? ' (illegal)' : ''}
                        {ball.isWicket && ball.wicket ? ` · OUT (${ball.wicket.kind})` : ''}
                      </p>
                      {ball.commentary && (
                        <p className="mt-1 text-xs leading-snug text-violet-200/90">
                          {ball.commentary}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-violet-300">
                    {ball.scoreboard?.runs}/{ball.scoreboard?.wickets}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
