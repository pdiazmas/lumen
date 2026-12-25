import { useCallback, useState } from 'react';
import { ActionError } from '@/api/actionError';
import { ApiError } from '@/api/client';
import { useAction, type ErrorMessages } from '@/api/useAction';
import { newOperationKey } from './money';

/** Lo que se recuerda una operación sin respuesta por si se repite, también desde otra pantalla. */
const REMEMBER_MS = 60 * 60_000;

/** Un resultado más viejo que esto es el del primer intento, no el de ahora. */
const REPEATED_MS = 60_000;

/** Operaciones de las que no se sabe cómo han acabado, con su clave. */
const unanswered = new Map<string, { key: string; at: number }>();

/** El servidor la ha entendido y ha dicho que no: no hay nada hecho que repetir. */
const isRefused = (error: unknown) =>
  error instanceof ActionError ||
  (error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.code !== 'APP_OUTDATED');

/**
 * Una operación de Banco que no puede hacerse dos veces. Repetirla igual tras un corte lleva la misma
 * clave, aunque se haya salido de la pantalla: si la primera llegó, el servidor devuelve esa. Con
 * cualquier dato distinto es otra operación. `name` separa las que mandan lo mismo. `repeated` dice
 * que lo devuelto es de hace rato: ya estaba hecho y ahora no se ha enviado nada.
 */
export function useMoneyAction<B>(
  name: string,
  send: (operation: B, idempotencyKey: string) => Promise<{ at?: string } | void>,
  messages?: ErrorMessages,
) {
  const [repeated, setRepeated] = useState(false);
  const action = useAction(
    useCallback(
      async (operation: B) => {
        setRepeated(false);
        const content = JSON.stringify([name, operation]);
        const known = unanswered.get(content);
        const fresh = known && Date.now() - known.at < REMEMBER_MS;
        const key = fresh ? known.key : newOperationKey();
        unanswered.set(content, { key, at: Date.now() });
        try {
          const { at } = (await send(operation, key)) ?? {};
          unanswered.delete(content);
          setRepeated(!!fresh && !!at && Date.now() - Date.parse(at) > REPEATED_MS);
        } catch (error) {
          // Que ahora diga que no (sin saldo, demasiados intentos) no dice nada del envío de antes.
          if (!fresh && isRefused(error)) unanswered.delete(content);
          throw error;
        }
      },
      [name, send],
    ),
    { NETWORK: 'banco.uncertain', ...messages },
  );
  return { ...action, repeated };
}
