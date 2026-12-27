import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import * as apiClient from "./api";
import { ApiError } from "./api";
import type { User } from "./types";

const TOKEN_KEY = "krikbuzz.token";

// Some browsers block storage in private mode; the app then simply forgets the login on reload.
function readToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function writeToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

/** Stops wicket alerts on this phone. The server drops the dead address at the next wicket. */
async function stopAlerts(): Promise<void> {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith("krikbuzz.alerts.")) window.localStorage.removeItem(key);
    }
    const registration = await navigator.serviceWorker?.getRegistration();
    await (await registration?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    // Logging out must still work.
  }
}

interface Auth {
  user: User | null;
  token: string | null;
  /** True while a saved login is being checked with the server. */
  checking: boolean;
  login(input: { email: string; password: string }): Promise<void>;
  signup(input: { email: string; password: string; name: string }): Promise<void>;
  logout(): void;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(readToken);
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState<boolean>(() => readToken() !== null);

  // A saved token is only trusted after the server confirms it.
  useEffect(() => {
    const saved = readToken();
    if (!saved) return;
    const abort = new AbortController();
    apiClient
      .me(saved, abort.signal)
      .then((u) => setUser(u))
      .catch((err) => {
        if (abort.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          writeToken(null);
          setToken(null);
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) setChecking(false);
      });
    return () => abort.abort();
  }, []);

  const accept = useCallback((session: apiClient.Session) => {
    writeToken(session.token);
    setToken(session.token);
    setUser(session.user);
  }, []);

  const value = useMemo<Auth>(
    () => ({
      user,
      token,
      checking,
      login: async (input) => accept(await apiClient.login(input)),
      signup: async (input) => accept(await apiClient.signup(input)),
      logout: () => {
        void stopAlerts();
        writeToken(null);
        setToken(null);
        setUser(null);
      },
    }),
    [user, token, checking, accept],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside <AuthProvider>");
  return auth;
}
