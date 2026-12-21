import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from './client';

const MESSAGE_KEYS: Partial<Record<ApiError['code'], string>> = {
  INVALID_CREDENTIALS: 'auth.invalidCode',
  CHALLENGE_EXPIRED: 'auth.expired',
  RATE_LIMITED: 'auth.tooMany',
  USERNAME_TAKEN: 'auth.usernameTaken',
  ACCOUNT_FROZEN: 'safety.frozenError',
  NETWORK: 'errors.offline',
};

/** Ejecuta una acción con estado de carga y un mensaje de error traducido y genérico. */
export function useAction<A extends unknown[]>(action: (...args: A) => Promise<unknown>) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (...args: A) => {
      setBusy(true);
      setError(null);
      try {
        await action(...args);
      } catch (e) {
        const key = e instanceof ApiError ? MESSAGE_KEYS[e.code] : undefined;
        setError(t(key ?? 'errors.generic'));
      } finally {
        setBusy(false);
      }
    },
    [action, t],
  );
  return { run, busy, error };
}
