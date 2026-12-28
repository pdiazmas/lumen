import type { Card, CardControls } from '@lumen/contracts';
import { announce } from '@lumen/ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { bancoApi } from './api';

type Change = Partial<CardControls>;

/** Lo que da más margen a la tarjeta y puede pedir confirmar la identidad, con su nombre. */
const OPENING = [
  { key: 'abroad', label: 'banco.controlAbroad', of: ({ abroad }: Change) => abroad && { abroad } },
  { key: 'atm', label: 'banco.controlAtm', of: ({ atm }: Change) => atm && { atm } },
  {
    key: 'monthlyLimitCents',
    label: 'banco.monthlyLimit',
    of: ({ monthlyLimitCents }: Change, now: CardControls) =>
      (monthlyLimitCents ?? 0) > now.monthlyLimitCents && { monthlyLimitCents },
  },
] satisfies {
  key: keyof CardControls;
  label: string;
  of: (change: Change, now: CardControls) => Change | false | undefined;
}[];

const isAsking = (error: unknown) =>
  error instanceof ApiError && error.code === 'CONFIRMATION_REQUIRED';

/** Separa lo que abre la tarjeta de lo que la cierra, que no espera a nada. */
function split(change: Change, now: CardControls) {
  const opening: Change = Object.assign({}, ...OPENING.map(({ of }) => of(change, now)));
  const closing = Object.fromEntries(Object.entries(change).filter(([key]) => !(key in opening)));
  return { opening, closing: closing as Change };
}

/**
 * Los controles de una tarjeta se ven cambiados al tocarlos y se guardan de uno en uno (BAN-06): dos
 * toques seguidos no se pierden. Si uno falla, vuelve lo que hay en el servidor y se dice. El que
 * pide confirmar la identidad se guarda al confirmarla; si no se confirma, `notice` dice cuál no ha
 * cambiado. La pantalla pinta `sheet`.
 */
export function useCardControls(card: Card | undefined, onSaved: (card: Card) => void) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Change>({});
  const [notice, setNotice] = useState<string | null>(null);
  const waiting = useRef<Change | null>(null);
  const unconfirmed = useRef<Change | null>(null);
  const take = () => {
    const change = waiting.current;
    waiting.current = null;
    return change;
  };
  const forget = () => {
    const change = unconfirmed.current;
    unconfirmed.current = null;
    if (!change) return;
    const names = OPENING.filter(({ key }) => key in change).map(({ label }) => t(label));
    const text = t('banco.controlsUnchanged', { controls: names.join(', ') });
    setNotice(text);
    announce(text);
  };
  const { run, error, sheet } = useConfirmedAction(
    async ({ id, controls: now }: Card) => {
      const save = async (controls: Change) => onSaved(await bancoApi.updateCard(id, { controls }));
      waiting.current = { ...unconfirmed.current, ...waiting.current };
      unconfirmed.current = null;
      const asked: { change: Change; failure?: unknown } = { change: {} };
      try {
        // Lo que se toque mientras se guarda queda en `waiting` y sale en la vuelta siguiente.
        for (let controls = take(); controls; controls = take()) {
          // Lo último que se ha tocado manda sobre lo que esperaba a confirmarse.
          for (const key of Object.keys(controls) as (keyof Change)[]) delete asked.change[key];
          try {
            await save(controls);
          } catch (failure) {
            if (!isAsking(failure)) throw failure;
            const { opening, closing } = split(controls, now);
            asked.failure = failure;
            // Si aquí nada parecía abrir, la tarjeta ha cambiado desde otro móvil: espera todo.
            const opens = Object.keys(opening).length > 0;
            Object.assign(asked.change, opens ? opening : closing);
            if (opens && Object.keys(closing).length) {
              waiting.current = { ...closing, ...waiting.current };
            }
          }
        }
        if (Object.keys(asked.change).length) {
          unconfirmed.current = asked.change;
          throw asked.failure;
        }
        announce(t('banco.said.controlSaved'));
      } finally {
        waiting.current = null;
        setDraft({});
      }
    },
    undefined,
    { reason: 'banco.confirmFor.controls', onCancel: forget },
  );
  return {
    error,
    notice,
    sheet,
    /** Los controles tal como se ven: lo guardado y, encima, lo que se está guardando. */
    shown: (controls: CardControls): CardControls => ({ ...controls, ...draft }),
    change: (controls: Change) => {
      if (!card) return;
      waiting.current = { ...waiting.current, ...controls };
      setNotice(null);
      setDraft((current) => ({ ...current, ...controls }));
      void run(card);
    },
  };
}
