import { Sparkles, CloudRain } from 'lucide-react';

export function InsightsPanel({ insights }) {
  if (!insights) {
    return (
      <section className="kb-card p-5 sm:p-6 text-xs text-kb-muted">
        Loading AI estimates...
      </section>
    );
  }
  const { preview, review, estimates, dls } = insights;
  const winEntries = Object.entries(estimates?.winProbability || {});

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="AI match estimates">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-kb-accent" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text sm:text-lg">AI Estimates</h3>
        </div>
        <span className="rounded-full border border-kb-border bg-kb-secondary px-2.5 py-0.5 text-[10px] font-semibold uppercase text-kb-text">
          Estimates (Not a trained model)
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-2 text-xs">
        <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5 space-y-1.5">
          <p className="font-semibold text-kb-primary">{preview?.title}</p>
          <p className="text-kb-muted">{preview?.summary}</p>
          <p className="pt-2 font-semibold text-kb-primary">{review?.title}</p>
          <p className="text-kb-text">{review?.summary}</p>
        </div>

        <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5 space-y-2">
          <p className="font-semibold text-kb-text">Live Heuristic Estimates</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-kb-border bg-kb-card p-2">
              <span className="block text-[10px] text-kb-muted">Next Over Runs</span>
              <span className="text-sm font-bold text-kb-primary">{estimates?.nextOverRuns}</span>
            </div>
            <div className="rounded-lg border border-kb-border bg-kb-card p-2">
              <span className="block text-[10px] text-kb-muted">Projected Total</span>
              <span className="text-sm font-bold text-kb-primary">{estimates?.projectedInningsTotal}</span>
            </div>
            <div className="rounded-lg border border-kb-border bg-kb-card p-2">
              <span className="block text-[10px] text-kb-muted">Wicket Prob</span>
              <span className="text-sm font-bold text-kb-danger">{estimates?.wicketProbabilityPct}%</span>
            </div>
            <div className="rounded-lg border border-kb-border bg-kb-card p-2">
              <span className="block text-[10px] text-kb-muted">Boundary Prob</span>
              <span className="text-sm font-bold text-kb-success">{estimates?.boundaryProbabilityPct}%</span>
            </div>
          </div>

          {winEntries.length === 2 && (
            <div className="pt-1">
              <div className="mb-1 flex justify-between text-[11px] font-semibold text-kb-text">
                <span>{winEntries[0][0]} {winEntries[0][1]}%</span>
                <span>{winEntries[1][0]} {winEntries[1][1]}%</span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-kb-card border border-kb-border">
                <div className="bg-kb-primary" style={{ width: `${winEntries[0][1]}%` }} />
                <div className="bg-kb-accent" style={{ width: `${winEntries[1][1]}%` }} />
              </div>
            </div>
          )}

          <p className="text-[10px] text-kb-muted">
            Accuracy tracking: {estimates?.accuracyTracking?.status || 'Insufficient data'}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-kb-border bg-kb-surface p-3 text-xs text-kb-muted">
        <CloudRain className="mt-0.5 h-4 w-4 shrink-0 text-kb-primary" aria-hidden="true" />
        <div>
          <strong className="text-kb-text">DLS Calculator:</strong>{' '}
          {dls?.reason || 'Verified ICC DLS resource tables required.'}
        </div>
      </div>
    </section>
  );
}
