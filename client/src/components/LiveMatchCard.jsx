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

function PlayerNames({ players, emptyText }) {
  if (!players.length) {
    return <p className="mt-1 text-[11px] text-kb-muted">{emptyText}</p>;
  }

  return (
    <ol className="mt-1 space-y-1 text-kb-muted">
      {players.map((player, index) => (
        <li key={`${player}-${index}`} className="flex gap-2">
          <span className="w-4 shrink-0 text-right text-kb-muted/70">{index + 1}.</span>
          <span>{player}</span>
        </li>
      ))}
    </ol>
  );
}

function CurrentPlayerDetails({ isBatting, currentPlayers, battingStats, bowlingStats }) {
  if (isBatting) {
    const batters = [
      { name: currentPlayers?.striker, isStriker: true },
      { name: currentPlayers?.nonStriker, isStriker: false },
    ].filter((player) => player.name);

    if (batters.length === 0) {
      return <p className="mt-2 text-[11px] text-kb-muted">Current batting details are not recorded.</p>;
    }

    return (
      <div className="mt-2 space-y-1.5">
        {batters.map(({ name, isStriker }) => {
          const stats = battingStats.find((batter) => batter.name === name) || {};
          return (
            <div
              key={name}
              className={`rounded-lg border px-2.5 py-1.5 text-left ${
                isStriker
                  ? 'border-kb-accent/60 bg-kb-accent/10'
                  : 'border-kb-border bg-kb-card/60'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-2">
                <span className="font-semibold text-kb-text">{name}</span>
                {isStriker ? (
                  <span className="rounded-full bg-kb-accent px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-kb-accent-fg">
                    STRIKER
                  </span>
                ) : (
                  <span className="text-[9px] font-semibold uppercase tracking-wide text-kb-muted">
                    Non-striker
                  </span>
                )}
              </div>
              <p className="mt-0.5 tabular-nums text-[10px] text-kb-muted">
                {stats.runs || 0} ({stats.balls || 0}) · {stats.fours || 0}×4 · {stats.sixes || 0}×6 · SR {Number(stats.strikeRate || 0).toFixed(2)}
              </p>
            </div>
          );
        })}
      </div>
    );
  }

  const name = currentPlayers?.bowler;
  if (!name) {
    return <p className="mt-2 text-[11px] text-kb-muted">Current bowling details are not recorded.</p>;
  }
  const stats = bowlingStats.find((bowler) => bowler.name === name) || {};
  return (
    <div className="mt-2 rounded-lg border border-kb-primary/40 bg-kb-primary/5 px-2.5 py-1.5 text-left">
      <div className="flex flex-wrap items-center gap-x-2">
        <span className="font-semibold text-kb-text">{name}</span>
        <span className="rounded-full bg-kb-primary px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-kb-primary-fg">
          BOWLING
        </span>
      </div>
      <p className="mt-0.5 tabular-nums text-[10px] text-kb-muted">
        {stats.overs || '0.0'} ov · {stats.maidens || 0} M · {stats.runsConceded || 0} R · {stats.wickets || 0} W · Econ {Number(stats.economy || 0).toFixed(2)}
      </p>
    </div>
  );
}

function isTeamName(candidate, team) {
  const normalizedCandidate = String(candidate || '').trim().toLowerCase();
  return [team?.name, team?.shortName]
    .filter(Boolean)
    .some((name) => String(name).trim().toLowerCase() === normalizedCandidate);
}

export function LiveMatchCard({
  match,
  balls = [],
  scorecard,
  summaries = [],
  insights,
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
  const matchInnings = scorecard?.innings || [];
  const currentInnings = matchInnings.find((innings) => innings.innings === match.innings);
  const activeBattingTeam =
    currentInnings?.battingTeam ||
    (match.innings === 2 ? match.teamB?.shortName : match.teamA?.shortName);
  const currentBattingStats = currentInnings?.batting || [];
  const currentBowlingStats = currentInnings?.bowling || [];
  const teamSquads = [match.teamA, match.teamB].filter(Boolean).map((team) => {
    const battingInnings = matchInnings.find((inn) => isTeamName(inn.battingTeam, team));
    const bowlingInnings = matchInnings.find((inn) => isTeamName(inn.bowlingTeam, team));
    return {
      team,
      batters: (battingInnings?.batting || []).map((batter) => batter.name),
      bowlers: (bowlingInnings?.bowling || []).map((bowler) => bowler.name),
      playingXI: Array.isArray(team.playingXI) ? team.playingXI : [],
      substitutes: Array.isArray(team.substitutes) ? team.substitutes : [],
    };
  });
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
          </div>
        </div>

        <div className="grid items-center gap-4 rounded-xl border border-kb-border bg-kb-surface p-4 sm:grid-cols-3">
          {/* Team A */}
          <div>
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
            <CurrentPlayerDetails
              isBatting={isTeamName(activeBattingTeam, match.teamA)}
              currentPlayers={match.currentPlayers}
              battingStats={currentBattingStats}
              bowlingStats={currentBowlingStats}
            />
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
          <div>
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
            <CurrentPlayerDetails
              isBatting={isTeamName(activeBattingTeam, match.teamB)}
              currentPlayers={match.currentPlayers}
              battingStats={currentBattingStats}
              bowlingStats={currentBowlingStats}
            />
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
          <h2 className="mb-1 text-base font-bold text-kb-text">Match Squads</h2>
          <p className="mb-4 text-xs text-kb-muted">
            Playing XIs show the 11 recorded starters. Batters and bowlers list players recorded in the scorecard.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {teamSquads.map(({ team, batters, bowlers, playingXI, substitutes }) => (
              <article
                key={team.shortName || team.name}
                className="rounded-xl border border-kb-border bg-kb-surface p-4 text-xs"
              >
                <h3 className="mb-3 font-bold text-kb-primary">{team.name}</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <h4 className="font-semibold text-kb-text">Batters</h4>
                    <PlayerNames players={batters} emptyText="No batters recorded yet." />
                  </div>
                  <div>
                    <h4 className="font-semibold text-kb-text">Bowlers</h4>
                    <PlayerNames players={bowlers} emptyText="No bowlers recorded yet." />
                  </div>
                </div>
                <div className="mt-4 border-t border-kb-border pt-3">
                  <h4 className="font-semibold text-kb-text">
                    Playing XI {playingXI.length === 11 ? '(11)' : ''}
                  </h4>
                  {playingXI.length === 11 ? (
                    <PlayerNames players={playingXI} emptyText="" />
                  ) : (
                    <p className="mt-1 text-[11px] text-kb-muted">
                      An 11-player lineup has not been recorded for this team.
                    </p>
                  )}
                </div>
                <div className="mt-4 border-t border-kb-border pt-3">
                  <h4 className="font-semibold text-kb-text">Substitutes</h4>
                  <PlayerNames
                    players={substitutes}
                    emptyText="No substitute players recorded."
                  />
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
