import type { Card, CardControls } from '@lumen/contracts';
import { useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { bancoApi } from './api';

/**
 * Los controles de una tarjeta se ven cambiados al tocarlos y se guardan de uno en uno (BAN-06): dos
 * toques seguidos no se pierden. Si uno falla, vuelve lo que hay en el servidor y se dice. El que
 * pide confirmar la identidad se guarda al confirmarla; la pantalla pinta `sheet`.
 */
export function useCardControls(id: string, onSaved: (card: Card) => void) {
  const [draft, setDraft] = useState<Partial<CardControls>>({});
  const waiting = useRef<Partial<CardControls> | null>(null);
  const unconfirmed = useRef<Partial<CardControls> | null>(null);
  const { run, error, sheet } = useConfirmedAction(async () => {
    waiting.current ??= unconfirmed.current;
    unconfirmed.current = null;
    try {
      // Lo que se toque mientras se guarda queda en `waiting` y sale en la vuelta siguiente.
      while (waiting.current) {
        const controls = waiting.current;
        waiting.current = null;
        try {
          onSaved(await bancoApi.updateCard(id, { controls }));
        } catch (failure) {
          const asks = failure instanceof ApiError && failure.code === 'CONFIRMATION_REQUIRED';
          if (asks) unconfirmed.current = Object.assign(controls, waiting.current);
          throw failure;
        }
      }
    } finally {
      waiting.current = null;
      setDraft({});
    }
  });
  return {
    error,
    sheet,
    /** Los controles tal como se ven: lo guardado y, encima, lo que se está guardando. */
    shown: (controls: CardControls): CardControls => ({ ...controls, ...draft }),
    change: (controls: Partial<CardControls>) => {
      waiting.current = { ...waiting.current, ...controls };
      setDraft((current) => ({ ...current, ...controls }));
      void run();
    },
  };
}
