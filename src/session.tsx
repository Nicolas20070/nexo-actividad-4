import { createContext, useContext, useEffect, useReducer, type ReactNode } from 'react';
import { api, setCsrfToken } from './api';

export type User = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'gestor' | 'consulta';
};

type Session = { user: User; csrf: string };
type SessionState = { phase: 'loading' | 'anonymous'; user: null }
  | { phase: 'authenticated'; user: User };
type SessionAction = { type: 'authenticated'; user: User } | { type: 'ended' };

function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'authenticated':
      return { phase: 'authenticated', user: action.user };
    case 'ended':
      return { phase: 'anonymous', user: null };
    default:
      return state;
  }
}

type SessionValue = SessionState & {
  signIn: (session: Session) => void;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(sessionReducer, { phase: 'loading', user: null });

  function signIn(session: Session) {
    setCsrfToken(session.csrf);
    dispatch({ type: 'authenticated', user: session.user });
  }

  function endSession() {
    setCsrfToken('');
    dispatch({ type: 'ended' });
  }

  async function signOut() {
    await api('/logout', { method: 'POST' });
    endSession();
  }

  useEffect(() => {
    const request = new AbortController();
    api<Session>('/me', { signal: request.signal })
      .then((session) => {
        if (!request.signal.aborted) signIn(session);
      })
      .catch(() => {
        if (!request.signal.aborted) endSession();
      });
    return () => request.abort();
  }, []);

  return (
    <SessionContext.Provider value={{ ...state, signIn, signOut }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Se requiere el proveedor de sesión de Nexo.');
  return session;
}
