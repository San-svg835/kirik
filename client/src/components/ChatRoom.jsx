import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Pin, Reply, Send, ShieldAlert, Users, X } from 'lucide-react';

const REACTION_EMOJIS = ['👏', '🔥', '🏏', '😮', '❤️', '😂'];

export function ChatRoom({
  messages = [],
  syncError = '',
  user,
  onlineCount = 0,
  onSend,
  onReact,
  onPin,
}) {
  const [text, setText] = useState('');
  const [replyTarget, setReplyTarget] = useState(null);
  const [asAnnouncement, setAsAnnouncement] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const pinnedAnnouncements = messages.filter((m) => m.isPinned || m.isAnnouncement);
  const messageById = new Map(messages.map((m) => [m.id, m]));

  async function handleSubmit(e) {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || !onSend) return;
    setSending(true);
    setError('');
    try {
      await onSend(cleaned, {
        ...(replyTarget ? { replyTo: replyTarget.id } : {}),
        ...(user?.role === 'admin' && asAnnouncement ? { isAnnouncement: true, isPinned: true } : {}),
      });
      setText('');
      setReplyTarget(null);
      setAsAnnouncement(false);
    } catch (err) {
      setError(err.message || 'Message could not be sent');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="kb-card flex flex-col p-5 sm:p-6" aria-label="Match chat room">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text sm:text-lg">Fan Chat</h3>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-kb-border bg-kb-secondary px-2.5 py-0.5 text-[11px] font-semibold text-kb-text">
            <Users className="h-3 w-3" aria-hidden="true" />
            {onlineCount} online
          </span>
          <span className="rounded-full border border-kb-border bg-kb-surface px-2.5 py-0.5 text-[11px] text-kb-muted">
            Max 5 / 10s
          </span>
        </div>
      </div>

      {syncError && (
        <p role="alert" className="mb-3 rounded-lg border border-kb-danger/40 bg-kb-danger/10 px-3 py-2 text-xs text-kb-danger">
          Chat history could not be refreshed: {syncError}
        </p>
      )}

      {pinnedAnnouncements.length > 0 && (
        <div className="mb-3 space-y-1.5">
          {pinnedAnnouncements.slice(-2).map((pin) => (
            <div
              key={`pin-${pin.id}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-kb-accent/50 bg-kb-surface px-3 py-2 text-xs text-kb-text"
            >
              <span className="flex items-center gap-2">
                <Pin className="h-3.5 w-3.5 shrink-0 text-kb-accent" aria-hidden="true" />
                <strong>{pin.userName}:</strong> {pin.text}
              </span>
              {user?.role === 'admin' && onPin && (
                <button
                  type="button"
                  onClick={() => onPin(pin.id, false)}
                  className="text-[10px] font-semibold text-kb-accent underline"
                >
                  Unpin
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div
        ref={listRef}
        className="mb-3 max-h-80 min-h-[180px] flex-1 space-y-2.5 overflow-y-auto rounded-xl border border-kb-border bg-kb-surface p-3.5"
        role="log"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-kb-muted">
            No messages yet. Start the match conversation!
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = user && msg.userId === user.id;
            const initials = (msg.userName || 'F').slice(0, 1).toUpperCase();
            const parent = msg.replyTo ? messageById.get(msg.replyTo) : null;
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${isMine ? 'flex-row-reverse' : ''}`}
              >
                {msg.avatarUrl ? (
                  <img
                    src={msg.avatarUrl}
                    alt={`${msg.userName} avatar`}
                    className="h-7 w-7 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-kb-primary text-xs font-bold text-kb-primary-fg">
                    {initials}
                  </span>
                )}
                <div className="max-w-[82%] space-y-1">
                  <div
                    className={`rounded-2xl px-3.5 py-2 text-xs ${
                      isMine
                        ? 'bg-kb-primary text-kb-primary-fg'
                        : 'border border-kb-border bg-kb-card text-kb-text'
                    }`}
                  >
                    <div className="mb-0.5 flex items-center gap-2">
                      <span className="font-semibold opacity-95">{msg.userName}</span>
                      {msg.isAnnouncement && (
                        <span className="rounded bg-kb-accent px-1.5 py-0.5 text-[9px] font-bold uppercase text-kb-accent-fg">
                          Announcement
                        </span>
                      )}
                      {msg.createdAt && (
                        <span className="text-[10px] opacity-70">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>
                    {parent && (
                      <p className="mb-1 truncate rounded border border-kb-border/40 bg-black/10 px-2 py-0.5 text-[10px] opacity-85">
                        Replying to {parent.userName}: {parent.text}
                      </p>
                    )}
                    <p className="break-words leading-relaxed">{msg.text}</p>
                  </div>

                  <div className={`flex flex-wrap items-center gap-1 ${isMine ? 'justify-end' : ''}`}>
                    {(msg.reactions || []).map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        disabled={!user}
                        onClick={() => onReact?.(msg.id, r.emoji)}
                        className="rounded-full border border-kb-border bg-kb-card px-1.5 py-0.5 text-[10px] text-kb-text hover:border-kb-primary"
                      >
                        {r.emoji} {r.userIds?.length || 0}
                      </button>
                    ))}
                    {user && (
                      <>
                        {REACTION_EMOJIS.slice(0, 3).map((emoji) => (
                          <button
                            key={`add-${msg.id}-${emoji}`}
                            type="button"
                            aria-label={`React with ${emoji}`}
                            onClick={() => onReact?.(msg.id, emoji)}
                            className="rounded px-1 text-[11px] opacity-65 hover:opacity-100"
                          >
                            {emoji}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setReplyTarget(msg)}
                          className="inline-flex items-center gap-0.5 rounded px-1 text-[10px] text-kb-muted hover:text-kb-text"
                        >
                          <Reply className="h-3 w-3" aria-hidden="true" />
                          Reply
                        </button>
                        {user.role === 'admin' && onPin && (
                          <button
                            type="button"
                            onClick={() => onPin(msg.id, !msg.isPinned)}
                            className="inline-flex items-center gap-0.5 rounded px-1 text-[10px] text-kb-accent hover:underline"
                          >
                            <Pin className="h-3 w-3" aria-hidden="true" />
                            {msg.isPinned ? 'Unpin' : 'Pin'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {!user ? (
        <div className="rounded-xl border border-kb-border bg-kb-surface p-3 text-center text-xs text-kb-muted">
          Sign in to join the live chat room.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2">
          {replyTarget && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-kb-border bg-kb-secondary px-3 py-1.5 text-[11px] text-kb-text">
              <span className="truncate">
                Replying to <strong>{replyTarget.userName}</strong>: {replyTarget.text}
              </span>
              <button
                type="button"
                aria-label="Cancel reply"
                onClick={() => setReplyTarget(null)}
                className="text-kb-muted hover:text-kb-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-kb-danger"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {user.role === 'admin' && (
            <label className="flex items-center gap-2 text-[11px] text-kb-muted">
              <input
                type="checkbox"
                checked={asAnnouncement}
                onChange={(e) => setAsAnnouncement(e.target.checked)}
              />
              Post as pinned admin announcement
            </label>
          )}
          <div className="flex gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="chat-input"
              type="text"
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something about the match..."
              className="kb-input flex-1"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="kb-btn-primary shrink-0 px-4"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
