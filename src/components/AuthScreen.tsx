import { useState, type FormEvent } from 'react';
import { describeError } from '../game/errors';
import type { GameApi } from '../game/gameApi';
import { BrandMark } from './BrandMark';

interface AuthScreenProps {
  api: GameApi;
  onAuthed: () => void;
}

type Tabs = 'signin' | 'signup';

export function AuthScreen({ api, onAuthed }: AuthScreenProps) {
  const isDemo = api.mode === 'demo';
  const [tab, setTab] = useState<Tabs>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchTab = (next: Tabs) => {
    setTab(next);
    setError(null);
    setNotice(null);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    if (isDemo) {
      if (!name.trim()) {
        setError('Enter a landlord name to enter the city.');
        return;
      }
      setBusy(true);
      try {
        await api.signIn(name, '', '');
        onAuthed();
      } catch (err) {
        setError(describeError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    const cleanEmail = email.trim();
    if (tab === 'signup' && !name.trim()) {
      setError('Enter the name other landlords will see.');
      return;
    }
    if (!cleanEmail.includes('@')) {
      setError('Enter your email address.');
      return;
    }
    if (password.length < 6) {
      setError('Use a password with at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      if (tab === 'signup') {
        const result = await api.signUp(name, cleanEmail, password);
        if (result.needsConfirmation) {
          setNotice(`Almost in. Open the confirmation link sent to ${cleanEmail}, then sign in here.`);
          setTab('signin');
          setPassword('');
          return;
        }
        onAuthed();
      } else {
        await api.signIn('', cleanEmail, password);
        onAuthed();
      }
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  const heading = isDemo ? 'Enter the city' : tab === 'signin' ? 'Welcome back' : 'Become a landlord';
  const sub = isDemo
    ? 'Pick any landlord name. You start with £10,000 and a slice of London: 90 real venues with rivals already on the board.'
    : tab === 'signin'
      ? 'Sign in with your email and password.'
      : 'Create an account with your email. You start with £10,000 in cash.';
  const submitLabel = busy ? 'One moment…' : isDemo ? 'Start playing' : tab === 'signin' ? 'Sign in' : 'Create account';

  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="brand brand--big">
          <BrandMark size={40} />
          <span>Mango City</span>
        </div>
        <h1>Own a piece of London.</h1>
        <p className="auth-lede">
          Real venues from OpenStreetMap: cafes, shops, offices, landmarks and stations. Buy shares from 0.1% to
          100%, collect your slice of the rent every day, upgrade the place, and trade with other landlords.
        </p>
        <ul className="auth-points">
          <li>Buy any slice of 90 real London venues, from 0.1% up to 100%.</li>
          <li>Earn rent from daily visitors, pay running costs, and upgrade to raise both.</li>
          <li>Make offers to owners, list shares on the market, and watch prices drift every day.</li>
          <li>Climb the area, city and world leaderboards as your level and cash cap grow.</li>
        </ul>
        <p className={`mode-note${isDemo ? ' mode-note--demo' : ''}`}>
          <span className="mode-dot" aria-hidden="true" />
          {isDemo
            ? 'Demo mode: the city and its computer rivals live in this browser only.'
            : 'Live city: shared with every landlord online, in real time.'}
        </p>
      </section>

      <form className="auth-card" onSubmit={handleSubmit} noValidate>
        <h2>{heading}</h2>
        <p className="auth-sub">{sub}</p>

        {!isDemo && (
          <div className="tabs" role="group" aria-label="Sign in or create an account">
            <button type="button" aria-pressed={tab === 'signin'} onClick={() => switchTab('signin')}>
              Sign in
            </button>
            <button type="button" aria-pressed={tab === 'signup'} onClick={() => switchTab('signup')}>
              Create account
            </button>
          </div>
        )}

        {error && (
          <p className="form-note form-note--error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="form-note form-note--info" role="status">
            {notice}
          </p>
        )}

        {(isDemo || tab === 'signup') && (
          <div className="field">
            <label htmlFor="landlord-name">Landlord name</label>
            <input
              id="landlord-name"
              name="name"
              type="text"
              autoComplete="nickname"
              maxLength={24}
              placeholder={isDemo ? 'e.g. Mango' : 'e.g. Mango Malik'}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus={isDemo}
            />
            {isDemo && (
              <p className="field-hint">Demo rivals: Rita Ricci, Dev Patel, Nora Kim, Aiko Tanaka and Marco Silva. Pick another name.</p>
            )}
          </div>
        )}

        {!isDemo && (
          <>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoFocus={tab === 'signin'}
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                placeholder="At least 6 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
          </>
        )}

        <button type="submit" className="btn btn--primary btn--wide" disabled={busy}>
          {submitLabel}
        </button>
      </form>
    </div>
  );
}
