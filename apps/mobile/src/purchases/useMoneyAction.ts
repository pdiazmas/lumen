import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { useCallback, useState } from 'react';
import { ActionError } from '@/api/actionError';
import { ApiError } from '@/api/client';
import { useAction, type ErrorMessages } from '@/api/useAction';
import { secureValue } from '@/state/secureValue';
import { onSignOut, useSession } from '@/state/session';

/** Clave de una operación de dinero: se crea una vez y se repite en los reintentos. */
export const newOperationKey = () => randomUUID();

/** Lo que se recuerda una operación sin respuesta por si se repite, también desde otra pantalla. */
const REMEMBER_MS = 60 * 60_000;

/** Un resultado más viejo que esto es el del primer intento, no el de ahora. */
const REPEATED_MS = 60_000;

/** Las que se guardan en el llavero, que es para valores pequeños. */
const STORED_MAX = 10;

/**
 * Operaciones de las que no se sabe cómo han acabado, con su clave. Se guardan en el llavero antes de
 * enviarlas: si la app se cierra tras un corte, repetir lo mismo tampoco lo hace dos veces. En lugar
 * de lo que llevan (a quién, cuánto, el IBAN) se guarda su huella.
 */
const unanswered = new Map<string, { key: string; at: number }>();
type Unanswered = [string, { key: string; at: number }];
const stored = secureValue<Unanswered[]>('lumen.banco.unanswered');
let restored: Promise<void> | null = null;

const isFresh = ({ at }: { at: number }) => Date.now() - at < REMEMBER_MS;

/** Lo que quedó sin respuesta la última vez que se abrió la app. Si el llavero falla, no para nada. */
const restore = () =>
  (restored ??= stored
    .load()
    .catch(() => null)
    .then((saved) => {
      for (const [print, operation] of saved ?? []) {
        if (isFresh(operation) && !unanswered.has(print)) unanswered.set(print, operation);
      }
    }));

const persist = () =>
  stored
    .save([...unanswered].filter(([, operation]) => isFresh(operation)).slice(-STORED_MAX))
    .catch(() => undefined);

onSignOut(() => {
  unanswered.clear();
  void stored.clear().catch(() => undefined);
});

const forget = (print: string) => {
  unanswered.delete(print);
  return persist();
};

/** Dos operaciones iguales de la misma cuenta tienen la misma huella. */
const printOf = (name: string, operation: unknown) =>
  digestStringAsync(
    CryptoDigestAlgorithm.SHA256,
    JSON.stringify([useSession.getState().account?.id, name, operation]),
  );

/** El servidor la ha entendido y ha dicho que no: no hay nada hecho que repetir. */
const isRefused = (error: unknown) =>
  error instanceof ActionError ||
  (error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.code !== 'APP_OUTDATED');

/**
 * Un pago u otra operación de dinero que no puede hacerse dos veces, en Banco o en otro pilar. Repetirla igual tras un corte lleva la misma
 * clave, aunque se haya salido de la pantalla o cerrado la app: si la primera llegó, el servidor devuelve esa. Con
 * cualquier dato distinto es otra operación. `name` separa las que mandan lo mismo. `repeated` dice
 * que lo devuelto es de hace rato: ya estaba hecho y ahora no se ha enviado nada.
 *
 * `onConflict` es para las compras: ahí un `CONFLICT` dice que con esa clave ya no saldrá nada (ha
 * cambiado el precio, o se cobró y se devolvió). Se olvida la clave y la pantalla vuelve a mirar.
 */
export function useMoneyAction<B>(
  name: string,
  send: (operation: B, idempotencyKey: string) => Promise<{ at?: string } | void>,
  messages?: ErrorMessages,
  onConflict?: () => Promise<unknown>,
) {
  const [repeated, setRepeated] = useState(false);
  const action = useAction(
    useCallback(
      async (operation: B) => {
        setRepeated(false);
        const [print] = await Promise.all([printOf(name, operation), restore()]);
        const known = unanswered.get(print);
        const fresh = known && isFresh(known);
        const key = fresh ? known.key : newOperationKey();
        // Al final de la lista: si no caben todas en el llavero, se quedan las últimas.
        unanswered.delete(print);
        unanswered.set(print, { key, at: Date.now() });
        await persist();
        try {
          const { at } = (await send(operation, key)) ?? {};
          await forget(print);
          setRepeated(!!fresh && !!at && Date.now() - Date.parse(at) > REPEATED_MS);
        } catch (error) {
          // Que ahora diga que no (sin saldo, demasiados intentos) no dice nada del envío de antes.
          const isOver = onConflict && error instanceof ApiError && error.code === 'CONFLICT';
          if (isOver || (!fresh && isRefused(error))) await forget(print);
          if (isOver) await onConflict();
          throw error;
        }
      },
      [name, send, onConflict],
    ),
    { NETWORK: 'banco.uncertain', INTERNAL: 'banco.uncertain', ...messages },
  );
  return { ...action, repeated };
}
