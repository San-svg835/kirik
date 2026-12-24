import { Trophy } from 'lucide-react';

export function LeaderboardCard({ rows = [], currentUserId }) {
  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Live leaderboard">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 text-kb-accent" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text sm:text-lg">Leaderboard</h3>
        </div>
        <span className="text-xs text-kb-muted">Top {rows.length || 0}</span>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-kb-border bg-kb-surface p-6 text-center text-xs text-kb-muted">
          No scored predictions yet. Complete an over to populate the live rankings!
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-kb-border text-kb-muted">
                <th className="py-2 pr-2 font-medium">#</th>
                <th className="py-2 px-2 font-medium">Fan</th>
                <th className="py-2 px-2 text-right font-medium">Hits</th>
                <th className="py-2 pl-2 text-right font-medium">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-kb-border">
              {rows.map((row) => {
                const isMe = currentUserId && row.userId === currentUserId;
                return (
                  <tr
                    key={row.userId}
                    className={isMe ? 'bg-kb-secondary font-semibold text-kb-text' : 'text-kb-text'}
                  >
                    <td className="py-2.5 pr-2">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                          row.rank === 1
                            ? 'bg-kb-accent text-kb-accent-fg'
                            : 'border border-kb-border bg-kb-surface text-kb-muted'
                        }`}
                      >
                        {row.rank}
                      </span>
                    </td>
                    <td className="py-2.5 px-2">
                      {row.name} {isMe && <span className="ml-1 text-[10px] text-kb-primary">(You)</span>}
                    </td>
                    <td className="py-2.5 px-2 text-right text-kb-muted">
                      {row.exactHits}/{row.predictions}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-bold text-kb-primary">
                      {row.points}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
