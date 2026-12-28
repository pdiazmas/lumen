import { useState } from 'react';
import { ApiError } from '@/api/client';

/**
 * Dar un paso en un pedido. Si mientras tanto había cambiado por el otro lado, se pone al día y se
 * dice, en vez de dejar un botón que ya no puede funcionar.
 */
export function useOrderStep(refresh: () => Promise<unknown>) {
  const [moved, setMoved] = useState(false);
  const take = async (step: () => Promise<unknown>) => {
    setMoved(false);
    try {
      await step();
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'CONFLICT')) throw error;
      await refresh();
      setMoved(true);
    }
  };
  return { take, moved };
}
