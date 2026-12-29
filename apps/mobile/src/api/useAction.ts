import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionError } from './actionError';
import { ApiError, NoAnswerError } from './client';

/** Mensajes propios de una pantalla para un código que en ella significa algo concreto. */
export type ErrorMessages = Partial<Record<ApiError['code'], string>>;

const MESSAGE_KEYS: ErrorMessages = {
  INVALID_CREDENTIALS: 'auth.invalidCode',
  ACCOUNT_NOT_FOUND: 'auth.noAccount',
  CHALLENGE_EXPIRED: 'auth.expired',
  DELIVERY_FAILED: 'auth.notDelivered',
  RATE_LIMITED: 'auth.tooMany',
  USERNAME_TAKEN: 'auth.usernameTaken',
  ACCOUNT_FROZEN: 'safety.frozenError',
  ACCOUNT_CLOSED: 'closed.error',
  MODE_DISABLED: 'modes.modeDisabled',
  INSUFFICIENT_FUNDS: 'banco.noFunds',
  CARD_DECLINED: 'banco.cardDeclined',
  PAYMENTS_HELD: 'banco.security.heldError',
  SPENDING_LIMIT: 'banco.limitReached',
  TRANSFER_WAIT: 'banco.transferWait',
  FUNDS_HELD: 'banco.fundsHeld',
  WAGES_OWED: 'banco.wagesOwed',
  PAYROLL_LIMIT: 'banco.payrollLimit',
  BALANCE_REMAINING: 'privacy.balanceRemaining',
  ORDERS_OPEN: 'privacy.ordersOpen',
  PASSKEY_REQUIRED: 'trabajo.passkey.error',
  CONFIRMATION_REQUIRED: 'security.confirmTitle',
  RESERVATIONS_LIMIT: 'comida.reservationsLimit',
  SLOT_FULL: 'comida.slotFull',
  PROFILE_REQUIRED: 'trabajo.needProfile',
  JOB_CLOSED: 'trabajo.applyClosed',
  PAYEE_UNAVAILABLE: 'trabajo.deal.payeeUnavailable',
  PAYER_UNAVAILABLE: 'trabajo.errors.payerUnavailable',
  SHIFTS_UNPAID: 'privacy.shiftsUnpaid',
  SALARY_BELOW_MINIMUM: 'trabajo.errors.salaryBelowMinimum',
  JOB_HAS_APPLICANTS: 'trabajo.errors.hasApplicants',
  QUESTION_NOT_ALLOWED: 'trabajo.errors.questionNotAllowed',
  SHIFT_OVERLAP: 'trabajo.errors.shiftOverlap',
  COMPANY_UNSEEN: 'trabajo.errors.companyUnseen',
  VENUE_EXISTS: 'comida.owner.exists',
  LIMIT_REACHED: 'errors.limitReached',
  CONTENT_REJECTED: 'errors.contentRejected',
  NETWORK: 'errors.offline',
  VALIDATION_FAILED: 'errors.invalidData',
  PILLAR_DISABLED: 'errors.paused',
  RECOVERY_CLOSED: 'safety.recoverClosed',
  APP_OUTDATED: 'errors.outdated',
};

/** Un día, en minutos. */
const DAY = 24 * 60;

/**
 * Ejecuta una acción con estado de carga y un mensaje de error traducido y genérico. Mientras
 * una ejecución está en curso, las demás se ignoran: varios toques seguidos no repiten la acción.
 * `messages` cambia el texto de un error donde el general no encaja (contraseña en vez de código).
 */
export function useAction<A extends unknown[]>(
  action: (...args: A) => Promise<unknown>,
  messages?: ErrorMessages,
) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<ApiError['code'] | null>(null);
  const running = useRef(false);

  const run = useCallback(
    async (...args: A) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      setError(null);
      setErrorCode(null);
      try {
        await action(...args);
      } catch (e) {
        const code = e instanceof ApiError ? e.code : null;
        setErrorCode(code);
        const minutes = e instanceof ApiError ? Math.ceil(e.retryAfter / 60) : 0;
        // Lo que diga la pantalla de un fallo del servidor importa más que su referencia.
        const reference =
          e instanceof ApiError && code === 'INTERNAL' && !messages?.INTERNAL ? e.reference : '';
        // Con un límite por hora, «espera un momento» haría volver a probar para nada.
        setError(
          code === 'RATE_LIMITED' && minutes > 1
            ? minutes > DAY
              ? t('auth.tooManyDays', { count: Math.ceil(minutes / DAY) })
              : t('auth.tooManyMinutes', { count: minutes })
            : reference
              ? t('errors.reference', { id: reference })
              : t(
                  e instanceof ActionError
                    ? e.key
                    : ((code && messages?.[code]) ??
                        (e instanceof NoAnswerError ? 'errors.noAnswer' : null) ??
                        (code && MESSAGE_KEYS[code]) ??
                        'errors.generic'),
                ),
        );
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [action, messages, t],
  );
  /** Olvida el último fallo: al volver a abrir una hoja no se ve el de la vez anterior. */
  const reset = useCallback(() => {
    setError(null);
    setErrorCode(null);
  }, []);
  /** errorCode deja a la pantalla ofrecer una salida según el fallo (p. ej. crear la cuenta). */
  return { run, busy, error, errorCode, reset };
}
