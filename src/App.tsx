import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { BrandMark } from './components/BrandMark';
import { GameScreen } from './components/GameScreen';
import { getApi } from './game/backend';
import { describeError } from './game/errors';

type AuthPhase =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; meId: string }
  | { status: 'error'; message: string };

export default function App() {
  const api = useMemo(() => getApi(), []);
  const [auth, setAuth] = useState<AuthPhase>({ status: 'loading' });

  const checkSession = useCallback(async () => {
    try {
      const id = await api.currentPlayerId();
      setAuth(id ? { status: 'signed-in', meId: id } : { status: 'signed-out' });
    } catch (error) {
      setAuth({ status: 'error', message: describeError(error) });
    }
  }, [api]);

  useEffect(() => {
    void checkSession();
    return api.onAuthChange(() => {
      void checkSession();
    });
  }, [api, checkSession]);

  if (auth.status === 'loading') {
    return (
      <div className="centered-screen">
        <div>
          <BrandMark size={46} />
          <p>Opening the city…</p>
        </div>
      </div>
    );
  }

  if (auth.status === 'error') {
    return (
      <div className="centered-screen">
        <div>
          <BrandMark size={46} />
          <p>{auth.message}</p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setAuth({ status: 'loading' });
              void checkSession();
            }}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (auth.status === 'signed-out') {
    return (
      <AuthScreen
        api={api}
        onAuthed={() => {
          void checkSession();
        }}
      />
    );
  }

  return <GameScreen key={auth.meId} api={api} meId={auth.meId} onSignedOut={() => void checkSession()} />;
}
