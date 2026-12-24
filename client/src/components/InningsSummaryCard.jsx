import { FileText } from 'lucide-react';

export function InningsSummaryCard({ summaries = [] }) {
  if (!summaries.length) {
    return (
      <section className="kb-card p-5 sm:p-6" aria-label="Innings summary">
        <div className="mb-2 flex items-center gap-2">
          <FileText className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text">Innings Summary</h3>
        </div>
        <p className="text-xs text-kb-muted">
          Three key highlights will appear automatically when an innings finishes.
        </p>
      </section>
    );
  }
  const latest = summaries[0];

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Innings summary">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text">
            Innings {latest.innings} Summary · Cycle #{latest.cycleId}
          </h3>
        </div>
        <span className="rounded-full border border-kb-border bg-kb-secondary px-2.5 py-0.5 text-[11px] font-semibold text-kb-text">
          {latest.battingTeam} {latest.runs}/{latest.wickets} ({latest.overs} ov)
        </span>
      </div>

      <p className="text-sm text-kb-text">{latest.summary}</p>
      <ul className="mt-3 space-y-1.5 text-xs">
        {(latest.highlights || []).map((item, idx) => (
          <li
            key={idx}
            className="rounded-lg border border-kb-border bg-kb-surface px-3 py-2 text-kb-text"
          >
            <strong className="mr-1.5 text-kb-primary">{idx + 1}.</strong>
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
