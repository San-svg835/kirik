import { useEffect, useState } from 'react';
import { BarChart3, Clock, Lock } from 'lucide-react';

function formatCountdown(closesAt, nowMs) {
  const diff = Math.max(0, new Date(closesAt).getTime() - nowMs);
  if (diff <= 0) return 'Closed';
  const totalMins = Math.floor(diff / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours >= 1) return `${hours}h ${mins}m left`;
  const secs = Math.floor((diff % 60000) / 1000);
  return `${mins}m ${String(secs).padStart(2, '0')}s left`;
}

export function PollsPanel({ polls = [], user, onVote, onCreate }) {
  const [nowMs, setNowMs] = useState(Date.now());
  const [question, setQuestion] = useState('');
  const [optText, setOptText] = useState('India, Australia');
  const [durationHours, setDurationHours] = useState(3);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    const options = optText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await onCreate?.({
        question: question.trim(),
        options,
        durationHours: Number(durationHours) || 3,
      });
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Could not create poll');
    }
  }

  async function handleVote(pollId, optionId) {
    setError('');
    try {
      await onVote?.(pollId, optionId);
    } catch (err) {
      setError(err.message || 'Could not submit vote');
    }
  }

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Live fan polls">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-kb-accent" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text">Live Polls</h3>
        </div>
        <span className="text-[11px] text-kb-muted">For fun · No points</span>
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-kb-danger">
          {error}
        </p>
      )}

      {user?.role === 'admin' && onCreate && (
        <form onSubmit={handleCreate} className="mb-4 space-y-2 rounded-xl border border-kb-border bg-kb-surface p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-kb-primary">
            Admin: New Poll (Duration in Hours)
          </p>
          <input
            type="text"
            required
            placeholder="Poll question..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            className="kb-input py-1.5 text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              placeholder="Options (comma separated)"
              value={optText}
              onChange={(e) => setOptText(e.target.value)}
              className="kb-input flex-1 py-1.5 text-xs"
            />
            <select
              value={durationHours}
              onChange={(e) => setDurationHours(Number(e.target.value))}
              aria-label="Duration in hours"
              className="kb-input w-28 py-1.5 text-xs"
            >
              <option value={1}>1 hour</option>
              <option value={3}>3 hours</option>
              <option value={6}>6 hours</option>
              <option value={12}>12 hours</option>
              <option value={24}>24 hours</option>
            </select>
            <button type="submit" className="kb-btn-primary px-3 py-1.5 text-xs">
              Create
            </button>
          </div>
        </form>
      )}

      {polls.length === 0 ? (
        <p className="rounded-xl border border-kb-border bg-kb-surface p-4 text-center text-xs text-kb-muted">
          No active polls right now.
        </p>
      ) : (
        <div className="space-y-3">
          {polls.map((poll) => {
            const isClosed = poll.closed || new Date(poll.closesAt).getTime() <= nowMs;
            const total = poll.totalVotes || 0;
            return (
              <div
                key={poll.id}
                className="rounded-xl border border-kb-border bg-kb-surface p-4"
              >
                <div className="mb-2.5 flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-kb-text">{poll.question}</p>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      isClosed
                        ? 'border-kb-border bg-kb-card text-kb-muted'
                        : 'border-kb-primary/30 bg-kb-secondary text-kb-text'
                    }`}
                  >
                    {isClosed ? <Lock className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                    {formatCountdown(poll.closesAt, nowMs)}
                  </span>
                </div>
                <div className="space-y-2">
                  {(poll.options || []).map((opt) => {
                    const pct = total > 0 ? Math.round(((opt.votes || 0) / total) * 100) : 0;
                    const chosen = poll.userVoteOptionId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!user || isClosed || Boolean(poll.userVoteOptionId)}
                        onClick={() => handleVote(poll.id, opt.id)}
                        className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-xs transition ${
                          chosen
                            ? 'border-kb-primary font-semibold text-kb-text'
                            : 'border-kb-border bg-kb-card text-kb-text hover:border-kb-primary'
                        } disabled:cursor-default`}
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-kb-secondary transition-all"
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2">
                          <span className="font-medium">{opt.label}</span>
                          <span className="text-[11px] text-kb-muted">
                            {opt.votes || 0} ({pct}%)
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-kb-muted">{total} total vote{total === 1 ? '' : 's'}</p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
