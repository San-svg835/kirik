import { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export function AuthCard({ onSuccess }) {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await signup({ name, email, password });
      } else {
        await login({ email, password });
      }
      onSuccess?.();
    } catch (err) {
      setFormError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="kb-card mx-auto w-full max-w-md p-6 sm:p-7"
      aria-labelledby="auth-heading"
    >
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h2 id="auth-heading" className="text-xl font-bold text-white">
            {mode === 'login' ? 'Welcome back' : 'Create fan account'}
          </h2>
          <p className="mt-1 text-sm text-kb-muted">
            {mode === 'login'
              ? 'Sign in to predict overs, chat live, and ask the match.'
              : 'Join Krikbuzz Live — new accounts start as fan role.'}
          </p>
        </div>
      </div>

      <div
        className="mb-5 grid grid-cols-2 rounded-xl border border-kb-border bg-kb-bg/60 p-1"
        role="tablist"
        aria-label="Authentication mode"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => {
            setMode('login');
            setFormError('');
          }}
          className={`rounded-lg py-2 text-sm font-semibold transition ${
            mode === 'login'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-glow'
              : 'text-kb-muted hover:text-white'
          }`}
        >
          Log in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          onClick={() => {
            setMode('signup');
            setFormError('');
          }}
          className={`rounded-lg py-2 text-sm font-semibold transition ${
            mode === 'signup'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-glow'
              : 'text-kb-muted hover:text-white'
          }`}
        >
          Sign up
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {mode === 'signup' && (
          <div>
            <label htmlFor="auth-name" className="mb-1.5 block text-xs font-medium text-kb-muted">
              Full name
            </label>
            <div className="relative">
              <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-kb-muted" />
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Virat Fan"
                className="kb-input pl-10"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium text-kb-muted">
            Email address
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-kb-muted" />
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="kb-input pl-10"
            />
          </div>
        </div>

        <div>
          <label htmlFor="auth-password" className="mb-1.5 block text-xs font-medium text-kb-muted">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-kb-muted" />
            <input
              id="auth-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter password'}
              className="kb-input pl-10 pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-kb-muted hover:text-white"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
          >
            {formError}
          </div>
        )}

        <button type="submit" disabled={submitting} className="kb-btn-primary w-full">
          {submitting
            ? mode === 'signup'
              ? 'Creating account...'
              : 'Signing in...'
            : mode === 'signup'
              ? 'Create account'
              : 'Log in'}
        </button>
      </form>
    </section>
  );
}
