'use client';
import type { ErrorCode } from '@lumen/contracts';
import { useState } from 'react';
import { ApiError, errorMessage } from './api';

/** En qué quedó la última acción: lo que se dice a quien la hizo. */
export interface ActionResult {
  tone?: 'danger';
  text: string;
}

/**
 * Hace una acción y guarda su resultado para enseñarlo con `Result`. `errors` cambia el mensaje
 * del servidor cuando en esa pantalla se puede explicar mejor; `onDone` vuelve a cargar los datos.
 */
export function useAction(onDone?: () => void) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const run = async (
    action: () => Promise<unknown>,
    done: string,
    errors: Partial<Record<ErrorCode | 'NETWORK', string>> = {},
  ): Promise<boolean> => {
    setResult(null);
    try {
      await action();
      setResult({ text: done });
      onDone?.();
      return true;
    } catch (error) {
      const explained = error instanceof ApiError ? errors[error.code] : undefined;
      setResult({ tone: 'danger', text: explained ?? errorMessage(error) });
      // Otra persona se ha adelantado: lo que se ve ya no es lo que hay.
      if (error instanceof ApiError && error.code === 'CONFLICT') onDone?.();
      return false;
    }
  };
  return { result, run };
}

export type RunAction = ReturnType<typeof useAction>['run'];
