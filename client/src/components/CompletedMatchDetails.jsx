import { useEffect, useState } from 'react';
import { ArrowLeft, Award, Sparkles, Trophy } from 'lucide-react';
import { api } from '../services/api.js';
import { TeamFlag } from './TeamFlag.jsx';

export function CompletedMatchDetails({ matchId, matchMeta = null, onBack }) {
  const [scorecard, setScorecard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDetails() {
    if (!matchId) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.scorecard(matchId);
      setScorecard(res.scorecard || null);
    } catch (err) {
      setError(err.message || 'Unable to load completed match details');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetails();
  }, [matchId]);

  if (loading) {
    return (
      <div className="kb-card animate-pulse space-y-4 p-6" aria-busy="true">
        <div className="h-6 w-48 rounded bg-kb-surface" />
        <div className="h-24 rounded-xl bg-kb-surface" />
        <div className="h-48 rounded-xl bg-kb-surface" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="kb-card p-6 space-y-3" role="alert">
        <button type="button" onClick={onBack} className="kb-btn-secondary text-xs">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </button>
        <p className="text-sm font-semibold text-kb-danger">{error}</p>
        <button type="button" onClick={loadDetails} className="kb-btn-primary text-xs">
          Retry
        </button>
      </div>
    );
  }

  const inningsList = scorecard?.innings || [];
  const summary = scorecard?.completedSummary || {};
  const title = scorecard?.title || matchMeta?.title || 'Completed Match';
  const competition = scorecard?.competition || matchMeta?.competition || '';
  const venue = scorecard?.venue || matchMeta?.venue || '';
  const format = scorecard?.format || matchMeta?.format || '';
  const teamA = scorecard?.teamA || matchMeta?.teamA;
  const teamB = scorecard?.teamB || matchMeta?.teamB;

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="kb-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onBack} className="kb-btn-secondary text-xs">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Matches
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-kb-primary/30 bg-kb-secondary px-3 py-1 text-[11px] font-bold uppercase text-kb-primary">
              Completed
            </span>
            {scorecard?.isGeneratedDemoData && (
              <span className="rounded-full border border-kb-accent/40 bg-kb-accent/10 px-3 py-1 text-[10px] font-bold uppercase text-kb-accent">
                Generated demo data · not official
              </span>
            )}
          </div>
        </div>

        <div>
          <p className="text-xs text-kb-muted">
            {[format, competition, venue].filter(Boolean).join(' · ')}
          </p>
          <h1 className="mt-1 text-xl font-extrabold text-kb-text sm:text-2xl">{title}</h1>
        </div>

        {inningsList.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {inningsList.map((inn) => (
              <div
                key={`hdr-inn-${inn.innings}`}
                className="flex items-center justify-between rounded-xl border border-kb-border bg-kb-surface px-4 py-3"
              >
                <div className="flex items-center gap-2.5">
                  <TeamFlag
                    code={inn.innings === 1 ? teamA?.shortName || inn.battingTeam : teamB?.shortName || inn.battingTeam}
                    size="sm"
                  />
                  <div>
                    <p className="text-xs font-bold text-kb-text">{inn.battingTeam}</p>
                    <p className="text-[11px] text-kb-muted">Innings {inn.innings}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-lg font-extrabold text-kb-primary">
                    {inn.total.runs}/{inn.total.wickets}
                  </p>
                  <p className="text-[11px] text-kb-muted">
                    {inn.total.overs} ov · RR {inn.total.runRate}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Match Summary, Player of the Match & 3 Key Events */}
      <section className="kb-card p-5 sm:p-6 space-y-5" aria-label="Match Summary">
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 text-kb-accent" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-kb-text">Match Summary</h2>
        </div>

        <div className="rounded-xl border border-kb-primary/30 bg-kb-secondary/60 px-4 py-3">
          <p className="text-sm font-bold text-kb-primary">
            {summary.resultText || 'Match completed.'}
          </p>
        </div>

        {/* Player of the Match */}
        <div className="rounded-xl border border-kb-border bg-kb-surface p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-kb-accent">
            <Award className="h-4 w-4" aria-hidden="true" />
            Player of the Match
          </div>
          {summary.playerOfTheMatch ? (
            <div className="mt-2">
              <p className="text-base font-extrabold text-kb-text">
                {summary.playerOfTheMatch.name}{' '}
                {summary.playerOfTheMatch.team && (
                  <span className="text-xs font-semibold text-kb-muted">
                    ({summary.playerOfTheMatch.team})
                  </span>
                )}
              </p>
              {summary.playerOfTheMatch.contribution && (
                <p className="mt-1 text-xs text-kb-muted">
                  {summary.playerOfTheMatch.contribution}
                </p>
              )}
            </div>
          ) : (
            <p className="mt-2 text-xs text-kb-muted">
              No Player of the Match award is recorded for this match.
            </p>
          )}
        </div>

        {/* 3 Important Match Events */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-kb-muted">
            <Sparkles className="h-4 w-4 text-kb-accent" aria-hidden="true" />
            Key Match Highlights ({summary.highlights?.length || 0})
          </div>
          {summary.highlights?.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-3">
              {summary.highlights.map((ev, idx) => (
                <div
                  key={`hl-${idx}`}
                  className="rounded-xl border border-kb-border bg-kb-surface p-3.5 space-y-1.5"
                >
                  <span className="inline-block rounded-md bg-kb-card px-2 py-0.5 text-[10px] font-bold uppercase text-kb-primary border border-kb-border">
                    Highlight #{idx + 1}
                  </span>
                  <p className="text-xs font-bold text-kb-text">{ev.title}</p>
                  <p className="text-xs text-kb-muted">{ev.description}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-kb-border bg-kb-surface p-4 text-xs text-kb-muted">
              No ball-by-ball events were recorded for this match.
            </p>
          )}
        </div>
      </section>

      {/* Full Scorecard — Both Teams' Innings */}
      <section className="space-y-5" aria-label="Full Scorecard">
        <h2 className="text-lg font-extrabold text-kb-text">Full Scorecard</h2>
        {inningsList.length === 0 ? (
          <div className="kb-card p-6 text-xs text-kb-muted">
            No ball-by-ball scorecard data is available for this completed match.
          </div>
        ) : (
          inningsList.map((inn) => (
            <div key={`sc-inn-${inn.innings}`} className="kb-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-kb-border pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-kb-text">
                    Innings {inn.innings} — {inn.battingTeam}
                  </h3>
                  <p className="text-xs text-kb-muted">Bowling: {inn.bowlingTeam}</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-extrabold text-kb-primary">
                    {inn.total.runs}/{inn.total.wickets} ({inn.total.overs} ov)
                  </p>
                  <p className="text-xs text-kb-muted">Run Rate: {inn.total.runRate}</p>
                </div>
              </div>

              {/* Batting Table */}
              <div className="overflow-x-auto">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
                  Batting — {inn.battingTeam}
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
                    {inn.batting.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="py-3 text-kb-muted">
                          Batter-level details were not recorded.
                        </td>
                      </tr>
                    ) : inn.batting.map((b) => (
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

              {/* Extras & Total */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-4 py-2.5 text-xs">
                <span className="text-kb-muted">
                  <strong className="text-kb-text">Extras:</strong> {inn.total.extras.total} (Wd {inn.total.extras.wides}, Nb {inn.total.extras.noBalls}, B {inn.total.extras.byes}, Lb {inn.total.extras.legByes})
                </span>
                <span className="font-bold text-kb-primary">
                  Total: {inn.total.runs}/{inn.total.wickets} ({inn.total.overs} ov, RR {inn.total.runRate})
                </span>
              </div>

              {/* Bowling Table */}
              <div className="overflow-x-auto">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
                  Bowling — {inn.bowlingTeam}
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
                    {inn.bowling.length === 0 ? (
                      <tr>
                        <td colSpan="8" className="py-3 text-kb-muted">
                          Bowler-level details were not recorded.
                        </td>
                      </tr>
                    ) : inn.bowling.map((bw) => (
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

              {/* Fall of Wickets */}
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-kb-muted">
                  Fall of Wickets
                </h4>
                {inn.fallOfWickets.length === 0 ? (
                  <p className="text-xs text-kb-muted">No wickets fell in this innings.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {inn.fallOfWickets.map((f) => (
                      <div
                        key={`fow-${inn.innings}-${f.wicketNumber}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-kb-text">
                            {f.wicketNumber}-{f.score}
                          </span>{' '}
                          <span className="font-semibold text-kb-primary">{f.batterOut}</span>
                          <p className="text-[11px] text-kb-muted">
                            {f.dismissalText}
                            {f.dismissal?.bowler && <> · Bowler: {f.dismissal.bowler}</>}
                            {f.dismissal?.fielder && <> · Fielder: {f.dismissal.fielder}</>}
                          </p>
                        </div>
                        <span className="text-[11px] font-semibold text-kb-muted">
                          {f.overs} ov
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
