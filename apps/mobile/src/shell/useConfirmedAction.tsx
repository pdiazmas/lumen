import { useState } from 'react';
import { ApiError } from '@/api/client';
import { useAction } from '@/api/useAction';
import { ConfirmIdentitySheet } from './ConfirmIdentitySheet';

/**
 * Como `useAction`, para acciones delicadas: si el servidor pide confirmar la identidad, abre la
 * hoja del código y, al acertarlo, repite la acción con los mismos datos. La pantalla pinta `sheet`.
 */
export function useConfirmedAction<A extends unknown[]>(
  action: (...args: A) => Promise<unknown>,
  messages?: Parameters<typeof useAction>[1],
) {
  const [pending, setPending] = useState<A | null>(null);
  const inner = useAction(async (...args: A) => {
    try {
      await action(...args);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'CONFIRMATION_REQUIRED') throw error;
      setPending(args);
    }
  }, messages);
  const sheet = pending ? (
    <ConfirmIdentitySheet
      onClose={() => setPending(null)}
      onConfirmed={() => {
        setPending(null);
        void inner.run(...pending);
      }}
    />
  ) : null;
  return { ...inner, sheet };
}
