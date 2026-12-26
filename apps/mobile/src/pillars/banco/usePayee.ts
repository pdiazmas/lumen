import { useCallback } from 'react';
import { useResource } from '@/api/useResource';
import { bancoApi } from './api';

/**
 * A quién se va a pagar o pedir y la cuenta propia. Primero la propia: sin ella el servidor tampoco
 * encuentra a la otra persona, y parecería que es quien no usa Banco (R9B-02). Lo mismo con una cuenta
 * que ahora no puede pagar (R10B-01).
 */
export function usePayee(accountId: string) {
  return useResource(
    useCallback(async () => {
      const status = await bancoApi.status();
      const canPay = status.account && status.verified && !status.restricted;
      return { status, payee: canPay ? await bancoApi.payee(accountId) : null };
    }, [accountId]),
  );
}
