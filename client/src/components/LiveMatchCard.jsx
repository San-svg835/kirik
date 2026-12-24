import { Play } from 'lucide-react';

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

export function LiveMatchCard({ match, balls = [], isAdmin = false, onSimulate, simulating = false }) {
  const inn1 = match?.scores?.find((s) => s.innings === 1);
  const inn2 = match?.scores?.find((s) => s.innings === 2);
  const activeScore = match?.innings === 2 ? inn2 || inn1 : inn1;
  const recentBalls = [...balls].slice(-12).reverse();

  if (!match) {
    return (
      <div className="kb-card p-6 text-center text-sm text-kb-muted">
        No live match data available yet.
      </div>
    );
  }

  const oversProgress = activeScore
    ? Math.min(100, (activeScore.legalBalls / ((match.oversLimit || 20) * 6)) * 100)
    : 0;

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Live match scoreboard">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-kb-live px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
            LIVE
          </span>
          <h2 className="text-base font-bold text-kb-text sm:text-lg">{match.title}</h2>
        </div>
        <div className="flex items-center gap-2 text-xs text-kb-muted">
          <span className="rounded-full border border-kb-border bg-kb-surface px-3 py-1 font-medium">
            {match.competition}
          </span>
          {match.isSampleData && (
            <span className="rounded-full border border-kb-border bg-kb-secondary px-2.5 py-1 text-[10px] font-semibold uppercase text-kb-text">
              Demo
            </span>
          )}
        </div>
      </div>

      {/* Main Scoreboard matching wireframe (Team A Score dial, VS/Need, Team B/Run Rate dial) */}
      <div className="grid items-center gap-4 rounded-xl border border-kb-border bg-kb-surface p-4 sm:grid-cols-3">
        {/* Team A + Score */}
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-full border-2 border-kb-primary bg-kb-card text-center">
            <span className="text-sm font-extrabold leading-none text-kb-text">
              {inn1 ? `${inn1.runs}/${inn1.wickets}` : '0/0'}
            </span>
            <span className="mt-0.5 text-[9px] font-semibold text-kb-muted">
              {inn1 ? inn1.overs : '0.0'} ov
            </span>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-kb-muted">
              {match.teamA?.flag || '🏏'} {match.teamA?.name}
            </p>
            <p className="text-lg font-extrabold text-kb-text">
              {inn1 ? `${inn1.runs}/${inn1.wickets}` : '0/0'}
            </p>
            <p className="text-xs text-kb-muted">
              RR {inn1 ? inn1.runRate.toFixed(2) : '0.00'}
            </p>
          </div>
        </div>

        {/* Center target / status */}
        <div className="text-center">
          <span className="text-xs font-bold uppercase tracking-widest text-kb-muted">VS</span>
          <p className="mt-1 text-sm font-bold text-kb-accent">{match.statusText}</p>
          <p className="mt-1 text-[11px] text-kb-muted">
            Cycle #{match.cycleId} · Seq #{match.currentSeq}
          </p>
        </div>

        {/* Team B + Run Rate dial */}
        <div className="flex items-center gap-3 sm:flex-row-reverse sm:text-right">
          <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-full border-2 border-kb-accent bg-kb-card text-center">
            <span className="text-sm font-extrabold leading-none text-kb-text">
              {activeScore ? activeScore.runRate.toFixed(1) : '0.0'}
            </span>
            <span className="mt-0.5 text-[9px] font-semibold text-kb-muted">CRR</span>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-kb-muted">
              {match.teamB?.name} {match.teamB?.flag || '🏏'}
            </p>
            <p className="text-lg font-extrabold text-kb-text">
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

      {/* Over progress */}
      <div className="mt-4">
        <div className="h-2 w-full overflow-hidden rounded-full bg-kb-surface border border-kb-border">
          <div
            className="h-full bg-kb-primary transition-all duration-300"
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

      {/* Recent ball chips + Admin step */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Recent deliveries">
          <span className="mr-1 text-xs font-medium text-kb-muted">Recent:</span>
          {recentBalls.length === 0 ? (
            <span className="text-xs text-kb-muted">Waiting for first ball...</span>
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
            className="kb-btn-accent px-3 py-1.5 text-xs"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {simulating ? 'Simulating...' : 'Simulate Next Ball'}
          </button>
        )}
      </div>

      {/* Ball-by-Ball Commentary Feed */}
      {recentBalls.length > 0 && (
        <div className="mt-5 space-y-2 border-t border-kb-border pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-kb-muted">
            Commentary AI & Ball-by-Ball Feed
          </h4>
          <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {recentBalls.map((ball) => {
              const badge = ballBadge(ball);
              return (
                <li
                  key={ball.seq}
                  className="flex items-start justify-between gap-3 rounded-xl border border-kb-border bg-kb-surface px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      className={`inline-flex h-7 min-w-[2rem] shrink-0 items-center justify-center rounded-lg border px-1.5 font-bold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-kb-text">
                        {ball.bowler} to {ball.batter}
                      </p>
                      <p className="text-[11px] text-kb-muted">
                        Ov {ball.over}.{ball.ballInOver} · Seq #{ball.seq}
                        {!ball.isLegal ? ' (illegal)' : ''}
                        {ball.isWicket && ball.wicket ? ` · OUT (${ball.wicket.kind})` : ''}
                      </p>
                      {ball.commentary && (
                        <p className="mt-1 text-xs leading-snug text-kb-text">
                          {ball.commentary}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold text-kb-primary">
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
