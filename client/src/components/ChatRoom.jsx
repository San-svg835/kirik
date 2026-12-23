import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';

export function ChatRoom({ messages = [], user, onSend }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  async function handleSubmit(e) {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || !onSend) return;
    setSending(true);
    setError('');
    try {
      await onSend(cleaned);
      setText('');
    } catch (err) {
      setError(err.message || 'Message could not be sent');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="kb-card flex flex-col p-5 sm:p-6" aria-label="Match chat room">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-violet-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-white sm:text-lg">Fan Zone Chat</h3>
        </div>
        <span className="rounded-full border border-kb-border bg-kb-surface px-2.5 py-0.5 text-[11px] text-kb-muted">
          Max 5 / 10s · Moderated
        </span>
      </div>

      {/* Messages list */}
      <div
        ref={listRef}
        className="mb-4 max-h-72 min-h-[180px] flex-1 space-y-2.5 overflow-y-auto rounded-2xl border border-kb-border/60 bg-kb-bg/60 p-3.5"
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
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${isMine ? 'flex-row-reverse' : ''}`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white">
                  {initials}
                </span>
                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-xs ${
                    isMine
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                      : 'border border-kb-border/60 bg-kb-surface text-kb-text'
                  }`}
                >
                  <div className="mb-0.5 flex items-center gap-2">
                    <span className="font-semibold opacity-90">{msg.userName}</span>
                    {msg.createdAt && (
                      <span className="text-[10px] opacity-60">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>
                  <p className="break-words leading-relaxed">{msg.text}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Input / error */}
      {!user ? (
        <div className="rounded-xl border border-kb-border bg-kb-bg/60 p-3 text-center text-xs text-kb-muted">
          Sign in to join the live chat room.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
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
