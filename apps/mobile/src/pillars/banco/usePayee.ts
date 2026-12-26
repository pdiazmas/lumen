import { useCallback } from 'react';
import { useResource } from '@/api/useResource';
import { bancoApi } from './api';

/**
 * A quién se va a pagar o pedir y la cuenta propia. Primero la propia: sin ella el servidor tampoco
 * encuentra a la otra persona, y parecería que es quien no usa Banco (R9B-02).
 */
export function usePayee(accountId: string) {
  return useResource(
    useCallback(async () => {
      const status = await bancoApi.status();
      return { status, payee: status.account ? await bancoApi.payee(accountId) : null };
    }, [accountId]),
  );
}
