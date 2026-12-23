import { Sparkles, CloudRain } from 'lucide-react';

export function InsightsPanel({ insights }) {
  if (!insights) return null;
  const { preview, review, estimates, dls } = insights;
  const winEntries = Object.entries(estimates?.winProbability || {});

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="AI match insights and estimates">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-violet-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-white sm:text-lg">AI Match Insights</h3>
        </div>
        <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
          Estimates (Not a trained model)
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-2 text-xs">
        <div className="rounded-xl border border-kb-border/60 bg-kb-bg/50 p-3.5 space-y-1.5">
          <p className="font-semibold text-violet-300">{preview?.title}</p>
          <p className="text-kb-muted">{preview?.summary}</p>
          <p className="pt-2 font-semibold text-violet-300">{review?.title}</p>
          <p className="text-kb-text">{review?.summary}</p>
        </div>

        <div className="rounded-xl border border-kb-border/60 bg-kb-bg/50 p-3.5 space-y-2">
          <p className="font-semibold text-white">Live Heuristic Estimates</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-kb-surface p-2">
              <span className="block text-[10px] text-kb-muted">Next Over Runs</span>
              <span className="text-sm font-bold text-violet-300">{estimates?.nextOverRuns}</span>
            </div>
            <div className="rounded-lg bg-kb-surface p-2">
              <span className="block text-[10px] text-kb-muted">Projected Total</span>
              <span className="text-sm font-bold text-violet-300">{estimates?.projectedInningsTotal}</span>
            </div>
            <div className="rounded-lg bg-kb-surface p-2">
              <span className="block text-[10px] text-kb-muted">Wicket Prob</span>
              <span className="text-sm font-bold text-red-300">{estimates?.wicketProbabilityPct}%</span>
            </div>
            <div className="rounded-lg bg-kb-surface p-2">
              <span className="block text-[10px] text-kb-muted">Boundary Prob</span>
              <span className="text-sm font-bold text-emerald-300">{estimates?.boundaryProbabilityPct}%</span>
            </div>
          </div>

          {winEntries.length === 2 && (
            <div className="pt-1">
              <div className="mb-1 flex justify-between text-[11px] font-semibold text-kb-text">
                <span>{winEntries[0][0]} {winEntries[0][1]}%</span>
                <span>{winEntries[1][0]} {winEntries[1][1]}%</span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-kb-surface">
                <div className="bg-sky-500" style={{ width: `${winEntries[0][1]}%` }} />
                <div className="bg-amber-500" style={{ width: `${winEntries[1][1]}%` }} />
              </div>
            </div>
          )}

          <p className="text-[10px] text-kb-muted">
            Accuracy tracking: {estimates?.accuracyTracking?.status || 'Insufficient data'}
          </p>
        </div>
      </div>

      {/* DLS Guard notice */}
      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-kb-border/60 bg-kb-bg/40 p-3 text-xs text-kb-muted">
        <CloudRain className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
        <div>
          <strong className="text-white">DLS Calculator:</strong>{' '}
          {dls?.reason || 'Verified ICC DLS resource tables required.'}
        </div>
      </div>
    </section>
  );
}
