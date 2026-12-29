import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { useCallback, useState } from 'react';
import { ActionError } from '@/api/actionError';
import { ApiError } from '@/api/client';
import { useAction, type ErrorMessages } from '@/api/useAction';
import { bancoApi } from '@/pillars/banco/api';
import { secureValue } from '@/state/secureValue';
import { onSignOut, useSession } from '@/state/session';
import { byCard } from './cardPage';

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
interface Operation {
  key: string;
  at: number;
  /** Huella de la cuenta y de qué se hacía, para encontrarla aunque haya cambiado lo que lleva. */
  scope?: string;
}
const unanswered = new Map<string, Operation>();
const stored = secureValue<[string, Operation][]>('lumen.banco.unanswered');
let restored: Promise<void> | null = null;

const isFresh = ({ at }: Operation) => Date.now() - at < REMEMBER_MS;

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

/** Lo mismo de la misma cuenta tiene la misma huella. */
const printOf = (...what: unknown[]) =>
  digestStringAsync(
    CryptoDigestAlgorithm.SHA256,
    JSON.stringify([useSession.getState().account?.id, ...what]),
  );

/** De la huella del ámbito basta un trozo: en el llavero no sobra sitio. */
const SCOPE_LENGTH = 16;
const scopeOf = async (name: string) => (await printOf(name)).slice(0, SCOPE_LENGTH);

const hasCode = (error: unknown, code: ApiError['code']): error is ApiError =>
  error instanceof ApiError && error.code === code;

/** Si tiene con qué pagar. Con tarjeta no hace falta cuenta. */
const hasAccount = async () =>
  byCard() ||
  bancoApi.status().then(
    ({ account }) => !!account,
    () => false,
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
 * `purchase` es para las compras de un carrito. Ahí un `CONFLICT` dice que con esa clave ya no saldrá
 * nada (ha cambiado el precio, o se cobró y se devolvió): se olvida la clave y `onConflict` vuelve a
 * mirar. Y la compra que sí llegó cambia el propio carrito (el envío del grupo ya está pagado, la
 * última unidad ya no queda), así que antes de pagar uno distinto `wasDone` pregunta al servidor por
 * la que se quedó sin respuesta: si llegó, no se paga nada (R9B-01).
 */
export function useMoneyAction<B>(
  name: string,
  send: (operation: B, idempotencyKey: string) => Promise<{ at?: string } | void>,
  messages?: ErrorMessages,
  purchase?: {
    onConflict: () => Promise<unknown>;
    wasDone: (idempotencyKey: string) => Promise<boolean>;
  },
) {
  const { onConflict, wasDone } = purchase ?? {};
  const [repeated, setRepeated] = useState(false);
  const action = useAction(
    useCallback(
      async (operation: B) => {
        setRepeated(false);
        const [print, scope] = await Promise.all([
          printOf(name, operation),
          scopeOf(name),
          restore(),
        ]);
        const known = unanswered.get(print);
        if (wasDone && !known) {
          for (const [other, lost] of [...unanswered]) {
            if (lost.scope !== scope || !isFresh(lost)) continue;
            // Aún se está cobrando: no se sabe si llegará, así que tampoco se paga otra (R10A-04).
            const done = await wasDone(lost.key).catch((error: unknown) => {
              throw hasCode(error, 'CONFLICT') ? new ActionError('banco.uncertain') : error;
            });
            await forget(other);
            if (done) return;
          }
        }
        const fresh = known && isFresh(known);
        const key = fresh ? known.key : newOperationKey();
        // Al final de la lista: si no caben todas en el llavero, se quedan las últimas.
        unanswered.delete(print);
        unanswered.set(print, { key, at: Date.now(), scope });
        await persist();
        try {
          const { at } = (await send(operation, key)) ?? {};
          await forget(print);
          setRepeated(!!fresh && !!at && Date.now() - Date.parse(at) > REPEATED_MS);
        } catch (failure) {
          // En pausa no se repite nada, pero la de antes pudo llegar: no se dice que no (R8A-02).
          if (fresh && hasCode(failure, 'PILLAR_DISABLED')) {
            const done = await wasDone?.(key).catch(() => undefined);
            if (done === undefined) throw new ActionError('banco.uncertain');
            await forget(print);
            if (done) return;
          }
          // Falta el restaurante o la tienda, no la cuenta: es que algo ha cambiado (R10B-02).
          const isGone = onConflict && hasCode(failure, 'NOT_FOUND') && (await hasAccount());
          const error = isGone ? new ApiError('CONFLICT', failure.message, 409) : failure;
          // Que ahora diga que no (sin saldo, demasiados intentos) no dice nada del envío de antes.
          const isOver = onConflict && hasCode(error, 'CONFLICT');
          if (isOver || (!fresh && isRefused(error))) await forget(print);
          if (isOver) await onConflict();
          throw error;
        }
      },
      [name, send, onConflict, wasDone],
    ),
    { NETWORK: 'banco.uncertain', INTERNAL: 'banco.uncertain', ...messages },
  );
  return { ...action, repeated };
}
