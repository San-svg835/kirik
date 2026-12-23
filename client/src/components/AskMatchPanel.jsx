import { useState } from 'react';
import { Bot, Mic, Send, Sparkles } from 'lucide-react';

const QUICK_QUESTIONS = [
  'What is the current score and run rate?',
  'Who is the top scorer so far?',
  'Who has taken the most wickets?',
  'How many boundaries and extras so far?',
];

export function AskMatchPanel({ matchId = 'demo', onAsk }) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [qaHistory, setQaHistory] = useState([]);

  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  function handleVoiceInput() {
    if (!SpeechRecognition || listening) return;
    setError('');
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        submitQuestion(transcript);
      }
    };
    recognition.onerror = () => {
      setError('Voice input failed or microphone permission was denied.');
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  async function submitQuestion(text) {
    const cleaned = text.trim();
    if (!cleaned || !onAsk || asking) return;
    setAsking(true);
    setError('');
    try {
      const res = await onAsk(cleaned, matchId);
      setQaHistory((prev) => [
        { id: `${Date.now()}-${prev.length}`, question: cleaned, answer: res.answer },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Unable to answer right now');
    } finally {
      setAsking(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    submitQuestion(question);
  }

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Ask the Match AI">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-violet-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-white sm:text-lg">Ask the Match</h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-200">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Fact-grounded AI
        </span>
      </div>

      <p className="mb-3 text-xs text-kb-muted">
        Ask about live scores, batters, bowlers, overs, extras, or wickets. Answers only use verified match facts.
      </p>

      {/* Suggested prompts */}
      <div className="mb-4 flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={asking}
            onClick={() => submitQuestion(q)}
            className="rounded-lg border border-kb-border bg-kb-bg/60 px-2.5 py-1 text-[11px] text-kb-muted transition hover:border-violet-500/60 hover:text-white disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="flex gap-2">
          <label htmlFor="ask-match-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-match-input"
            type="text"
            maxLength={300}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask e.g. Who is top scorer or how many extras?"
            className="kb-input flex-1"
          />
          {SpeechRecognition && (
            <button
              type="button"
              disabled={asking}
              onClick={handleVoiceInput}
              aria-label={listening ? 'Listening for voice question' : 'Ask with voice'}
              className={`kb-btn-secondary shrink-0 px-3 ${listening ? 'border-red-400 text-red-300' : ''}`}
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="kb-btn-primary shrink-0 px-4"
            aria-label="Ask the Match"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{asking ? 'Thinking...' : 'Ask'}</span>
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300"
          >
            {error}
          </p>
        )}
      </form>

      {/* Q&A History */}
      <div className="mt-4 space-y-2.5">
        {qaHistory.length === 0 ? (
          <p className="rounded-xl border border-kb-border/50 bg-kb-bg/40 p-4 text-center text-xs text-kb-muted">
            Ask a question above or pick a quick prompt to inspect live match facts.
          </p>
        ) : (
          <ul className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
            {qaHistory.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-kb-border/60 bg-kb-bg/60 p-3.5 text-xs"
              >
                <p className="font-semibold text-violet-300">Q: {item.question}</p>
                <p className="mt-1.5 leading-relaxed text-kb-text">{item.answer}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
