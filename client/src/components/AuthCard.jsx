import { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, Shield, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { KrikbuzzLogo } from './KrikbuzzLogo.jsx';

export function AuthCard({ onSuccess }) {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'admin' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError('');

    if (mode === 'signup' && password !== confirmPassword) {
      setFormError('Passwords do not match');
      return;
    }

    setSubmitting(true);
    try {
      let authedUser;
      if (mode === 'signup') {
        authedUser = await signup({ name, email, password });
      } else {
        authedUser = await login({
          email,
          password,
          requiredRole: mode === 'admin' ? 'admin' : undefined,
        });
      }
      setName('');
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setFormError('');
      onSuccess?.(authedUser);
    } catch (err) {
      setFormError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="kb-card w-full p-6"
      aria-labelledby="auth-heading"
    >
      <div className="mb-4">
        <KrikbuzzLogo />
        <h2 id="auth-heading" className="mt-4 text-xl font-bold text-kb-text">
          {mode === 'admin'
            ? 'Admin Sign In'
            : mode === 'signup'
              ? 'Create fan account'
              : 'Sign in to Krikbuzz'}
        </h2>
        <p className="mt-1 text-xs text-kb-muted">
          {mode === 'admin'
            ? 'Sign in with your configured .env admin email and password.'
            : 'Sign in to watch live analysis, predict overs & join the fan zone.'}
        </p>
      </div>

      <div
        className="mb-5 grid grid-cols-3 gap-1 rounded-xl border border-kb-border bg-kb-surface p-1"
        role="tablist"
        aria-label="Authentication mode"
      >
        {[
          { id: 'login', label: 'Fan Login' },
          { id: 'admin', label: 'Admin Login' },
          { id: 'signup', label: 'Sign Up' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            onClick={() => {
              setMode(t.id);
              setFormError('');
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              mode === t.id
                ? 'bg-kb-primary text-kb-primary-fg'
                : 'text-kb-muted hover:text-kb-text'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        {mode === 'signup' && (
          <div>
            <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-kb-muted">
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
          <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-kb-muted">
            {mode === 'admin' ? 'Admin email' : 'Email address'}
          </label>
          <div className="relative">
            {mode === 'admin' ? (
              <Shield className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-kb-accent" />
            ) : (
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-kb-muted" />
            )}
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={mode === 'admin' ? 'admin@example.com' : 'fan@example.com'}
              className="kb-input pl-10"
            />
          </div>
        </div>

        <div>
          <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-kb-muted">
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
              className="absolute right-3 top-1/2 -translate-y-1/2 text-kb-muted hover:text-kb-text"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mode === 'signup' && (
          <div>
            <label htmlFor="auth-confirm" className="mb-1 block text-xs font-medium text-kb-muted">
              Confirm password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-kb-muted" />
              <input
                id="auth-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="kb-input pl-10"
              />
            </div>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-sm text-kb-danger"
          >
            {formError}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className={mode === 'admin' ? 'kb-btn-accent w-full' : 'kb-btn-primary w-full'}
        >
          {submitting
            ? mode === 'signup'
              ? 'Creating account...'
              : 'Signing in...'
            : mode === 'admin'
              ? 'Sign in as Admin'
              : mode === 'signup'
                ? 'Create account'
                : 'Log in'}
        </button>
      </form>
    </section>
  );
}
