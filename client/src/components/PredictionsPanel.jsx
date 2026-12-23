import { useState } from 'react';
import { Lock, Sparkles, CheckCircle2 } from 'lucide-react';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', hint: 'Tight over / wicket' },
  { id: '6-10', label: '6–10 runs', hint: 'Steady scoring' },
  { id: '11+', label: '11+ runs', hint: 'Big over!' },
];

function getTargetOver(match) {
  if (!match) return { innings: 1, over: 0 };
  const innings = match.innings || 1;
  const score = (match.scores || []).find((s) => s.innings === innings);
  const legalBalls = score?.legalBalls || 0;
  const currentOver = Math.floor(legalBalls / 6);
  const intoOver = legalBalls % 6;
  const nextOver = intoOver > 0 ? currentOver + 1 : currentOver;
  if (nextOver >= (match.oversLimit || 20)) {
    return innings === 1 ? { innings: 2, over: 0 } : null;
  }
  return { innings, over: nextOver };
}

export function PredictionsPanel({ match, user, history = [], onSubmit }) {
  const target = getTargetOver(match);
  const [selected, setSelected] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const alreadyPredicted =
    target &&
    match &&
    history.some(
      (p) =>
        p.cycleId === match.cycleId &&
        p.innings === target.innings &&
        p.over === target.over
    );

  async function handlePredict(e) {
    e.preventDefault();
    if (!target || !onSubmit) return;
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      await onSubmit({ innings: target.innings, over: target.over, bucket: selected });
      setFeedback({
        type: 'ok',
        text: `Locked in "${selected}" for Innings ${target.innings}, Over ${target.over + 1}.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err.message || 'Could not save prediction' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Over predictions">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-violet-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-white sm:text-lg">Predict Next Over</h3>
        </div>
        {target && (
          <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-200">
            Inn {target.innings} · Over {target.over + 1}
          </span>
        )}
      </div>

      <p className="mb-4 text-xs text-kb-muted">
        Predict before the over starts. Exact bucket = <strong className="text-emerald-300">10 pts</strong>,
        adjacent bucket = <strong className="text-amber-300">3 pts</strong>, otherwise 0.
      </p>

      {!user ? (
        <div className="rounded-xl border border-kb-border bg-kb-bg/60 p-4 text-sm text-kb-muted">
          Sign in to lock in your prediction and climb the leaderboard.
        </div>
      ) : !target ? (
        <div className="flex items-center gap-2 rounded-xl border border-kb-border bg-kb-bg/60 p-4 text-sm text-kb-muted">
          <Lock className="h-4 w-4 text-amber-400" aria-hidden="true" />
          All overs in this cycle are complete. A new cycle starts shortly!
        </div>
      ) : (
        <form onSubmit={handlePredict} className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="Runs bucket">
            {BUCKETS.map((b) => {
              const active = selected === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelected(b.id)}
                  className={`rounded-xl border p-3 text-center transition ${
                    active
                      ? 'border-violet-400 bg-gradient-to-br from-indigo-600/40 to-violet-600/40 text-white shadow-glow'
                      : 'border-kb-border bg-kb-bg/60 text-kb-muted hover:border-kb-accent/60 hover:text-white'
                  }`}
                >
                  <span className="block text-sm font-bold">{b.label}</span>
                  <span className="mt-0.5 block text-[10px] opacity-80">{b.hint}</span>
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={submitting || alreadyPredicted}
            className="kb-btn-primary w-full"
          >
            {alreadyPredicted ? (
              <>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Already predicted Over {target.over + 1}
              </>
            ) : submitting ? (
              'Locking prediction...'
            ) : (
              `Lock Prediction (${selected})`
            )}
          </button>

          {feedback.text && (
            <p
              role={feedback.type === 'err' ? 'alert' : 'status'}
              className={`rounded-xl border px-3 py-2 text-xs ${
                feedback.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              {feedback.text}
            </p>
          )}
        </form>
      )}

      {/* Prediction history */}
      {user && (
        <div className="mt-5 border-t border-kb-border/60 pt-4">
          <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-kb-muted">
            Your Prediction History
          </h4>
          {history.length === 0 ? (
            <p className="text-xs text-kb-muted/70">No predictions yet for this match.</p>
          ) : (
            <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
              {history.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-kb-border/50 bg-kb-bg/50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-white">
                      Inn {p.innings} · Over {p.over + 1}
                    </span>
                    <span className="ml-2 text-kb-muted">
                      Picked <strong className="text-violet-300">{p.bucket}</strong>
                    </span>
                    {p.status === 'scored' && (
                      <span className="ml-2 text-kb-muted">(Actual: {p.actualRuns})</span>
                    )}
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                      p.status === 'pending'
                        ? 'bg-kb-surface text-kb-muted'
                        : p.points === 10
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : p.points === 3
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-red-500/15 text-red-300'
                    }`}
                  >
                    {p.status === 'pending' ? 'Pending' : `+${p.points} pts`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
