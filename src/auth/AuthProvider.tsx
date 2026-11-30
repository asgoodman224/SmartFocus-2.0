import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { clearPendingCheckIns, uploadPendingCheckIns } from '@/device/checkInQueue';
import { stopAllScreenTime } from '@/device/screenTime';
import { api, ApiError } from '@/services';
import { setAuthToken, setUnauthorizedHandler } from '@/services/http';
import { tokenStorage } from '@/services/tokenStorage';
import type { Account, AccountUpdate } from '@/types/models';

type AuthStatus = 'restoring' | 'signedOut' | 'signedIn';

interface AuthContextValue {
  status: AuthStatus;
  account: Account | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateAccount: (changes: AccountUpdate) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** The phone's time zone, sent at sign-in so reports use the user's local days. */
function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Holds the signed-in session. The token is kept in secure storage, restored
 * at launch, and attached to every API request.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('restoring');
  const [account, setAccount] = useState<Account | null>(null);

  const clearSession = useCallback(async () => {
    setAuthToken(null);
    setAccount(null);
    setStatus('signedOut');
    await tokenStorage.clear().catch(() => {});
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => void clearSession());
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  useEffect(() => {
    (async () => {
      const token = await tokenStorage.get().catch(() => null);
      if (!token) {
        setStatus('signedOut');
        return;
      }
      setAuthToken(token);
      try {
        setAccount(await api.getMe());
        setStatus('signedIn');
      } catch (caught) {
        // Offline at launch: stay signed in; screens show their own errors.
        if (caught instanceof ApiError && caught.status === 0) setStatus('signedIn');
        else await clearSession();
      }
    })();
  }, [clearSession]);

  const startSession = useCallback(async (token: string, signedInAccount: Account) => {
    await tokenStorage.set(token);
    setAuthToken(token);
    setAccount(signedInAccount);
    setStatus('signedIn');
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const { token, account } = await api.signIn({ email, password, timezone: deviceTimeZone() });
      await startSession(token, account);
    },
    [startSession],
  );

  const signUp = useCallback(
    async (email: string, password: string) => {
      const { token, account } = await api.signUp({ email, password, timezone: deviceTimeZone() });
      await startSession(token, account);
    },
    [startSession],
  );

  const signOut = useCallback(async () => {
    // Send any waiting check-ins while still signed in, then forget them and stop
    // Screen Time, so another account on this phone never gets this one's data.
    await uploadPendingCheckIns().catch(() => 0);
    await clearPendingCheckIns().catch(() => {});
    await stopAllScreenTime().catch(() => {});
    // Clear locally even if the server can't be reached.
    await api.signOut().catch(() => {});
    await clearSession();
  }, [clearSession]);

  const updateAccount = useCallback(async (changes: AccountUpdate) => {
    setAccount(await api.updateMe(changes));
  }, []);

  const value = useMemo(
    () => ({ status, account, signIn, signUp, signOut, updateAccount }),
    [status, account, signIn, signUp, signOut, updateAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
